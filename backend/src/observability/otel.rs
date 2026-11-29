use std::collections::HashMap;
use std::env;
use std::fmt;
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use opentelemetry::KeyValue;
use opentelemetry::logs::{AnyValue, LogRecord as _, Logger as _, LoggerProvider as _, Severity};
use opentelemetry::trace::TraceContextExt;
use opentelemetry_otlp::{WithExportConfig, WithHttpConfig};
use opentelemetry_sdk::Resource;
use opentelemetry_sdk::logs::{SdkLogger, SdkLoggerProvider};
use opentelemetry_sdk::metrics::{PeriodicReader, SdkMeterProvider};
use opentelemetry_sdk::trace::SdkTracerProvider;
use tracing::field::{Field, Visit};
use tracing::{Event, Level, Subscriber};
use tracing_opentelemetry::OpenTelemetrySpanExt;
use tracing_subscriber::EnvFilter;
use tracing_subscriber::layer::{Context, Layer, SubscriberExt};
use tracing_subscriber::registry::LookupSpan;
use tracing_subscriber::util::SubscriberInitExt;

use crate::observability::pii::{is_forbidden_pii_key, scrub_string_secrets};

pub struct TelemetryGuards {
    pub _sentry: Option<sentry::ClientInitGuard>,
    pub tracer_provider: Option<SdkTracerProvider>,
    pub meter_provider: Option<SdkMeterProvider>,
    pub logger_provider: Option<SdkLoggerProvider>,
}

impl Drop for TelemetryGuards {
    fn drop(&mut self) {
        if let Some(provider) = self.tracer_provider.take() {
            let _ = provider.shutdown();
        }
        if let Some(provider) = self.meter_provider.take() {
            let _ = provider.shutdown();
        }
        if let Some(provider) = self.logger_provider.take() {
            let _ = provider.shutdown();
        }
    }
}

fn parse_otlp_headers(raw: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for part in raw.split(',') {
        let trimmed = part.trim();
        if let Some((k, v)) = trimmed.split_once('=') {
            let key = k.trim();
            let val = v.trim();
            if !key.is_empty() && !val.is_empty() {
                map.insert(key.to_string(), val.to_string());
            }
        }
    }
    map
}

/// Scrubbing PII/secret pada event Sentry sebelum dikirim keluar (UU PDP & docs/09 bagian 6).
pub fn sanitize_sentry_event<'a>(
    mut event: sentry::protocol::Event<'a>,
) -> sentry::protocol::Event<'a> {
    if let Some(msg) = event.message.as_mut() {
        *msg = scrub_string_secrets(msg);
    }

    for exc in &mut event.exception.values {
        if let Some(val) = exc.value.as_mut() {
            *val = scrub_string_secrets(val);
        }
    }

    for crumb in &mut event.breadcrumbs.values {
        if let Some(msg) = crumb.message.as_mut() {
            *msg = scrub_string_secrets(msg);
        }
        for (k, v) in &mut crumb.data {
            if is_forbidden_pii_key(k) {
                *v = serde_json::Value::String("[REDACTED]".to_string());
            } else if let serde_json::Value::String(s) = v {
                *s = scrub_string_secrets(s);
            }
        }
    }

    if let Some(req) = event.request.as_mut() {
        for (k, v) in &mut req.headers {
            if is_forbidden_pii_key(k) {
                *v = "[REDACTED]".to_string();
            } else {
                *v = scrub_string_secrets(v);
            }
        }
        if req.cookies.is_some() {
            req.cookies = Some("[REDACTED]".to_string());
        }
        if let Some(qs) = req.query_string.as_mut() {
            *qs = scrub_string_secrets(qs);
        }
        if let Some(data) = req.data.as_mut() {
            *data = scrub_string_secrets(data);
        }
    }

    for (k, v) in &mut event.extra {
        if is_forbidden_pii_key(k) {
            *v = serde_json::Value::String("[REDACTED]".to_string());
        } else if let serde_json::Value::String(s) = v {
            *s = scrub_string_secrets(s);
        }
    }

    event
}

struct SanitizedFieldVisitor {
    message: Option<String>,
    fields: Vec<(String, String)>,
}

impl SanitizedFieldVisitor {
    fn new() -> Self {
        Self {
            message: None,
            fields: Vec::new(),
        }
    }

    fn record_pair(&mut self, field: &Field, value: String) {
        let name = field.name();
        if name == "message" {
            self.message = Some(scrub_string_secrets(&value));
        } else if is_forbidden_pii_key(name) {
            self.fields
                .push((name.to_string(), "[REDACTED]".to_string()));
        } else {
            self.fields
                .push((name.to_string(), scrub_string_secrets(&value)));
        }
    }
}

impl Visit for SanitizedFieldVisitor {
    fn record_str(&mut self, field: &Field, value: &str) {
        self.record_pair(field, value.to_string());
    }

