use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::extractor::{AuthUser, OwnerUser};
use crate::domain::lifecycle::UserRole;
use crate::domain::money::compute_transaction_amounts;
use crate::domain::tariff::{
    CalcMode, ProfitRule, check_no_overlap, effective_cost_amount, is_interbank_provider,
    resolve_profit, validate_rule,
};
use crate::error::{ApiSuccess, AppError};
use crate::state::AppState;

const VALID_PRODUCT_CATEGORIES: &[&str] = &[
    "PERBANKAN",
    "EWALLET",
    "EMONEY",
    "TAGIHAN_PPOB",
    "ANGSURAN",
    "PULSA_DATA",
    "VOUCHER_ACC",
    "LAINNYA",
];

const VALID_PROVIDER_GROUPS: &[&str] = &["BANK", "EWALLET", "BILLER", "OPERATOR", "NONE"];
const VALID_DEFAULT_CHANNELS: &[&str] = &["EDC_FISIK", "BRILINK_MOBILE", "LAINNYA"];

/// Daftar kolom `products` yang dipetakan ke `ProductDto` (satu sumber, dipakai semua query).
const PRODUCT_COLS: &str = "id, code, name, short_name, category, cash_flow_direction, provider_group, \
    provider_label, default_channel, default_cost_amount, interbank_extra_cost, accent, \
    is_favorite, sort_order, is_active, created_at, updated_at";

