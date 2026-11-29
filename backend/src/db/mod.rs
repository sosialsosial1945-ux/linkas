use sqlx::PgPool;
use sqlx::postgres::PgPoolOptions;
use std::time::Duration;

/// Buat connection pool PostgreSQL runtime (least-privilege `linkkas_app` role).
/// Migrasi schema dikelola oleh Drizzle (`npm run db:migrate`) memakai role owner.
pub async fn connect_pool(database_url: &str) -> Result<PgPool, sqlx::Error> {
    PgPoolOptions::new()
        .max_connections(15)
        .min_connections(1)
        .acquire_timeout(Duration::from_secs(15))
        .connect(database_url)
        .await
}