    fn record_debug(&mut self, field: &Field, value: &dyn fmt::Debug) {
        self.record_pair(field, format!("{value:?}"));
    }

    fn record_i64(&mut self, field: &Field, value: i64) {
        self.record_pair(field, value.to_string());
    }

    fn record_u64(&mut self, field: &Field, value: u64) {
        self.record_pair(field, value.to_string());
    }

    fn record_bool(&mut self, field: &Field, value: bool) {
        self.record_pair(field, value.to_string());
    }
}

/// Layer tracing ringan yang mengirim log terstruktur ter-scrub ke OTLP Logs (Loki / Grafana Cloud)
/// lengkap dengan korelasi `trace_id` & `span_id`.
struct SanitizedOtelLogLayer {
    logger: SdkLogger,
}

impl<S> Layer<S> for SanitizedOtelLogLayer
where
    S: Subscriber + for<'a> LookupSpan<'a>,
{
    fn on_event(&self, event: &Event<'_>, _ctx: Context<'_, S>) {
        let meta = event.metadata();
        // Hindari loop rekursif dari crate OTel/hyper/reqwest internal
        if meta.target().starts_with("opentelemetry")
            || meta.target().starts_with("hyper")
            || meta.target().starts_with("reqwest")
        {
            return;
        }

        let mut visitor = SanitizedFieldVisitor::new();
        event.record(&mut visitor);

        let (severity_num, severity_text) = match *meta.level() {
            Level::TRACE => (Severity::Trace, "TRACE"),
            Level::DEBUG => (Severity::Debug, "DEBUG"),
            Level::INFO => (Severity::Info, "INFO"),
            Level::WARN => (Severity::Warn, "WARN"),
            Level::ERROR => (Severity::Error, "ERROR"),
        };

        let mut record = self.logger.create_log_record();
        record.set_observed_timestamp(SystemTime::now());
        record.set_severity_number(severity_num);
        record.set_severity_text(severity_text);
        record.set_body(AnyValue::from(
            visitor.message.unwrap_or_else(|| meta.name().to_string()),
        ));
        record.add_attribute("target", meta.target().to_string());

        for (k, v) in visitor.fields {
            record.add_attribute(k, v);
        }

        let current_otel_ctx = tracing::Span::current().context();
        let span_ref = current_otel_ctx.span();
        let span_ctx = span_ref.span_context();
        if span_ctx.is_valid() {
            record.set_trace_context(
                span_ctx.trace_id(),
                span_ctx.span_id(),
                Some(span_ctx.trace_flags()),
            );
        }

        self.logger.emit(record);
    }
}