/// Daftar kolom `profit_rules` yang dipetakan ke `ProfitRuleDto`.
const RULE_COLS: &str = "id, outlet_id, product_id, calc_mode, min_amount, max_amount, profit_amount, \
    rate_bps, min_profit, max_profit, rounding_unit, tier_step, tier_fee, interbank_profit_add, \
    is_active, created_at, updated_at";

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ProductDto {
    pub id: Uuid,
    pub code: String,
    pub name: String,
    pub short_name: Option<String>,
    pub category: String,
    pub cash_flow_direction: String,
    pub provider_group: String,
    pub provider_label: Option<String>,
    pub default_channel: String,
    pub default_cost_amount: i64,
    pub interbank_extra_cost: i64,
    pub accent: Option<String>,
    pub is_favorite: bool,
    pub sort_order: i32,
    pub is_active: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListProductsQuery {
    pub include_inactive: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateProductRequest {
    pub code: String,
    pub name: String,
    pub category: String,
    pub cash_flow_direction: Option<String>,
    pub default_cost_amount: Option<i64>,
    pub is_favorite: Option<bool>,
    pub sort_order: Option<i32>,
    pub short_name: Option<String>,
    pub provider_group: Option<String>,
    pub provider_label: Option<String>,
    pub default_channel: Option<String>,
    pub interbank_extra_cost: Option<i64>,
    pub accent: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProductRequest {
    pub name: Option<String>,
    pub category: Option<String>,
    pub cash_flow_direction: Option<String>,
    pub default_cost_amount: Option<i64>,
    pub is_favorite: Option<bool>,
    pub sort_order: Option<i32>,
    pub is_active: Option<bool>,
    pub short_name: Option<String>,
    pub provider_group: Option<String>,
    pub provider_label: Option<String>,
    pub default_channel: Option<String>,
    pub interbank_extra_cost: Option<i64>,
    pub accent: Option<String>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ProfitRuleDto {
    pub id: Uuid,
    pub outlet_id: Option<Uuid>,
    pub product_id: Uuid,
    pub calc_mode: String,
    pub min_amount: i64,
    pub max_amount: i64,
    pub profit_amount: i64,
    pub rate_bps: i32,
    pub min_profit: i64,
    pub max_profit: Option<i64>,
    pub rounding_unit: i32,
    pub tier_step: i64,
    pub tier_fee: i64,
    pub interbank_profit_add: i64,
    pub is_active: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListProfitRulesQuery {
    pub product_id: Option<Uuid>,
    pub outlet_id: Option<Uuid>,
    pub include_inactive: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateProfitRuleRequest {
    pub outlet_id: Option<Uuid>,
    pub product_id: Uuid,
    pub calc_mode: CalcMode,
    pub min_amount: i64,
    pub max_amount: i64,
    pub profit_amount: Option<i64>,
    pub rate_bps: Option<i32>,
    pub min_profit: Option<i64>,
    pub max_profit: Option<i64>,
    pub rounding_unit: Option<i32>,
    pub tier_step: Option<i64>,
    pub tier_fee: Option<i64>,
    pub interbank_profit_add: Option<i64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProfitRuleRequest {
    pub calc_mode: Option<CalcMode>,
    pub min_amount: Option<i64>,
    pub max_amount: Option<i64>,
    pub profit_amount: Option<i64>,
    pub rate_bps: Option<i32>,
    pub min_profit: Option<i64>,
    pub max_profit: Option<Option<i64>>,
    pub rounding_unit: Option<i32>,
    pub tier_step: Option<i64>,
    pub tier_fee: Option<i64>,
    pub interbank_profit_add: Option<i64>,
    pub is_active: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfitQuoteQuery {
    pub product_id: Uuid,
    pub amount: i64,
    pub outlet_id: Option<Uuid>,
    /// Bank / e-wallet pilihan kasir; menentukan tarif antar bank (`TIER_STEP`).
    pub provider: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfitQuoteResponse {
    pub product_id: Uuid,
    pub principal_amount: i64,
    pub matched_rule_id: Option<Uuid>,
    pub calc_mode: Option<CalcMode>,
    pub profit_amount: i64,
    pub default_cost_amount: i64,
    pub total_amount: i64,
    pub net_profit: i64,
    pub cash_flow_direction: String,
    /// Biaya bank efektif (sudah termasuk tambahan antar bank bila ada).
    pub cost_amount: i64,
    pub is_interbank: bool,
    /// Total tambahan yang benar-benar diterapkan karena antar bank
    /// (tambahan admin + tambahan biaya bank). 0 bila tarif tidak membedakan bank.
    pub interbank_surcharge: i64,
    pub provider: Option<String>,
}

fn calc_mode_to_db(mode: CalcMode) -> &'static str {
    mode.as_db_str()
}

fn calc_mode_from_db(raw: &str) -> CalcMode {
    CalcMode::from_db_str(raw)
}

fn dto_to_domain_rule(r: &ProfitRuleDto) -> ProfitRule {
    ProfitRule {
        id: r.id,
        outlet_id: r.outlet_id,
        product_id: r.product_id,
        calc_mode: calc_mode_from_db(&r.calc_mode),
        min_amount: r.min_amount,
        max_amount: r.max_amount,
        profit_amount: r.profit_amount,
        rate_bps: r.rate_bps,
        min_profit: r.min_profit,
        max_profit: r.max_profit,
        rounding_unit: r.rounding_unit,
        tier_step: r.tier_step,
        tier_fee: r.tier_fee,
        interbank_profit_add: r.interbank_profit_add,
        is_active: r.is_active,
    }
}

type ProductExtras = (
    Option<String>,
    String,
    Option<String>,
    String,
    i64,
    Option<String>,
);

fn clean_optional_text(
    value: Option<String>,
    max: usize,
    label: &str,
) -> Result<Option<String>, AppError> {
    match value {
        Some(raw) => {
            let t = raw.trim().to_string();
            if t.is_empty() {
                return Ok(None);
            }
            if t.chars().count() > max {
                return Err(AppError::validation(
                    format!("{label} maksimal {max} karakter."),
                    None,
                ));
            }
            Ok(Some(t))
        }
        None => Ok(None),
    }
}

/// Normalisasi & validasi kolom tambahan produk (kelompok provider, kanal bawaan, dst).
/// `existing` dipakai saat PATCH agar field yang tidak dikirim tetap bernilai lama.
fn normalize_product_extras(
    short_name: Option<String>,
    provider_group: Option<String>,
    provider_label: Option<String>,
    default_channel: Option<String>,
    interbank_extra_cost: Option<i64>,
    accent: Option<String>,
    existing: Option<&ProductDto>,
) -> Result<ProductExtras, AppError> {
    let short_name = match short_name {
        Some(v) => clean_optional_text(Some(v), 40, "Nama pendek produk")?,
        None => existing.and_then(|e| e.short_name.clone()),
    };
    let provider_label = match provider_label {
        Some(v) => clean_optional_text(Some(v), 60, "Label provider")?,
        None => existing.and_then(|e| e.provider_label.clone()),
    };
    let accent = match accent {
        Some(v) => clean_optional_text(Some(v), 20, "Aksen warna")?,
        None => existing.and_then(|e| e.accent.clone()),
    };

    let provider_group = match provider_group {
        Some(g) => {
            let up = g.trim().to_ascii_uppercase();
            if !VALID_PROVIDER_GROUPS.contains(&up.as_str()) {
                return Err(AppError::validation(
                    "Kelompok provider harus BANK, EWALLET, BILLER, OPERATOR, atau NONE.",
                    None,
                ));
            }
            up
        }
        None => existing
            .map(|e| e.provider_group.clone())
            .unwrap_or_else(|| "NONE".to_string()),
    };

    let default_channel = match default_channel {
        Some(c) => {
            let up = c.trim().to_ascii_uppercase();
            if !VALID_DEFAULT_CHANNELS.contains(&up.as_str()) {
                return Err(AppError::validation(
                    "Kanal bawaan harus EDC_FISIK, BRILINK_MOBILE, atau LAINNYA.",
                    None,
                ));
            }
            up
        }
        None => existing
            .map(|e| e.default_channel.clone())
            .unwrap_or_else(|| "EDC_FISIK".to_string()),
    };

    let interbank_extra_cost = match interbank_extra_cost {
        Some(c) if c < 0 => {
            return Err(AppError::validation(
                "Tambahan biaya antar bank tidak boleh negatif.",
                None,
            ));
        }
        Some(c) => c,
        None => existing.map(|e| e.interbank_extra_cost).unwrap_or(0),
    };

    Ok((
        short_name,
        provider_group,
        provider_label,
        default_channel,
        interbank_extra_cost,
        accent,
    ))
}

/// API-15: GET /api/v1/products — OWNER & STAFF (STAFF hanya melihat produk aktif).
pub async fn list_products_handler(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<ListProductsQuery>,
) -> Result<Json<ApiSuccess<Vec<ProductDto>>>, AppError> {
    let pool = state.require_db()?;
    let include_inactive = user.role == UserRole::Owner && q.include_inactive.unwrap_or(false);

    let rows = sqlx::query_as::<_, ProductDto>(&format!(
        "SELECT {PRODUCT_COLS}
         FROM products
         WHERE ($1::boolean = TRUE OR is_active = TRUE)
         ORDER BY is_favorite DESC, sort_order ASC, name ASC"
    ))
    .bind(include_inactive)
    .fetch_all(pool)
    .await?;

    Ok(Json(ApiSuccess { data: rows }))
}

/// API-15: POST /api/v1/products — OWNER ONLY (BR-12).
pub async fn create_product_handler(
    State(state): State<AppState>,
    OwnerUser(owner): OwnerUser,
    Json(payload): Json<CreateProductRequest>,
) -> Result<(StatusCode, Json<ApiSuccess<ProductDto>>), AppError> {
    let code = payload.code.trim().to_ascii_uppercase();
    let name = payload.name.trim().to_string();
    let category = payload.category.trim().to_ascii_uppercase();
    let direction = payload
        .cash_flow_direction
        .map(|d| d.trim().to_ascii_uppercase())
        .unwrap_or_else(|| "INFLOW".to_string());
    let default_cost = payload.default_cost_amount.unwrap_or(0);
    let is_favorite = payload.is_favorite.unwrap_or(false);
    let sort_order = payload.sort_order.unwrap_or(100);

    if !(2..=30).contains(&code.len())
        || !code
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err(AppError::validation(
            "Kode produk harus 2–30 karakter alfanumerik (contoh: PDAM_TIRTA).",
            None,
        ));
    }
    if !(2..=80).contains(&name.chars().count()) {
        return Err(AppError::validation(
            "Nama produk harus antara 2 sampai 80 karakter.",
            None,
        ));
    }
    if !VALID_PRODUCT_CATEGORIES.contains(&category.as_str()) {
        return Err(AppError::validation("Kategori produk tidak valid.", None));
    }
    if !matches!(direction.as_str(), "INFLOW" | "OUTFLOW") {
        return Err(AppError::validation(
            "Arah arus kas harus INFLOW atau OUTFLOW.",
            None,
        ));
    }
    if default_cost < 0 {
        return Err(AppError::validation(
            "Biaya bank bawaan tidak boleh negatif.",
            None,
        ));
    }
    let (short_name, provider_group, provider_label, default_channel, interbank_extra_cost, accent) =
        normalize_product_extras(
            payload.short_name,
            payload.provider_group,
            payload.provider_label,
            payload.default_channel,
            payload.interbank_extra_cost,
            payload.accent,
            None,
        )?;

    let pool = state.require_db()?;
    let mut tx = pool.begin().await?;

    let created = sqlx::query_as::<_, ProductDto>(&format!(
        "INSERT INTO products (code, name, category, cash_flow_direction, default_cost_amount, is_favorite, sort_order,
                               short_name, provider_group, provider_label, default_channel, interbank_extra_cost, accent)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING {PRODUCT_COLS}"),
    )
    .bind(&code)
    .bind(&name)
    .bind(&category)
    .bind(&direction)
    .bind(default_cost)
    .bind(is_favorite)
    .bind(sort_order)
    .bind(&short_name)
    .bind(&provider_group)
    .bind(&provider_label)
    .bind(&default_channel)
    .bind(interbank_extra_cost)
    .bind(&accent)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| {
        if let sqlx::Error::Database(db_err) = &err
            && db_err.code().as_deref() == Some("23505")
        {
            return AppError::Conflict {
                code: "DUPLICATE_PRODUCT_CODE",
                message: format!("Kode produk \"{code}\" sudah ada."),
                copy_id: None,
            };
        }
        AppError::from(err)
    })?;

    sqlx::query(
        "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, new_value)
         VALUES ($1, 'PRODUCT_CREATED', 'products', $2, $3)",
    )
    .bind(owner.id)
    .bind(created.id)
    .bind(serde_json::to_value(&created).unwrap_or_default())
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(ApiSuccess { data: created })))
}

/// API-15: PATCH /api/v1/products/{id} — OWNER ONLY (soft deactivate).
pub async fn update_product_handler(
    State(state): State<AppState>,
    OwnerUser(owner): OwnerUser,
    Path(id): Path<Uuid>,
    Json(payload): Json<UpdateProductRequest>,
) -> Result<Json<ApiSuccess<ProductDto>>, AppError> {
    let pool = state.require_db()?;
    let mut tx = pool.begin().await?;

    let existing = sqlx::query_as::<_, ProductDto>(&format!(
        "SELECT {PRODUCT_COLS}
         FROM products
         WHERE id = $1
         FOR UPDATE"
    ))
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("Produk tidak ditemukan.".to_string()))?;

    let next_name = match payload.name {
        Some(n) => {
            let trimmed = n.trim().to_string();
            if !(2..=80).contains(&trimmed.chars().count()) {
                return Err(AppError::validation(
                    "Nama produk harus antara 2 sampai 80 karakter.",
                    None,
                ));
            }
            trimmed
        }
        None => existing.name.clone(),
    };

    let next_cat = match payload.category {
        Some(c) => {
            let up = c.trim().to_ascii_uppercase();
            if !VALID_PRODUCT_CATEGORIES.contains(&up.as_str()) {
                return Err(AppError::validation("Kategori produk tidak valid.", None));
            }
            up
        }
        None => existing.category.clone(),
    };

    let next_dir = match payload.cash_flow_direction {
        Some(d) => {
            let up = d.trim().to_ascii_uppercase();
            if !matches!(up.as_str(), "INFLOW" | "OUTFLOW") {
                return Err(AppError::validation(
                    "Arah arus kas harus INFLOW atau OUTFLOW.",
                    None,
                ));
            }
            up
        }
        None => existing.cash_flow_direction.clone(),
    };

    let next_cost = match payload.default_cost_amount {
        Some(c) if c < 0 => {
            return Err(AppError::validation(
                "Biaya bank bawaan tidak boleh negatif.",
                None,
            ));
        }
        Some(c) => c,
        None => existing.default_cost_amount,
    };
    let (short_name, provider_group, provider_label, default_channel, interbank_extra_cost, accent) =
        normalize_product_extras(
            payload.short_name,
            payload.provider_group,
            payload.provider_label,
            payload.default_channel,
            payload.interbank_extra_cost,
            payload.accent,
            Some(&existing),
        )?;

    let updated = sqlx::query_as::<_, ProductDto>(&format!(
        "UPDATE products
         SET name = $1,
             category = $2,
             cash_flow_direction = $3,
             default_cost_amount = $4,
             is_favorite = $5,
             sort_order = $6,
             is_active = $7,
             deactivated_at = CASE WHEN $7 THEN NULL ELSE COALESCE(deactivated_at, NOW()) END,
             short_name = $9,
             provider_group = $10,
             provider_label = $11,
             default_channel = $12,
             interbank_extra_cost = $13,
             accent = $14,
             updated_at = NOW()
         WHERE id = $8
         RETURNING {PRODUCT_COLS}"
    ))
    .bind(&next_name)
    .bind(&next_cat)
    .bind(&next_dir)
    .bind(next_cost)
    .bind(payload.is_favorite.unwrap_or(existing.is_favorite))
    .bind(payload.sort_order.unwrap_or(existing.sort_order))
    .bind(payload.is_active.unwrap_or(existing.is_active))
    .bind(id)
    .bind(&short_name)
    .bind(&provider_group)
    .bind(&provider_label)
    .bind(&default_channel)
    .bind(interbank_extra_cost)
    .bind(&accent)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, old_value, new_value)
         VALUES ($1, 'PRODUCT_UPDATED', 'products', $2, $3, $4)",
    )
    .bind(owner.id)
    .bind(id)
    .bind(serde_json::to_value(&existing).unwrap_or_default())
    .bind(serde_json::to_value(&updated).unwrap_or_default())
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(ApiSuccess { data: updated }))
}

