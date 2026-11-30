use std::env;
use std::net::SocketAddr;

use linkkas_api::db;
use linkkas_api::observability::otel::init_telemetry;
use linkkas_api::routes::build_router;
use linkkas_api::state::AppState;

#[tokio::main]
async fn main() {
    // Load .env.local from repo root or parent directory when running locally
    let _ = dotenvy::from_filename(".env.local");
    let _ = dotenvy::from_filename("../.env.local");
    let _ = dotenvy::dotenv();

    let _telemetry = init_telemetry();

    let db_pool = match env::var("DATABASE_URL") {
        Ok(url) if !url.trim().is_empty() => match db::connect_pool(&url).await {
            Ok(pool) => {
                // Schema migrations dikelola oleh Drizzle (`npm run db:migrate`) memakai role owner.
                // Runtime API menggunakan role least-privilege (`linkkas_app`) tanpa hak DDL.
                tracing::info!("PostgreSQL connected with least-privilege runtime pool");
                Some(pool)
            }
            Err(err) => {
                tracing::warn!(error = %err, "Starting API without active PostgreSQL connection");
                None
            }
        },
        _ => None,
    };

    let cookie_secure = env::var("NODE_ENV")
        .map(|v| v.eq_ignore_ascii_case("production"))
        .unwrap_or(false);
    let trust_proxy = env::var("TRUST_PROXY")
        .map(|v| v.eq_ignore_ascii_case("true") || v == "1")
        .unwrap_or(false);
    // Mode demo (tombol masuk cepat Owner/Penjaga) hanya aktif jika ENABLE_DEMO_LOGIN=true
    // atau di environment non-produksi selama tidak dimatikan eksplisit.
    let demo_login_enabled = match env::var("ENABLE_DEMO_LOGIN") {
        Ok(v) => v.eq_ignore_ascii_case("true") || v == "1",
        Err(_) => !cookie_secure,
    };

    let state = AppState::new(db_pool, cookie_secure)
        .with_trust_proxy(trust_proxy)
        .with_demo_login(demo_login_enabled);
    if state.db.is_some() {
        tokio::spawn(linkkas_api::routes::insight_jobs::run_daily(state.clone()));
    }
    let app = build_router(state);

    let has_platform_port = env::var("PORT").ok().is_some_and(|v| !v.trim().is_empty());
    let default_host = if has_platform_port {
        // Railway private networking (`*.railway.internal`) memakai dual-stack IPv6/IPv4
        std::net::IpAddr::V6(std::net::Ipv6Addr::UNSPECIFIED)
    } else {
        std::net::IpAddr::V4(std::net::Ipv4Addr::LOCALHOST)
    };
    let host: std::net::IpAddr = env::var("RUST_API_HOST")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(default_host);
    let port: u16 = env::var("PORT")
        .or_else(|_| env::var("RUST_API_PORT"))
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(8080);
    let addr = SocketAddr::new(host, port);
    tracing::info!(%host, port, trust_proxy, demo_login_enabled, "LinkKas Rust API listening");

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("failed to bind TCP listener");

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .expect("server error");
}

async fn shutdown_signal() {
    let _ = tokio::signal::ctrl_c().await;
    tracing::info!("Shutdown signal received, draining connections");
}