/// Inisialisasi Sentry (dengan PII scrubber) + Structured JSON Tracing +
/// OpenTelemetry OTLP lengkap (Traces + Metrics + Logs) ke Grafana Cloud / Collector lokal.
pub fn init_telemetry() -> TelemetryGuards {
    let service_name = env::var("OTEL_SERVICE_NAME").unwrap_or_else(|_| "linkkas-api".into());
    let environment = env::var("SENTRY_ENVIRONMENT")
        .or_else(|_| env::var("NODE_ENV"))
        .unwrap_or_else(|_| "development".into());

    let sentry_guard = env::var("SENTRY_DSN")
        .ok()
        .filter(|dsn| !dsn.trim().is_empty())
        .map(|dsn| {
            sentry::init((
                dsn,
                sentry::ClientOptions {
                    release: sentry::release_name!(),
                    environment: Some(environment.clone().into()),
                    send_default_pii: false,
                    traces_sample_rate: 0.0, // Traces dikirim via OTel -> Jaeger/Tempo
                    before_send: Some(Arc::new(|event| Some(sanitize_sentry_event(event)))),
                    ..Default::default()
                },
            ))
        });

    let env_filter = EnvFilter::try_from_default_env()
        .or_else(|_| EnvFilter::try_new(env::var("LOG_LEVEL").unwrap_or_else(|_| "info".into())))
        .unwrap_or_else(|_| EnvFilter::new("info"));

    let mut tracer_provider_opt = None;
    let mut meter_provider_opt = None;
    let mut logger_provider_opt = None;

    if let Ok(endpoint) = env::var("OTEL_EXPORTER_OTLP_ENDPOINT") {
        let base = endpoint.trim().trim_end_matches('/');
        if !base.is_empty() {
            let headers = env::var("OTEL_EXPORTER_OTLP_HEADERS")
                .map(|h| parse_otlp_headers(&h))
                .unwrap_or_default();

            // Resource bersih: HANYA service.name, service.version, deployment.environment
            // (tidak membawa process.owner, host.name, atau IP private).
            let resource = Resource::builder_empty()
                .with_service_name(service_name.clone())
                .with_attribute(KeyValue::new("service.version", env!("CARGO_PKG_VERSION")))
                .with_attribute(KeyValue::new("deployment.environment", environment))
                .build();

            // 1. OTLP Traces -> Jaeger v2 / Grafana Tempo
            let otel_trace_layer = opentelemetry_otlp::SpanExporter::builder()
                .with_http()
                .with_endpoint(format!("{base}/v1/traces"))
                .with_headers(headers.clone())
                .build()
                .ok()
                .map(|exp| {
                    let provider = SdkTracerProvider::builder()
                        .with_resource(resource.clone())
                        .with_batch_exporter(exp)
                        .build();
                    let tracer =
                        opentelemetry::trace::TracerProvider::tracer(&provider, "linkkas-api");
                    opentelemetry::global::set_tracer_provider(provider.clone());
                    tracer_provider_opt = Some(provider);
                    tracing_opentelemetry::layer().with_tracer(tracer)
                });

            // 2. OTLP Metrics -> Prometheus / Grafana Cloud Metrics
            if let Ok(metric_exp) = opentelemetry_otlp::MetricExporter::builder()
                .with_http()
                .with_endpoint(format!("{base}/v1/metrics"))
                .with_headers(headers.clone())
                .build()
            {
                let reader = PeriodicReader::builder(metric_exp)
                    .with_interval(Duration::from_secs(15))
                    .build();
                let meter_provider = SdkMeterProvider::builder()
                    .with_resource(resource.clone())
                    .with_reader(reader)
                    .build();
                opentelemetry::global::set_meter_provider(meter_provider.clone());
                meter_provider_opt = Some(meter_provider);
            }

            // 3. OTLP Logs -> Loki / Grafana Cloud Logs
            let otel_log_layer = opentelemetry_otlp::LogExporter::builder()
                .with_http()
                .with_endpoint(format!("{base}/v1/logs"))
                .with_headers(headers)
                .build()
                .ok()
                .map(|log_exp| {
                    let provider = SdkLoggerProvider::builder()
                        .with_resource(resource)
                        .with_batch_exporter(log_exp)
                        .build();
                    let logger = provider.logger("linkkas-api");
                    logger_provider_opt = Some(provider);
                    SanitizedOtelLogLayer { logger }
                });

            let _ = tracing_subscriber::registry()
                .with(env_filter)
                .with(tracing_subscriber::fmt::layer().json())
                .with(otel_trace_layer)
                .with(otel_log_layer)
                .try_init();

            return TelemetryGuards {
                _sentry: sentry_guard,
                tracer_provider: tracer_provider_opt,
                meter_provider: meter_provider_opt,
                logger_provider: logger_provider_opt,
            };
        }
    }

    let _ = tracing_subscriber::registry()
        .with(env_filter)
        .with(tracing_subscriber::fmt::layer().json())
        .try_init();

    TelemetryGuards {
        _sentry: sentry_guard,
        tracer_provider: tracer_provider_opt,
        meter_provider: meter_provider_opt,
        logger_provider: logger_provider_opt,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sentry_scrubber_redacts_secrets_wa_otp_and_cookies() {
        let mut event = sentry::protocol::Event::new();
        event.message = Some("Login gagal WA 081234567890 otp=654321 Bearer tok123".into());
        let mut req = sentry::protocol::Request::default();
        req.headers
            .insert("authorization".into(), "Bearer supersecret".into());
        req.headers
            .insert("user-agent".into(), "LinkKas-Agent".into());
        req.cookies = Some("linkkas_session=rawtoken".into());
        req.query_string = Some("token=abc123&outlet=G1".into());
        event.request = Some(req);
        event
            .extra
            .insert("pin".into(), serde_json::Value::String("123456".into()));
        event
            .extra
            .insert("outlet_id".into(), serde_json::Value::String("G1".into()));

        let clean = sanitize_sentry_event(event);
        let msg = clean.message.as_deref().unwrap_or("");
        assert!(!msg.contains("081234567890"));
        assert!(!msg.contains("654321"));
        assert!(!msg.contains("tok123"));

        let clean_req = clean.request.as_ref().unwrap();
        assert_eq!(
            clean_req.headers.get("authorization").map(String::as_str),
            Some("[REDACTED]")
        );
        assert_eq!(
            clean_req.headers.get("user-agent").map(String::as_str),
            Some("LinkKas-Agent")
        );
        assert_eq!(clean_req.cookies.as_deref(), Some("[REDACTED]"));
        assert!(
            !clean_req
                .query_string
                .as_deref()
                .unwrap_or("")
                .contains("abc123")
        );
        assert_eq!(
            clean.extra.get("pin").and_then(|v| v.as_str()),
            Some("[REDACTED]")
        );
        assert_eq!(
            clean.extra.get("outlet_id").and_then(|v| v.as_str()),
            Some("G1")
        );
    }
}
