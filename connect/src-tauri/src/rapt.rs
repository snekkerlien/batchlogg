use crate::credentials::RaptCredentials;
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime};

const TOKEN_URL: &str = "https://id.rapt.io/connect/token";
const API_URL: &str = "https://api.rapt.io";

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RaptError {
    InvalidCredentials,
    Offline,
    Server,
    NotConnected,
    CredentialStore,
    SignedOut,
    ControllerNotFound,
    ControllerAssigned,
    BatchInactive,
    RateLimited,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TemperatureController {
    pub id: String,
    pub name: String,
    pub serial_number: Option<String>,
    pub connection_state: Option<String>,
    pub last_activity_time: Option<String>,
    pub temperature: Option<f64>,
    pub target_temperature: Option<f64>,
    pub temp_unit: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RaptAssignment {
    pub controller_id: String,
    pub batch_id: String,
    pub controller_name: String,
    pub serial_number: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TelemetryUploadResult {
    pub accepted: Vec<String>,
    pub ignored: Vec<String>,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    expires_in: u64,
}

#[derive(Clone)]
struct CachedToken {
    username: String,
    value: String,
    expires_at: Instant,
}

pub struct RaptApiClient {
    http: reqwest::Client,
    token: Mutex<Option<CachedToken>>,
    retry_after: Mutex<Option<Instant>>,
}

impl Default for RaptApiClient {
    fn default() -> Self {
        Self {
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(20))
                .user_agent(concat!("BatchloggConnect/", env!("CARGO_PKG_VERSION")))
                .build()
                .expect("the HTTP client configuration is valid"),
            token: Mutex::new(None),
            retry_after: Mutex::new(None),
        }
    }
}

impl RaptApiClient {
    fn check_rate_limit(&self) -> Result<(), RaptError> {
        if self
            .retry_after
            .lock()
            .unwrap()
            .is_some_and(|until| until > Instant::now())
        {
            return Err(RaptError::RateLimited);
        }
        Ok(())
    }

    fn record_rate_limit(&self, response: &reqwest::Response) {
        let value = response
            .headers()
            .get(reqwest::header::RETRY_AFTER)
            .and_then(|header| header.to_str().ok());
        let delay = retry_after_delay(value, SystemTime::now());
        let now = Instant::now();
        *self.retry_after.lock().unwrap() = now
            .checked_add(delay)
            .or_else(|| now.checked_add(Duration::from_secs(86_400)));
    }

    fn token_request(&self, credentials: &RaptCredentials) -> reqwest::RequestBuilder {
        self.http.post(TOKEN_URL).form(&[
            ("client_id", "rapt-user"),
            ("grant_type", "password"),
            ("username", credentials.username.as_str()),
            ("password", credentials.api_secret.as_str()),
        ])
    }

    fn cached_token(&self, username: &str) -> Option<String> {
        self.token
            .lock()
            .unwrap()
            .as_ref()
            .filter(|token| {
                token.username == username
                    && token.expires_at > Instant::now() + Duration::from_secs(30)
            })
            .map(|token| token.value.clone())
    }

    async fn access_token(&self, credentials: &RaptCredentials) -> Result<String, RaptError> {
        self.check_rate_limit()?;
        if let Some(token) = self.cached_token(&credentials.username) {
            return Ok(token);
        }

        let response = self
            .token_request(credentials)
            .send()
            .await
            .map_err(|_| RaptError::Offline)?;
        if !response.status().is_success() {
            if response.status().as_u16() == 429 {
                self.record_rate_limit(&response);
                return Err(RaptError::RateLimited);
            }
            return Err(match response.status().as_u16() {
                400 | 401 => RaptError::InvalidCredentials,
                _ => RaptError::Server,
            });
        }

        let token: TokenResponse = response.json().await.map_err(|_| RaptError::Server)?;
        if token.access_token.is_empty() || token.expires_in == 0 {
            return Err(RaptError::Server);
        }
        let Some(expires_at) = Instant::now().checked_add(Duration::from_secs(token.expires_in))
        else {
            return Err(RaptError::Server);
        };
        let cached = CachedToken {
            username: credentials.username.clone(),
            value: token.access_token.clone(),
            expires_at,
        };
        *self.token.lock().unwrap() = Some(cached);
        Ok(token.access_token)
    }

    pub fn clear_token(&self) {
        *self.token.lock().unwrap() = None;
    }

    pub async fn temperature_controllers(
        &self,
        credentials: &RaptCredentials,
    ) -> Result<Vec<TemperatureController>, RaptError> {
        let token = self.access_token(credentials).await?;
        let response = self
            .http
            .get(format!(
                "{API_URL}/api/TemperatureControllers/GetTemperatureControllers"
            ))
            .bearer_auth(token)
            .send()
            .await
            .map_err(|_| RaptError::Offline)?;
        if !response.status().is_success() {
            if response.status().as_u16() == 429 {
                self.record_rate_limit(&response);
                return Err(RaptError::RateLimited);
            }
            if response.status().as_u16() == 401 {
                self.clear_token();
                return Err(RaptError::InvalidCredentials);
            }
            return Err(RaptError::Server);
        }
        response.json().await.map_err(|_| RaptError::Server)
    }
}

fn retry_after_delay(value: Option<&str>, now: SystemTime) -> Duration {
    value
        .and_then(|value| {
            value
                .trim()
                .parse::<u64>()
                .ok()
                .map(Duration::from_secs)
                .or_else(|| {
                    httpdate::parse_http_date(value)
                        .ok()
                        .and_then(|date| date.duration_since(now).ok())
                })
        })
        .unwrap_or(Duration::from_secs(300))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rate_limit_delay_honors_seconds_and_http_dates() {
        let now = SystemTime::UNIX_EPOCH + Duration::from_secs(1_000_000);
        assert_eq!(
            retry_after_delay(Some("600"), now),
            Duration::from_secs(600)
        );
        let date = httpdate::fmt_http_date(now + Duration::from_secs(900));
        assert_eq!(
            retry_after_delay(Some(&date), now),
            Duration::from_secs(900)
        );
        assert_eq!(retry_after_delay(None, now), Duration::from_secs(300));
    }

    #[test]
    fn token_request_includes_rapts_public_client_id() {
        let credentials = RaptCredentials {
            username: "test@example.invalid".into(),
            api_secret: "test-secret".into(),
        };
        let request = RaptApiClient::default()
            .token_request(&credentials)
            .build()
            .unwrap();
        let body = std::str::from_utf8(request.body().unwrap().as_bytes().unwrap()).unwrap();

        assert!(body.split('&').any(|part| part == "client_id=rapt-user"));
        assert!(body.split('&').any(|part| part == "grant_type=password"));
    }

    #[test]
    fn parses_temperature_controller_readings_without_gravity_fields() {
        let controllers: Vec<TemperatureController> = serde_json::from_value(serde_json::json!([{
            "id": "123e4567-e89b-12d3-a456-426614174000",
            "name": "KL22927",
            "serialNumber": "KL22927",
            "connectionState": "Connected",
            "lastActivityTime": "2026-12-17T22:00:00Z",
            "temperature": 18.5,
            "targetTemperature": 19.0,
            "tempUnit": "C"
        }]))
        .unwrap();

        assert_eq!(controllers[0].name, "KL22927");
        assert_eq!(controllers[0].temperature, Some(18.5));
        assert_eq!(controllers[0].target_temperature, Some(19.0));
        assert_eq!(controllers[0].temp_unit.as_deref(), Some("C"));
        assert_eq!(
            controllers[0].last_activity_time.as_deref(),
            Some("2026-12-17T22:00:00Z")
        );
    }
}
