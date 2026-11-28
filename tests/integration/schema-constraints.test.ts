/**
 * Verifikasi `T-002`: constraint uang (`BIGINT`), enum, dan invarian laporan
 * benar-benar dipaksa oleh database, bukan cuma oleh kode aplikasi.
 *
 * Test ini butuh database sungguhan. Jalankan dengan:
 *   TEST_DATABASE_URL="$DATABASE_URL" npm run test
 * Tanpa variabel itu, seluruh blok di-skip supaya CI tanpa database tetap hijau.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";

const connectionString = process.env.TEST_DATABASE_URL;
const hasDb = Boolean(connectionString);

const isLocal =
  connectionString?.includes("@localhost") ||
  connectionString?.includes("@127.0.0.1");

let pool: Pool;

/** Jalankan SQL di dalam transaksi yang selalu di-rollback. */
async function inRollback(fn: (q: (sql: string, params?: unknown[]) => Promise<unknown>) => Promise<void>) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await fn((sql, params) => client.query(sql, params));
  } finally {
    await client.query("ROLLBACK").catch(() => undefined);
    client.release();
  }
}

async function expectRejected(
  sql: string,
  params: unknown[],
  expectedFragment: string
) {
  await inRollback(async (q) => {
    let message = "";
    try {
      await q(sql, params);
    } catch (err) {
      message = err instanceof Error ? err.message : String(err);
    }
    expect(message, `query seharusnya ditolak: ${sql}`).not.toBe("");
    expect(message.toLowerCase()).toContain(expectedFragment.toLowerCase());
  });
}

