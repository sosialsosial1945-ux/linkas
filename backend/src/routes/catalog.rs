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
    CalcMode, ProfitRule, check_no_overlap, resolve_profit, validate_rule,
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

#[derive(Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ProductDto {
    pub id: Uuid,
    pub code: String,
    pub name: String,
    pub category: String,
    pub cash_flow_direction: String,
    pub default_cost_amount: i64,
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
    pub is_active: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfitQuoteQuery {
    pub product_id: Uuid,
    pub amount: i64,
    pub outlet_id: Option<Uuid>,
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
}

fn calc_mode_to_db(mode: CalcMode) -> &'static str {
    match mode {
        CalcMode::FlatTier => "FLAT_TIER",
        CalcMode::Percentage => "PERCENTAGE",
        CalcMode::SellMinusCost => "SELL_MINUS_COST",
    }
}

fn calc_mode_from_db(raw: &str) -> CalcMode {
    match raw {
        "PERCENTAGE" => CalcMode::Percentage,
        "SELL_MINUS_COST" => CalcMode::SellMinusCost,
        _ => CalcMode::FlatTier,
    }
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
        is_active: r.is_active,
    }
}

/// API-15: GET /api/v1/products — OWNER & STAFF (STAFF hanya melihat produk aktif).
pub async fn list_products_handler(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<ListProductsQuery>,
) -> Result<Json<ApiSuccess<Vec<ProductDto>>>, AppError> {
    let pool = state.require_db()?;
    let include_inactive = user.role == UserRole::Owner && q.include_inactive.unwrap_or(false);

    let rows = sqlx::query_as::<_, ProductDto>(
        "SELECT id, code, name, category, cash_flow_direction, default_cost_amount,
                is_favorite, sort_order, is_active, created_at, updated_at
         FROM products
         WHERE ($1::boolean = TRUE OR is_active = TRUE)
         ORDER BY is_favorite DESC, sort_order ASC, name ASC",
    )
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

    let pool = state.require_db()?;
    let mut tx = pool.begin().await?;

    let created = sqlx::query_as::<_, ProductDto>(
        "INSERT INTO products (code, name, category, cash_flow_direction, default_cost_amount, is_favorite, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, code, name, category, cash_flow_direction, default_cost_amount,
                   is_favorite, sort_order, is_active, created_at, updated_at",
    )
    .bind(&code)
    .bind(&name)
    .bind(&category)
    .bind(&direction)
    .bind(default_cost)
    .bind(is_favorite)
    .bind(sort_order)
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

    let existing = sqlx::query_as::<_, ProductDto>(
        "SELECT id, code, name, category, cash_flow_direction, default_cost_amount,
                is_favorite, sort_order, is_active, created_at, updated_at
         FROM products
         WHERE id = $1
         FOR UPDATE",
    )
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

    let updated = sqlx::query_as::<_, ProductDto>(
        "UPDATE products
         SET name = $1,
             category = $2,
             cash_flow_direction = $3,
             default_cost_amount = $4,
             is_favorite = $5,
             sort_order = $6,
             is_active = $7,
             deactivated_at = CASE WHEN $7 THEN NULL ELSE COALESCE(deactivated_at, NOW()) END,
             updated_at = NOW()
         WHERE id = $8
         RETURNING id, code, name, category, cash_flow_direction, default_cost_amount,
                   is_favorite, sort_order, is_active, created_at, updated_at",
    )
    .bind(&next_name)
    .bind(&next_cat)
    .bind(&next_dir)
    .bind(next_cost)
    .bind(payload.is_favorite.unwrap_or(existing.is_favorite))
    .bind(payload.sort_order.unwrap_or(existing.sort_order))
    .bind(payload.is_active.unwrap_or(existing.is_active))
    .bind(id)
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
            sqlx::query_as::<_, ProfitRuleDto>(
                "SELECT id, outlet_id, product_id, calc_mode, min_amount, max_amount,
                        profit_amount, rate_bps, min_profit, max_profit, rounding_unit,
                        is_active, created_at, updated_at
                 FROM profit_rules
                 WHERE ($1::uuid IS NULL OR product_id = $1)
                   AND ($2::uuid IS NULL OR outlet_id = $2)
                   AND ($3::boolean = TRUE OR is_active = TRUE)
                 ORDER BY product_id ASC, outlet_id NULLS FIRST, min_amount ASC",
            )
            .bind(q.product_id)
            .bind(q.outlet_id)
            .bind(include_inactive)
            .fetch_all(pool)
            .await?
        }
        UserRole::Staff => {
            let staff_outlet = user.outlet_id.ok_or(AppError::Forbidden)?;
            sqlx::query_as::<_, ProfitRuleDto>(
                "SELECT id, outlet_id, product_id, calc_mode, min_amount, max_amount,
                        profit_amount, rate_bps, min_profit, max_profit, rounding_unit,
                        is_active, created_at, updated_at
                 FROM profit_rules
                 WHERE is_active = TRUE
                   AND (outlet_id IS NULL OR outlet_id = $1)
                   AND ($2::uuid IS NULL OR product_id = $2)
                 ORDER BY product_id ASC, outlet_id NULLS LAST, min_amount ASC",
            )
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
        is_active: true,
    };

    validate_rule(&candidate)?;

    let pool = state.require_db()?;
    let mut tx = pool.begin().await?;

    // Kunci & cek anti-overlap untuk pasangan (outlet_id, product_id) yang sama
    let existing_dtos = sqlx::query_as::<_, ProfitRuleDto>(
        "SELECT id, outlet_id, product_id, calc_mode, min_amount, max_amount,
                profit_amount, rate_bps, min_profit, max_profit, rounding_unit,
                is_active, created_at, updated_at
         FROM profit_rules
         WHERE product_id = $1
           AND is_active = TRUE
           AND (($2::uuid IS NULL AND outlet_id IS NULL) OR outlet_id = $2)
         FOR UPDATE",
    )
    .bind(candidate.product_id)
    .bind(candidate.outlet_id)
    .fetch_all(&mut *tx)
    .await?;

    let existing_domain: Vec<ProfitRule> = existing_dtos.iter().map(dto_to_domain_rule).collect();
    check_no_overlap(&candidate, &existing_domain)?;

    let created = sqlx::query_as::<_, ProfitRuleDto>(
        "INSERT INTO profit_rules
            (outlet_id, product_id, calc_mode, min_amount, max_amount, profit_amount,
             rate_bps, min_profit, max_profit, rounding_unit, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, TRUE)
         RETURNING id, outlet_id, product_id, calc_mode, min_amount, max_amount,
                   profit_amount, rate_bps, min_profit, max_profit, rounding_unit,
                   is_active, created_at, updated_at",
    )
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

    let existing = sqlx::query_as::<_, ProfitRuleDto>(
        "SELECT id, outlet_id, product_id, calc_mode, min_amount, max_amount,
                profit_amount, rate_bps, min_profit, max_profit, rounding_unit,
                is_active, created_at, updated_at
         FROM profit_rules
         WHERE id = $1
         FOR UPDATE",
    )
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
        is_active: payload.is_active.unwrap_or(existing.is_active),
    };

    validate_rule(&candidate)?;

    if candidate.is_active {
        let siblings = sqlx::query_as::<_, ProfitRuleDto>(
            "SELECT id, outlet_id, product_id, calc_mode, min_amount, max_amount,
                    profit_amount, rate_bps, min_profit, max_profit, rounding_unit,
                    is_active, created_at, updated_at
             FROM profit_rules
             WHERE product_id = $1
               AND id <> $2
               AND is_active = TRUE
               AND (($3::uuid IS NULL AND outlet_id IS NULL) OR outlet_id = $3)
             FOR UPDATE",
        )
        .bind(candidate.product_id)
        .bind(id)
        .bind(candidate.outlet_id)
        .fetch_all(&mut *tx)
        .await?;

        let sibling_rules: Vec<ProfitRule> = siblings.iter().map(dto_to_domain_rule).collect();
        check_no_overlap(&candidate, &sibling_rules)?;
    }

    let updated = sqlx::query_as::<_, ProfitRuleDto>(
        "UPDATE profit_rules
         SET calc_mode = $1,
             min_amount = $2,
             max_amount = $3,
             profit_amount = $4,
             rate_bps = $5,
             min_profit = $6,
             max_profit = $7,
             rounding_unit = $8,
             is_active = $9,
             updated_at = NOW()
         WHERE id = $10
         RETURNING id, outlet_id, product_id, calc_mode, min_amount, max_amount,
                   profit_amount, rate_bps, min_profit, max_profit, rounding_unit,
                   is_active, created_at, updated_at",
    )
    .bind(calc_mode_to_db(candidate.calc_mode))
    .bind(candidate.min_amount)
    .bind(candidate.max_amount)
    .bind(candidate.profit_amount)
    .bind(candidate.rate_bps)
    .bind(candidate.min_profit)
    .bind(candidate.max_profit)
    .bind(candidate.rounding_unit)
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

    let product = sqlx::query_as::<_, ProductDto>(
        "SELECT id, code, name, category, cash_flow_direction, default_cost_amount,
                is_favorite, sort_order, is_active, created_at, updated_at
         FROM products
         WHERE id = $1 AND is_active = TRUE",
    )
    .bind(q.product_id)
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Produk tidak ditemukan atau nonaktif.".to_string()))?;

    let effective_outlet = user.effective_outlet_id(q.outlet_id);

    let rule_dtos = sqlx::query_as::<_, ProfitRuleDto>(
        "SELECT id, outlet_id, product_id, calc_mode, min_amount, max_amount,
                profit_amount, rate_bps, min_profit, max_profit, rounding_unit,
                is_active, created_at, updated_at
         FROM profit_rules
         WHERE product_id = $1
           AND is_active = TRUE
           AND (outlet_id IS NULL OR outlet_id = $2)",
    )
    .bind(q.product_id)
    .bind(effective_outlet)
    .fetch_all(pool)
    .await?;

    let rules: Vec<ProfitRule> = rule_dtos.iter().map(dto_to_domain_rule).collect();
    let lookup_outlet = effective_outlet.unwrap_or_else(Uuid::nil);

    let (profit_amount, matched_rule_id, calc_mode) =
        match resolve_profit(&rules, lookup_outlet, q.product_id, q.amount) {
            Some((profit, rid)) => {
                let mode = rules.iter().find(|r| r.id == rid).map(|r| r.calc_mode);
                (profit, Some(rid), mode)
            }
            None => (0, None, None),
        };

    let amounts =
        compute_transaction_amounts(q.amount, profit_amount, product.default_cost_amount)?;

    Ok(Json(ApiSuccess {
        data: ProfitQuoteResponse {
            product_id: product.id,
            principal_amount: amounts.principal_amount,
            matched_rule_id,
            calc_mode,
            profit_amount: amounts.profit_amount,
            default_cost_amount: amounts.cost_amount,
            total_amount: amounts.total_amount,
            net_profit: amounts.net_profit,
            cash_flow_direction: product.cash_flow_direction,
        },
    }))
}
