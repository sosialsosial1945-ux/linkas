#!/usr/bin/env bash
# Restore & uji integritas backup terenkripsi PostgreSQL dari Cloudflare R2 atau arsip lokal (docs/09 bagian 1.4).
# Gunakan ke database terpisah (staging/uji restore), JANGAN langsung menimpa produksi tanpa verifikasi.
#
# Contoh pemakaian (R2):
#   TARGET_DATABASE_URL="postgresql://admin:pass@host:5432/linkkas_restore_test" \
#   BACKUP_OBJECT_KEY="daily/linkkas-20261128T180000Z.sql.gz.enc" \
#   bash infra/scripts/restore-db.sh
#
# Contoh uji dekripsi + integritas SQL dari arsip lokal (tanpa menimpa DB):
#   BACKUP_MODE=local VERIFY_ONLY=true \
#   BACKUP_FILE_PATH="/path/to/linkkas-20261128T180000Z.sql.gz.enc" \
#   BACKUP_ENCRYPTION_PASSPHRASE="..." \
#   bash infra/scripts/restore-db.sh
set -euo pipefail
umask 077
# Gunakan sertifikat root OS saat DATABASE_URL memakai sslmode=verify-full (Neon / managed DB)
export PGSSLROOTCERT="${PGSSLROOTCERT:-system}"

: "${BACKUP_ENCRYPTION_PASSPHRASE:?BACKUP_ENCRYPTION_PASSPHRASE wajib diisi}"

BACKUP_MODE="${BACKUP_MODE:-r2}"
VERIFY_ONLY="${VERIFY_ONLY:-false}"

if [ "${VERIFY_ONLY}" != "true" ]; then
  : "${TARGET_DATABASE_URL:?TARGET_DATABASE_URL wajib diisi (database tujuan restore)}"
  if [[ "${TARGET_DATABASE_URL}" == "${DATABASE_URL:-}" && "${ALLOW_OVERWRITE_ACTIVE_DB:-false}" != "true" ]]; then
    echo "ABORT: TARGET_DATABASE_URL sama dengan DATABASE_URL aktif! Set ALLOW_OVERWRITE_ACTIVE_DB=true hanya saat pemulihan insiden." >&2
    exit 1
  fi
fi

WORK_DIR="$(mktemp -d)"
ENC_FILE="${WORK_DIR}/backup.sql.gz.enc"

cleanup() {
  rm -rf "${WORK_DIR}"
}
trap cleanup EXIT

if [ "${BACKUP_MODE}" = "r2" ]; then
  : "${BACKUP_OBJECT_KEY:?BACKUP_OBJECT_KEY wajib diisi (contoh: daily/linkkas-YYYYMMDDTHHMMSSZ.sql.gz.enc)}"
  : "${BACKUP_BUCKET:?BACKUP_BUCKET wajib diisi}"
  : "${STORAGE_ENDPOINT:?STORAGE_ENDPOINT wajib diisi}"
  : "${STORAGE_ACCESS_KEY_ID:?STORAGE_ACCESS_KEY_ID wajib diisi}"
  : "${STORAGE_SECRET_ACCESS_KEY:?STORAGE_SECRET_ACCESS_KEY wajib diisi}"

  echo "Mengunduh s3://${BACKUP_BUCKET}/${BACKUP_OBJECT_KEY} ..."
  AWS_ACCESS_KEY_ID="${STORAGE_ACCESS_KEY_ID}" \
  AWS_SECRET_ACCESS_KEY="${STORAGE_SECRET_ACCESS_KEY}" \
  AWS_DEFAULT_REGION="auto" \
  aws s3 cp "s3://${BACKUP_BUCKET}/${BACKUP_OBJECT_KEY}" "${ENC_FILE}" \
    --endpoint-url "${STORAGE_ENDPOINT}" \
    --no-progress
elif [ "${BACKUP_MODE}" = "local" ]; then
  : "${BACKUP_FILE_PATH:?BACKUP_FILE_PATH wajib diisi untuk BACKUP_MODE=local}"
  if [ ! -f "${BACKUP_FILE_PATH}" ]; then
    echo "ABORT: File arsip tidak ditemukan: ${BACKUP_FILE_PATH}" >&2
    exit 1
  fi
  ENC_FILE="${BACKUP_FILE_PATH}"
else
  echo "ERROR: BACKUP_MODE harus 'r2' atau 'local'." >&2
  exit 1
fi

if [ "${VERIFY_ONLY}" = "true" ]; then
  echo "Mode VERIFY_ONLY: mendekripsi & memeriksa integritas struktur SQL (tanpa menulis plaintext ke disk)..."
  SUMMARY="$(
    openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
      -pass env:BACKUP_ENCRYPTION_PASSPHRASE \
      -in "${ENC_FILE}" \
      | gunzip \
      | awk '
          /^CREATE TABLE / { tables++ }
          /^COPY public\.transactions / { in_tx=1; next }
          in_tx && /^\\\.$/ { in_tx=0; next }
          in_tx { tx_rows++ }
          /^COPY public\.outlets / { in_out=1; next }
          in_out && /^\\\.$/ { in_out=0; next }
          in_out { out_rows++ }
          END { printf "tables=%d outlets=%d transactions=%d\n", tables+0, out_rows+0, tx_rows+0 }
        '
  )"
  echo "Verifikasi arsip terenkripsi LULUS: ${SUMMARY}"
  exit 0
fi

echo "Mendekripsi & me-restore ke TARGET_DATABASE_URL (tanpa plaintext di disk)..."
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
  -pass env:BACKUP_ENCRYPTION_PASSPHRASE \
  -in "${ENC_FILE}" \
  | gunzip \
  | psql "${TARGET_DATABASE_URL}" -v ON_ERROR_STOP=1

echo "Restore selesai. Memverifikasi tabel inti..."
psql "${TARGET_DATABASE_URL}" -c "SELECT count(*) AS total_outlets FROM outlets; SELECT count(*) AS total_transactions FROM transactions;"
