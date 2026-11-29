use axum::body::{Body, to_bytes};
use axum::http::{Request, StatusCode, header};
use serde_json::Value;
use tower::ServiceExt;

use linkkas_api::routes::build_router;
use linkkas_api::state::AppState;

#[tokio::test]
async fn health_endpoint_returns_ok_without_db() {
    let app = build_router(AppState::new(None, false));

    let response = app
        .oneshot(
            Request::builder()
                .uri("/api/v1/health")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(
        response
            .headers()
            .get(header::CACHE_CONTROL)
            .and_then(|v| v.to_str().ok()),
        Some("no-store, max-age=0")
    );
    let body = to_bytes(response.into_body(), 1024 * 64).await.unwrap();
    let json: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(json["status"], "ok");
    assert!(json["timestamp"].is_string());
    // Jangan pernah bocorkan info stack/DB/service di endpoint health publik
    assert!(json.get("runtime").is_none());
    assert!(json.get("database").is_none());
    assert!(json.get("service").is_none());
    assert!(json.get("timezone").is_none());
}

#[tokio::test]
async fn protected_endpoints_reject_unauthenticated_requests_with_401() {
    let app = build_router(AppState::new(None, false));

    for uri in [
        "/api/v1/auth/me",
        "/api/v1/outlets",
        "/api/v1/users",
        "/api/v1/products",
        "/api/v1/profit-rules",
        "/api/v1/transactions",
        "/api/v1/kasir/today-summary",
        "/api/v1/void-requests",
        "/api/v1/receivables",
        "/api/v1/expenses",
        "/api/v1/reports/dashboard",
        "/api/v1/exports/report?type=pnl",
        "/api/v1/audit-logs",
        "/api/v1/ai/insights",
    ] {
        let response = app
            .clone()
            .oneshot(Request::builder().uri(uri).body(Body::empty()).unwrap())
            .await
            .unwrap();

        assert_eq!(response.status(), StatusCode::UNAUTHORIZED, "URI: {uri}");
        let body = to_bytes(response.into_body(), 1024 * 64).await.unwrap();
        let json: Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(json["error"]["code"], "UNAUTHORIZED");
    }
}

#[tokio::test]
async fn login_rate_limit_blocks_11th_request_from_same_ip() {
    let app = build_router(AppState::new(None, false));

    for attempt in 1..=10 {
        let response = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/auth/login")
                    .header(header::CONTENT_TYPE, "application/json")
                    .header("x-forwarded-for", "203.0.113.42")
                    .body(Body::from(r#"{"userCode":"","secret":""}"#))
                    .unwrap(),
            )
            .await
            .unwrap();

        assert_eq!(
            response.status(),
            StatusCode::UNAUTHORIZED,
            "Attempt {attempt} should hit invalid credentials"
        );
        let body = to_bytes(response.into_body(), 1024 * 64).await.unwrap();
        let json: Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(json["error"]["code"], "INVALID_CREDENTIALS");
        assert_eq!(json["error"]["copyId"], "CP-001");
    }

    // 11th request within 15 minutes must be rate-limited (429)
    let blocked = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v1/auth/login")
                .header(header::CONTENT_TYPE, "application/json")
                .header("x-forwarded-for", "203.0.113.42")
                .body(Body::from(r#"{"userCode":"OWN-01","secret":"123456"}"#))
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(blocked.status(), StatusCode::TOO_MANY_REQUESTS);
    let body = to_bytes(blocked.into_body(), 1024 * 64).await.unwrap();
    let json: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(json["error"]["code"], "RATE_LIMITED");
}

#[tokio::test]
async fn logout_clears_httponly_session_cookie() {
    let app = build_router(AppState::new(None, true));

    let response = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v1/auth/logout")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(response.status(), StatusCode::OK);
    let set_cookie = response
        .headers()
        .get(header::SET_COOKIE)
        .unwrap()
        .to_str()
        .unwrap();
    assert!(set_cookie.contains("linkkas_session="));
    assert!(set_cookie.contains("Max-Age=0"));
    assert!(set_cookie.contains("HttpOnly"));
    assert!(set_cookie.contains("Secure"));
}

#[tokio::test]
async fn br07_hard_delete_endpoints_do_not_exist() {
    let app = build_router(AppState::new(None, false));

    for uri in [
        "/api/v1/transactions",
        "/api/v1/void-requests",
        "/api/v1/expenses",
        "/api/v1/receivables",
    ] {
        let response = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("DELETE")
                    .uri(uri)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        assert_eq!(
            response.status(),
            StatusCode::METHOD_NOT_ALLOWED,
            "DELETE must never be allowed on {uri} (BR-07)"
        );
    }
}

#[tokio::test]
async fn spoofed_xff_headers_cannot_bypass_login_rate_limit_when_trust_proxy_false() {
    let app = build_router(AppState::new(None, false));

    for attempt in 1..=10 {
        let response = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/auth/login")
                    .header(header::CONTENT_TYPE, "application/json")
                    .header("x-forwarded-for", format!("198.51.100.{attempt}"))
                    .body(Body::from(r#"{"userCode":"","secret":""}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    }

    // Request ke-11 dengan X-Forwarded-For palsu berbeda tetap harus kena 429
    let blocked = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v1/auth/login")
                .header(header::CONTENT_TYPE, "application/json")
                .header("x-forwarded-for", "203.0.113.99")
                .body(Body::from(r#"{"userCode":"OWN-01","secret":"123456"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(blocked.status(), StatusCode::TOO_MANY_REQUESTS);
}

#[tokio::test]
async fn trusted_proxy_uses_rightmost_xff_hop_instead_of_client_spoofed_left_hop() {
    let app = build_router(AppState::new(None, false).with_trust_proxy(true));

    for attempt in 1..=10 {
        let response = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/v1/auth/login")
                    .header(header::CONTENT_TYPE, "application/json")
                    // Penyerang memalsukan hop kiri, tapi proxy menambahkan IP asli di kanan
                    .header(
                        "x-forwarded-for",
                        format!("10.99.99.{attempt}, 203.0.113.77"),
                    )
                    .body(Body::from(r#"{"userCode":"","secret":""}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    }

    let blocked = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v1/auth/login")
                .header(header::CONTENT_TYPE, "application/json")
                .header("x-forwarded-for", "1.2.3.4, 203.0.113.77")
                .body(Body::from(r#"{"userCode":"OWN-01","secret":"123456"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(blocked.status(), StatusCode::TOO_MANY_REQUESTS);
}

#[tokio::test]
async fn metrics_and_internal_log_endpoints_are_not_exposed() {
    let app = build_router(AppState::new(None, false));

    for uri in ["/metrics", "/api/v1/metrics", "/logs", "/api/v1/logs"] {
        let response = app
            .clone()
            .oneshot(Request::builder().uri(uri).body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(
            response.status(),
            StatusCode::NOT_FOUND,
            "Internal endpoint {uri} must not be exposed"
        );
    }
}

#[tokio::test]
async fn demo_login_is_blocked_with_404_when_disabled_in_production() {
    let app = build_router(AppState::new(None, true)); // demo_login_enabled defaults to false

    let status_res = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/v1/auth/demo-status")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(status_res.status(), StatusCode::OK);
    let body = to_bytes(status_res.into_body(), 1024 * 64).await.unwrap();
    let json: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(json["data"]["enabled"], false);

    let login_res = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v1/auth/demo-login")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"role":"OWNER"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(login_res.status(), StatusCode::NOT_FOUND);

    // Endpoint pembaca struk wajib login (401 tanpa cookie)
    let receipt_res = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v1/receipts/parse")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"rawText":"TARIK TUNAI Rp500.000"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(receipt_res.status(), StatusCode::UNAUTHORIZED);
}
