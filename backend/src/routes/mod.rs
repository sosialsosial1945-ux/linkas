pub mod ai_insights;
pub mod auth;
pub mod catalog;
pub mod expenses;
pub mod health;
pub mod insight_ai;
pub mod insight_jobs;
pub mod insight_kasir;
pub mod insight_owner;
pub mod outlets;
pub mod receipts;
pub mod receivables;
pub mod reports;
pub mod transactions;
pub mod users;
pub mod voids;

use axum::Router;
use axum::routing::{get, patch, post};
use tower_http::limit::RequestBodyLimitLayer;
use tower_http::trace::TraceLayer;

use crate::state::AppState;

/// Rakit seluruh router `/api/v1/*` (dipakai oleh `main.rs` dan integration test).
pub fn build_router(state: AppState) -> Router {
    Router::new()
        // Health
        .route("/api/v1/health", get(health::health_handler))
        // T-004: Auth 1 Pintu (API-01..03) + Demo Quick Login (env-gated, mati di produksi)
        .route("/api/v1/auth/login", post(auth::login_handler))
        .route("/api/v1/auth/logout", post(auth::logout_handler))
        .route("/api/v1/auth/me", get(auth::me_handler))
        .route("/api/v1/auth/demo-status", get(auth::demo_status_handler))
        .route("/api/v1/auth/demo-login", post(auth::demo_login_handler))
        // Pembaca Struk EDC / BRILink Mobile (Gemini Vision + Parser Deterministik)
        .route(
            "/api/v1/receipts/parse",
            post(receipts::parse_receipt_handler),
        )
        // T-005: Master Data (API-13..15)
        .route(
            "/api/v1/outlets",
            get(outlets::list_outlets_handler).post(outlets::create_outlet_handler),
        )
        .route(
            "/api/v1/outlets/{id}",
            patch(outlets::update_outlet_handler),
        )
        .route(
            "/api/v1/users",
            get(users::list_users_handler).post(users::create_user_handler),
        )
        .route("/api/v1/users/{id}", patch(users::update_user_handler))
        .route(
            "/api/v1/users/{id}/deactivate",
            post(users::deactivate_user_handler),
        )
        .route(
            "/api/v1/products",
            get(catalog::list_products_handler).post(catalog::create_product_handler),
        )
        .route(
            "/api/v1/products/{id}",
            patch(catalog::update_product_handler),
        )
        .route(
            "/api/v1/profit-rules",
            get(catalog::list_profit_rules_handler).post(catalog::create_profit_rule_handler),
        )
        .route(
            "/api/v1/profit-rules/quote",
            get(catalog::quote_profit_handler),
        )
        .route(
            "/api/v1/profit-rules/{id}",
            patch(catalog::update_profit_rule_handler),
        )
        // T-006: Transaksi & Ringkasan Kasir (API-04, API-05, API-11)
        .route(
            "/api/v1/transactions",
            get(transactions::list_transactions_handler)
                .post(transactions::create_transaction_handler),
        )
        .route(
            "/api/v1/kasir/today-summary",
            get(transactions::kasir_today_summary_handler),
        )
        // T-007: Pembatalan Berbasis Approval (API-06..08) & Uang Belum Kembali (BR-17)
        .route(
            "/api/v1/transactions/{id}/request-void",
            post(voids::request_void_handler),
        )
        .route(
            "/api/v1/void-requests",
            get(voids::list_void_requests_handler),
        )
        .route(
            "/api/v1/void-requests/{id}/decision",
            post(voids::decide_void_handler),
        )
        .route(
            "/api/v1/receivables",
            get(receivables::list_receivables_handler).post(receivables::create_receivable_handler),
        )
        .route(
            "/api/v1/receivables/{id}/payments",
            post(receivables::record_receivable_payment_handler),
        )
        .route(
            "/api/v1/receivables/{id}/write-off",
            post(receivables::write_off_receivable_handler),
        )
        // T-008: Pengeluaran Operasional (API-09)
        .route(
            "/api/v1/expenses",
            get(expenses::list_expenses_handler).post(expenses::create_expense_handler),
        )
        .route(
            "/api/v1/expenses/{id}/void",
            post(expenses::void_expense_handler),
        )
        // T-012 & T-013: Dashboard Owner, Ekspor CSV, Audit Log, & AI Business Insights (API-10, API-12, API-16)
        .route(
            "/api/v1/reports/dashboard",
            get(reports::owner_dashboard_handler),
        )
        .route(
            "/api/v1/exports/report",
            get(reports::export_report_handler),
        )
        .route("/api/v1/audit-logs", get(reports::list_audit_logs_handler))
        .route("/api/v1/ai/insights", get(ai_insights::ai_insights_handler))
        // Progres & Strategi (AI): endpoint Owner & Kasir sengaja terpisah (A10)
        .route(
            "/api/v1/owner/outlets/{id}/insight",
            get(insight_owner::owner_outlet_insight_handler),
        )
        .route(
            "/api/v1/owner/outlets/{id}/insight/feedback",
            post(insight_owner::owner_insight_feedback_handler),
        )
        .route(
            "/api/v1/kasir/insight",
            get(insight_kasir::kasir_insight_handler),
        )
        .layer(RequestBodyLimitLayer::new(6 * 1024 * 1024)) // 6 MB cap (receipt max 5 MB)
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}