describe.skipIf(!hasDb)("Constraint schema LinkKas (T-002)", () => {
  let outletId: string;
  let userId: string;
  let productId: string;

  beforeAll(async () => {
    pool = new Pool({
      connectionString,
      ssl: isLocal ? false : { rejectUnauthorized: true },
      connectionTimeoutMillis: 25_000,
      max: 3,
    });
    const outlet = await pool.query<{ id: string }>(
      "select id from outlets order by code limit 1"
    );
    const user = await pool.query<{ id: string }>(
      "select id from users where role = 'STAFF' limit 1"
    );
    const product = await pool.query<{ id: string }>(
      "select id from products where code = 'TARIK_TUNAI' limit 1"
    );
    outletId = outlet.rows[0]?.id as string;
    userId = user.rows[0]?.id as string;
    productId = product.rows[0]?.id as string;
    expect(outletId, "database belum di-seed (npm run db:seed)").toBeTruthy();
  }, 60_000);

  afterAll(async () => {
    await pool?.end();
  });

  const insertTx = (overrides: Record<string, string | number | boolean>) => {
    const base: Record<string, string | number | boolean> = {
      tx_number: `TRX-TEST-${Math.random().toString(36).slice(2, 10)}`,
      idempotency_key: `test-${Math.random().toString(36).slice(2)}`,
      outlet_id: outletId,
      user_id: userId,
      product_id: productId,
      channel: "EDC_FISIK",
      payment_method: "CASH",
      principal_amount: 500_000,
      profit_amount: 10_000,
      cost_amount: 0,
      total_amount: 510_000,
      net_profit: 10_000,
      status: "POSTED",
      business_date: "2026-11-28",
      ...overrides,
    };
    const keys = Object.keys(base);
    const sql = `insert into transactions (${keys.join(", ")}) values (${keys
      .map((_, i) => `$${i + 1}`)
      .join(", ")})`;
    return { sql, params: keys.map((k) => base[k]) };
  };

  it("menolak uang desimal pada kolom BIGINT (AGENTS #1, BR-04)", async () => {
    const { sql, params } = insertTx({
      principal_amount: 500_000.5,
      total_amount: 510_000.5,
    });
    await expectRejected(sql, params, "invalid input syntax for type bigint");
  });

  it("memaksa total_amount = principal + profit (BR-02)", async () => {
    const { sql, params } = insertTx({ total_amount: 999_999 });
    await expectRejected(sql, params, "transactions_total_amount_check");
  });

  it("memaksa net_profit = profit - cost (BR-03)", async () => {
    const { sql, params } = insertTx({ cost_amount: 2_500, net_profit: 10_000 });
    await expectRejected(sql, params, "transactions_net_profit_check");
  });

  it("menolak nominal pokok di bawah Rp1.000 (BR-04)", async () => {
    const { sql, params } = insertTx({
      principal_amount: 500,
      total_amount: 10_500,
    });
    await expectRejected(sql, params, "transactions_principal_amount_check");
  });

  it("menolak status dan metode bayar di luar enum", async () => {
    const statusCase = insertTx({ status: "DIHAPUS" });
    await expectRejected(
      statusCase.sql,
      statusCase.params,
      "transactions_status_check"
    );

    const methodCase = insertTx({ payment_method: "GOPAY" });
    await expectRejected(
      methodCase.sql,
      methodCase.params,
      "transactions_payment_method_check"
    );
  });

  it("menolak STAFF tanpa gerai dan OWNER yang terikat gerai (docs/02 2.3)", async () => {
    await expectRejected(
      "insert into users (user_code, name, role, outlet_id, password_hash) values ($1, $2, $3, $4, $5)",
      ["PEG-TEST-99", "Uji", "STAFF", null, "scrypt$x"],
      "users_outlet_scope_check"
    );
    await expectRejected(
      "insert into users (user_code, name, role, outlet_id, password_hash) values ($1, $2, $3, $4, $5)",
      ["OWN-TEST-99", "Uji", "OWNER", outletId, "scrypt$x"],
      "users_outlet_scope_check"
    );
  });

  it("menolak kode login yang tidak uppercase (BR-15)", async () => {
    await expectRejected(
      "insert into users (user_code, name, role, outlet_id, password_hash) values ($1, $2, $3, $4, $5)",
      ["peg-test-98", "Uji", "STAFF", outletId, "scrypt$x"],
      "users_user_code_upper_check"
    );
  });

  it("menolak rentang tarif yang tumpang tindih (docs/02 2.3)", async () => {
    await expectRejected(
      `insert into profit_rules (outlet_id, product_id, calc_mode, min_amount, max_amount, rate_bps, min_profit, rounding_unit)
       values (null, $1, 'PERCENTAGE', 500000, 2000000, 200, 5000, 1000)`,
      [productId],
      "profit_rules_no_overlap_excl"
    );
  });

  it("menolak rate_bps di luar 0..2500 dan rounding_unit non-standar", async () => {
    await expectRejected(
      `insert into profit_rules (outlet_id, product_id, calc_mode, min_amount, max_amount, rate_bps, rounding_unit)
       values (null, $1, 'PERCENTAGE', 900000001, 950000000, 9000, 1000)`,
      [productId],
      "profit_rules_rate_bps_check"
    );
    await expectRejected(
      `insert into profit_rules (outlet_id, product_id, calc_mode, min_amount, max_amount, rate_bps, rounding_unit)
       values (null, $1, 'PERCENTAGE', 900000001, 950000000, 200, 250)`,
      [productId],
      "profit_rules_rounding_unit_check"
    );
  });

  it("menolak alasan pembatalan di bawah 5 karakter (docs/02 2.3)", async () => {
    const tx = await pool.query<{ id: string }>(
      "select id from transactions where status = 'POSTED' limit 1"
    );
    await expectRejected(
      "insert into void_requests (transaction_id, outlet_id, requested_by, reason) values ($1, $2, $3, $4)",
      [tx.rows[0]?.id, outletId, userId, "abc"],
      "void_requests_reason_check"
    );
  });

  it("menolak pengeluaran VOIDED tanpa alasan dan pelaku (BR-11)", async () => {
    await expectRejected(
      `insert into expenses (outlet_id, category, amount, note, status, business_date, created_by)
       values ($1, 'LAINNYA', 50000, 'uji', 'VOIDED', '2026-11-28', $2)`,
      [outletId, userId],
      "expenses_void_pair_check"
    );
  });

  it("menolak paid_amount melebihi amount pada receivables (BR-17)", async () => {
    await expectRejected(
      `insert into receivables (outlet_id, type, party_name, amount, paid_amount, status, note, business_date, created_by)
       values ($1, 'KASBON', 'Uji', 100000, 150000, 'PARTIAL', 'uji', '2026-11-28', $2)`,
      [outletId, userId],
      "receivables_paid_amount_check"
    );
  });

  it("menjaga invarian laporan: jumlah per gerai == gabungan (docs/02 2.4)", async () => {
    const perOutlet = await pool.query<{ gross: string }>(
      `select coalesce(sum(net_profit), 0)::text as gross
         from transactions where status = 'POSTED' group by outlet_id`
    );
    const combined = await pool.query<{ gross: string }>(
      `select coalesce(sum(net_profit), 0)::text as gross
         from transactions where status = 'POSTED'`
    );
    const sumPerOutlet = perOutlet.rows.reduce(
      (acc, r) => acc + BigInt(r.gross),
      0n
    );
    expect(sumPerOutlet).toBe(BigInt(combined.rows[0]?.gross ?? "0"));
  });

  it("mengecualikan PENDING_VOID dan VOIDED dari total aktif (BR-05, BR-08)", async () => {
    const { rows } = await pool.query<{ status: string; count: string }>(
      "select status, count(*)::text from transactions group by status order by status"
    );
    const byStatus = new Map(rows.map((r) => [r.status, Number(r.count)]));
    // Data seed memang menyertakan ketiga status agar query laporan teruji.
    expect(byStatus.get("POSTED") ?? 0).toBeGreaterThan(0);
    expect(
      (byStatus.get("PENDING_VOID") ?? 0) + (byStatus.get("VOIDED") ?? 0)
    ).toBeGreaterThan(0);

    const active = await pool.query<{ total: string }>(
      "select coalesce(sum(total_amount), 0)::text as total from transactions where status = 'POSTED'"
    );
    const all = await pool.query<{ total: string }>(
      "select coalesce(sum(total_amount), 0)::text as total from transactions"
    );
    expect(BigInt(active.rows[0]?.total ?? "0")).toBeLessThan(
      BigInt(all.rows[0]?.total ?? "0")
    );
  });

  it("melarang satu transaksi punya dua pengajuan batal PENDING (docs/02 2.2)", async () => {
    const pending = await pool.query<{ transaction_id: string }>(
      "select transaction_id from void_requests where status = 'PENDING' limit 1"
    );
    const txId = pending.rows[0]?.transaction_id;
    if (!txId) return; // seed belum punya PENDING_VOID
    await expectRejected(
      "insert into void_requests (transaction_id, outlet_id, requested_by, reason) values ($1, $2, $3, $4)",
      [txId, outletId, userId, "alasan pengajuan kedua"],
      "void_requests_one_pending_per_tx_idx"
    );
  });
});