/// API-15: GET /api/v1/profit-rules — OWNER & STAFF (STAFF melihat tarif aktif gerai sendiri + global).
pub async fn list_profit_rules_handler(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<ListProfitRulesQuery>,
) -> Result<Json<ApiSuccess<Vec<ProfitRuleDto>>>, AppError> {
    let pool = state.require_db()?;

    let rows = match user.role {
        UserRole::Owner => {
            let include_inactive = q.include_inactive.unwrap_or(false);
            sqlx::query_as::<_, ProfitRuleDto>(&format!(
                "SELECT {RULE_COLS}
                 FROM profit_rules
                 WHERE ($1::uuid IS NULL OR product_id = $1)
                   AND ($2::uuid IS NULL OR outlet_id = $2)
                   AND ($3::boolean = TRUE OR is_active = TRUE)
                 ORDER BY product_id ASC, outlet_id NULLS FIRST, min_amount ASC"
            ))
            .bind(q.product_id)
            .bind(q.outlet_id)
            .bind(include_inactive)
            .fetch_all(pool)
            .await?
        }
        UserRole::Staff => {
            let staff_outlet = user.outlet_id.ok_or(AppError::Forbidden)?;
            sqlx::query_as::<_, ProfitRuleDto>(&format!(
                "SELECT {RULE_COLS}
                 FROM profit_rules
                 WHERE is_active = TRUE
                   AND (outlet_id IS NULL OR outlet_id = $1)
                   AND ($2::uuid IS NULL OR product_id = $2)
                 ORDER BY product_id ASC, outlet_id NULLS LAST, min_amount ASC"
            ))
            .bind(staff_outlet)
            .bind(q.product_id)
            .fetch_all(pool)
            .await?
        }
    };

    Ok(Json(ApiSuccess { data: rows }))
}

/// API-15: POST /api/v1/profit-rules — OWNER ONLY (BR-01 + anti-overlap + audit_logs).
pub async fn create_profit_rule_handler(
    State(state): State<AppState>,
    OwnerUser(owner): OwnerUser,
    Json(payload): Json<CreateProfitRuleRequest>,
) -> Result<(StatusCode, Json<ApiSuccess<ProfitRuleDto>>), AppError> {
    let candidate = ProfitRule {
        id: Uuid::new_v4(),
        outlet_id: payload.outlet_id,
        product_id: payload.product_id,
        calc_mode: payload.calc_mode,
        min_amount: payload.min_amount,
        max_amount: payload.max_amount,
        profit_amount: payload.profit_amount.unwrap_or(0),
        rate_bps: payload.rate_bps.unwrap_or(0),
        min_profit: payload.min_profit.unwrap_or(0),
        max_profit: payload.max_profit,
        rounding_unit: payload.rounding_unit.unwrap_or(1000),
        tier_step: payload.tier_step.unwrap_or(0),
        tier_fee: payload.tier_fee.unwrap_or(0),
        interbank_profit_add: payload.interbank_profit_add.unwrap_or(0),
        is_active: true,
    };

    validate_rule(&candidate)?;

    let pool = state.require_db()?;
    let mut tx = pool.begin().await?;

    // Kunci & cek anti-overlap untuk pasangan (outlet_id, product_id) yang sama
    let existing_dtos = sqlx::query_as::<_, ProfitRuleDto>(&format!(
        "SELECT {RULE_COLS}
         FROM profit_rules
         WHERE product_id = $1
           AND is_active = TRUE
           AND (($2::uuid IS NULL AND outlet_id IS NULL) OR outlet_id = $2)
         FOR UPDATE"
    ))
    .bind(candidate.product_id)
    .bind(candidate.outlet_id)
    .fetch_all(&mut *tx)
    .await?;

    let existing_domain: Vec<ProfitRule> = existing_dtos.iter().map(dto_to_domain_rule).collect();
    check_no_overlap(&candidate, &existing_domain)?;

    let created = sqlx::query_as::<_, ProfitRuleDto>(&format!(
        "INSERT INTO profit_rules
            (outlet_id, product_id, calc_mode, min_amount, max_amount, profit_amount,
             rate_bps, min_profit, max_profit, rounding_unit, tier_step, tier_fee,
             interbank_profit_add, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, TRUE)
         RETURNING {RULE_COLS}"
    ))
    .bind(candidate.outlet_id)
    .bind(candidate.product_id)
    .bind(calc_mode_to_db(candidate.calc_mode))
    .bind(candidate.min_amount)
    .bind(candidate.max_amount)
    .bind(candidate.profit_amount)
    .bind(candidate.rate_bps)
    .bind(candidate.min_profit)
    .bind(candidate.max_profit)
    .bind(candidate.rounding_unit)
    .bind(candidate.tier_step)
    .bind(candidate.tier_fee)
    .bind(candidate.interbank_profit_add)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| {
        if let sqlx::Error::Database(db_err) = &err
            && db_err.code().as_deref() == Some("23P01")
        {
            return AppError::Conflict {
                code: "OVERLAPPING_TARIFF_RANGE",
                message: "Rentang nominal tarif saling tumpang tindih.".to_string(),
                copy_id: None,
            };
        }
        AppError::from(err)
    })?;

    sqlx::query(
        "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, new_value)
         VALUES ($1, 'PROFIT_RULE_CREATED', 'profit_rules', $2, $3)",
    )
    .bind(owner.id)
    .bind(created.id)
    .bind(serde_json::to_value(&created).unwrap_or_default())
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(ApiSuccess { data: created })))
}

/// API-15: PATCH /api/v1/profit-rules/{id} — OWNER ONLY (BR-01, hanya memengaruhi transaksi baru).
pub async fn update_profit_rule_handler(
    State(state): State<AppState>,
    OwnerUser(owner): OwnerUser,
    Path(id): Path<Uuid>,
    Json(payload): Json<UpdateProfitRuleRequest>,
) -> Result<Json<ApiSuccess<ProfitRuleDto>>, AppError> {
    let pool = state.require_db()?;
    let mut tx = pool.begin().await?;

    let existing = sqlx::query_as::<_, ProfitRuleDto>(&format!(
        "SELECT {RULE_COLS}
         FROM profit_rules
         WHERE id = $1
         FOR UPDATE"
    ))
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("Aturan tarif tidak ditemukan.".to_string()))?;

    let candidate = ProfitRule {
        id,
        outlet_id: existing.outlet_id,
        product_id: existing.product_id,
        calc_mode: payload
            .calc_mode
            .unwrap_or_else(|| calc_mode_from_db(&existing.calc_mode)),
        min_amount: payload.min_amount.unwrap_or(existing.min_amount),
        max_amount: payload.max_amount.unwrap_or(existing.max_amount),
        profit_amount: payload.profit_amount.unwrap_or(existing.profit_amount),
        rate_bps: payload.rate_bps.unwrap_or(existing.rate_bps),
        min_profit: payload.min_profit.unwrap_or(existing.min_profit),
        max_profit: payload.max_profit.unwrap_or(existing.max_profit),
        rounding_unit: payload.rounding_unit.unwrap_or(existing.rounding_unit),
        tier_step: payload.tier_step.unwrap_or(existing.tier_step),
        tier_fee: payload.tier_fee.unwrap_or(existing.tier_fee),
        interbank_profit_add: payload
            .interbank_profit_add
            .unwrap_or(existing.interbank_profit_add),
        is_active: payload.is_active.unwrap_or(existing.is_active),
    };

    validate_rule(&candidate)?;

    if candidate.is_active {
        let siblings = sqlx::query_as::<_, ProfitRuleDto>(&format!(
            "SELECT {RULE_COLS}
             FROM profit_rules
             WHERE product_id = $1
               AND id <> $2
               AND is_active = TRUE
               AND (($3::uuid IS NULL AND outlet_id IS NULL) OR outlet_id = $3)
             FOR UPDATE"
        ))
        .bind(candidate.product_id)
        .bind(id)
        .bind(candidate.outlet_id)
        .fetch_all(&mut *tx)
        .await?;

        let sibling_rules: Vec<ProfitRule> = siblings.iter().map(dto_to_domain_rule).collect();
        check_no_overlap(&candidate, &sibling_rules)?;
    }

    let updated = sqlx::query_as::<_, ProfitRuleDto>(&format!(
        "UPDATE profit_rules
         SET calc_mode = $1,
             min_amount = $2,
             max_amount = $3,
             profit_amount = $4,
             rate_bps = $5,
             min_profit = $6,
             max_profit = $7,
             rounding_unit = $8,
             tier_step = $9,
             tier_fee = $10,
             interbank_profit_add = $11,
             is_active = $12,
             updated_at = NOW()
         WHERE id = $13
         RETURNING {RULE_COLS}"
    ))
    .bind(calc_mode_to_db(candidate.calc_mode))
    .bind(candidate.min_amount)
    .bind(candidate.max_amount)
    .bind(candidate.profit_amount)
    .bind(candidate.rate_bps)
    .bind(candidate.min_profit)
    .bind(candidate.max_profit)
    .bind(candidate.rounding_unit)
    .bind(candidate.tier_step)
    .bind(candidate.tier_fee)
    .bind(candidate.interbank_profit_add)
    .bind(candidate.is_active)
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, old_value, new_value)
         VALUES ($1, 'PROFIT_RULE_UPDATED', 'profit_rules', $2, $3, $4)",
    )
    .bind(owner.id)
    .bind(id)
    .bind(serde_json::to_value(&existing).unwrap_or_default())
    .bind(serde_json::to_value(&updated).unwrap_or_default())
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(ApiSuccess { data: updated }))
}

/// API-15: GET /api/v1/profit-rules/quote?productId=&amount=&outletId= — Preview tarif 3 mode (BR-01).
pub async fn quote_profit_handler(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<ProfitQuoteQuery>,
) -> Result<Json<ApiSuccess<ProfitQuoteResponse>>, AppError> {
    let pool = state.require_db()?;

    let product = sqlx::query_as::<_, ProductDto>(&format!(
        "SELECT {PRODUCT_COLS}
         FROM products
         WHERE id = $1 AND is_active = TRUE"
    ))
    .bind(q.product_id)
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Produk tidak ditemukan atau nonaktif.".to_string()))?;

    let effective_outlet = user.effective_outlet_id(q.outlet_id);

    let rule_dtos = sqlx::query_as::<_, ProfitRuleDto>(&format!(
        "SELECT {RULE_COLS}
         FROM profit_rules
         WHERE product_id = $1
           AND is_active = TRUE
           AND (outlet_id IS NULL OR outlet_id = $2)"
    ))
    .bind(q.product_id)
    .bind(effective_outlet)
    .fetch_all(pool)
    .await?;

    let rules: Vec<ProfitRule> = rule_dtos.iter().map(dto_to_domain_rule).collect();
    let lookup_outlet = effective_outlet.unwrap_or_else(Uuid::nil);

    let provider = q
        .provider
        .as_deref()
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .map(|p| p.chars().take(40).collect::<String>());
    let is_interbank = is_interbank_provider(&product.provider_group, provider.as_deref());
    let cost_amount = effective_cost_amount(
        product.default_cost_amount,
        product.interbank_extra_cost,
        is_interbank,
    );

    let (profit_amount, matched_rule_id, calc_mode) =
        match resolve_profit(&rules, lookup_outlet, q.product_id, q.amount, is_interbank) {
            Some((profit, rid)) => {
                let mode = rules.iter().find(|r| r.id == rid).map(|r| r.calc_mode);
                (profit, Some(rid), mode)
            }
            None => (0, None, None),
        };
    // Selisih terhadap perhitungan "seolah sesama BRI" = tambahan antar bank yang nyata.
    let profit_without_interbank = if is_interbank {
        resolve_profit(&rules, lookup_outlet, q.product_id, q.amount, false)
            .map(|(p, _)| p)
            .unwrap_or(0)
    } else {
        profit_amount
    };
    let interbank_surcharge = (profit_amount - profit_without_interbank).max(0)
        + (cost_amount - product.default_cost_amount.max(0)).max(0);

    let amounts = compute_transaction_amounts(q.amount, profit_amount, cost_amount)?;

    Ok(Json(ApiSuccess {
        data: ProfitQuoteResponse {
            product_id: product.id,
            principal_amount: amounts.principal_amount,
            matched_rule_id,
            calc_mode,
            profit_amount: amounts.profit_amount,
            default_cost_amount: product.default_cost_amount,
            total_amount: amounts.total_amount,
            net_profit: amounts.net_profit,
            cash_flow_direction: product.cash_flow_direction,
            cost_amount: amounts.cost_amount,
            is_interbank,
            interbank_surcharge,
            provider,
        },
    }))
}
