use crate::queue::QueuedReading;
use crate::scales::ScaleUpload;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::time::Duration;

#[cfg(debug_assertions)]
const DEFAULT_API_URL: &str = "http://localhost:3000";
#[cfg(not(debug_assertions))]
const DEFAULT_API_URL: &str = "https://batchlogg.com";
const API_VERSION: u64 = 1;
const RAPT_PATH: &str = "/api/connect/rapt/stream";

/// Error codes are translated by the UI, so they must stay in sync with `ui/strings.js`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ApiError {
    InvalidCredentials,
    EmailNotConfirmed,
    RequiresPro,
    Restricted,
    TooManyComputers,
    SignedOut,
    Offline,
    Server,
    UnsupportedVersion,
    CredentialStore,
    BrewcamUnavailable,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub email: Option<String>,
    pub username: Option<String>,
    pub accent_color: Option<String>,
    pub avatar_url: Option<String>,
    /// May see the pages for testing new equipment. Batchlogg decides this from the account's role.
    #[serde(default)]
    pub equipment_tests: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Batch {
    pub id: String,
    pub name: String,
    pub vessel_number: Option<Value>,
    pub shared: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RejectedReading {
    pub id: Option<String>,
    pub reason: String,
}

#[derive(Debug, Deserialize)]
pub struct UploadResult {
    pub accepted: Vec<String>,
    pub rejected: Vec<RejectedReading>,
}

#[derive(Debug, Deserialize)]
pub struct ScaleUploadResult {
    pub accepted: Vec<String>,
}

pub struct SignIn {
    pub token: String,
    pub account: Account,
}

/// Only HTTPS, or plain HTTP to this computer for development, may receive account credentials.
pub fn validate_api_url(url: &str) -> Option<String> {
    let trimmed = url.trim().trim_end_matches('/');
    let rest = trimmed.strip_prefix("https://").or_else(|| {
        trimmed.strip_prefix("http://").filter(|host| {
            let host = host.split(['/', ':']).next().unwrap_or("");
            host == "localhost" || host == "127.0.0.1"
        })
    })?;
    let host = rest.split(['/', ':']).next().unwrap_or("");
    if host.is_empty() || rest.contains(['?', '#', '@']) {
        return None;
    }
    Some(trimmed.to_string())
}

pub fn api_base_url() -> String {
    std::env::var("BATCHLOGG_CONNECT_API_URL")
        .ok()
        .and_then(|url| validate_api_url(&url))
        .unwrap_or_else(|| DEFAULT_API_URL.to_string())
}

pub fn computer_name() -> String {
    std::env::var("COMPUTERNAME")
        .ok()
        .map(|name| name.trim().to_string())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| "Windows computer".to_string())
}

/// Maps a failed Batchlogg Connect API response to an error the UI can explain.
pub fn classify_status(status: u16, message: &str) -> ApiError {
    match status {
        401 => ApiError::SignedOut,
        403 if message.contains("Pro") => ApiError::RequiresPro,
        403 => ApiError::Restricted,
        409 => ApiError::TooManyComputers,
        _ => ApiError::Server,
    }
}

pub struct ApiClient {
    http: reqwest::Client,
    base_url: String,
}

impl ApiClient {
    pub fn new() -> Self {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(20))
            .user_agent(concat!("BatchloggConnect/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("the HTTP client configuration is valid");
        Self {
            http,
            base_url: api_base_url(),
        }
    }

    fn url(&self, path: &str) -> String {
        format!("{}{path}", self.base_url)
    }

    async fn read_json(response: reqwest::Response) -> Result<Value, ApiError> {
        let status = response.status();
        let body: Value = response.json().await.unwrap_or(Value::Null);
        if status.is_success() {
            return Ok(body);
        }
        let message = body
            .get("error")
            .and_then(Value::as_str)
            .unwrap_or_default();
        Err(classify_status(status.as_u16(), message))
    }

    async fn send(&self, request: reqwest::RequestBuilder) -> Result<Value, ApiError> {
        let response = request.send().await.map_err(|_| ApiError::Offline)?;
        Self::read_json(response).await
    }

    /// Signs in with Batchlogg's Supabase project directly so the password never reaches the
    /// Batchlogg API, then trades the short-lived access token for a revocable Connect token.
    pub async fn sign_in(&self, email: &str, password: &str) -> Result<SignIn, ApiError> {
        let config = self
            .send(self.http.get(self.url("/api/connect/config")))
            .await?;
        if config.get("apiVersion").and_then(Value::as_u64) != Some(API_VERSION) {
            return Err(ApiError::UnsupportedVersion);
        }
        let supabase_url = config
            .get("supabaseUrl")
            .and_then(Value::as_str)
            .and_then(validate_api_url)
            .ok_or(ApiError::Server)?;
        let anon_key = config
            .get("supabaseAnonKey")
            .and_then(Value::as_str)
            .ok_or(ApiError::Server)?;

        let response = self
            .http
            .post(format!("{supabase_url}/auth/v1/token?grant_type=password"))
            .header("apikey", anon_key)
            .json(&json!({ "email": email, "password": password }))
            .send()
            .await
            .map_err(|_| ApiError::Offline)?;
        let status = response.status();
        let body: Value = response.json().await.unwrap_or(Value::Null);
        if !status.is_success() {
            let code = body
                .get("error_code")
                .and_then(Value::as_str)
                .unwrap_or_default();
            return Err(match (status.as_u16(), code) {
                (_, "email_not_confirmed") => ApiError::EmailNotConfirmed,
                (400, _) => ApiError::InvalidCredentials,
                _ => ApiError::Server,
            });
        }
        let access_token = body
            .get("access_token")
            .and_then(Value::as_str)
            .ok_or(ApiError::Server)?;

        let session = self
            .send(
                self.http
                    .post(self.url("/api/connect/session"))
                    .bearer_auth(access_token)
                    .json(&json!({ "computerName": computer_name() })),
            )
            .await;

        // The Connect token is independent of the Supabase session, so end that session right away.
        let _ = self
            .http
            .post(format!("{supabase_url}/auth/v1/logout?scope=local"))
            .header("apikey", anon_key)
            .bearer_auth(access_token)
            .send()
            .await;

        let session = session?;
        let token = session
            .get("token")
            .and_then(Value::as_str)
            .ok_or(ApiError::Server)?
            .to_string();
        let account =
            serde_json::from_value(session.get("account").cloned().unwrap_or(Value::Null))
                .map_err(|_| ApiError::Server)?;
        Ok(SignIn { token, account })
    }

    pub async fn account(&self, token: &str) -> Result<Account, ApiError> {
        let session = self
            .send(
                self.http
                    .get(self.url("/api/connect/session"))
                    .bearer_auth(token),
            )
            .await?;
        serde_json::from_value(session.get("account").cloned().unwrap_or(Value::Null))
            .map_err(|_| ApiError::Server)
    }

    pub async fn sign_out(&self, token: &str) -> Result<(), ApiError> {
        self.send(
            self.http
                .delete(self.url("/api/connect/session"))
                .bearer_auth(token),
        )
        .await
        .map(|_| ())
    }

    pub async fn batches(&self, token: &str) -> Result<Vec<Batch>, ApiError> {
        let body = self
            .send(
                self.http
                    .get(self.url("/api/connect/batches"))
                    .bearer_auth(token),
            )
            .await?;
        serde_json::from_value(body.get("batches").cloned().unwrap_or(Value::Null))
            .map_err(|_| ApiError::Server)
    }

    pub async fn rapt_settings(&self, token: &str) -> Result<Value, ApiError> {
        self.send(self.http.get(self.url(RAPT_PATH)).bearer_auth(token))
            .await
    }

    pub async fn create_rapt_address(&self, token: &str, replace: bool) -> Result<Value, ApiError> {
        self.send(
            self.http
                .post(self.url(RAPT_PATH))
                .bearer_auth(token)
                .json(&json!({ "replace": replace })),
        )
        .await
    }

    pub async fn delete_rapt_address(&self, token: &str) -> Result<Value, ApiError> {
        self.send(self.http.delete(self.url(RAPT_PATH)).bearer_auth(token))
            .await
    }

    pub async fn device_links(&self, token: &str) -> Result<Value, ApiError> {
        self.send(
            self.http
                .get(self.url("/api/connect/devices"))
                .bearer_auth(token),
        )
        .await
    }

    pub async fn taproom(&self, token: &str) -> Result<Value, ApiError> {
        self.send(
            self.http
                .get(self.url("/api/connect/taproom"))
                .bearer_auth(token),
        )
        .await
    }

    pub async fn upload_scales(
        &self,
        token: &str,
        uploads: &[ScaleUpload],
    ) -> Result<ScaleUploadResult, ApiError> {
        let body = self
            .send(
                self.http
                    .post(self.url("/api/connect/taproom/scales"))
                    .bearer_auth(token)
                    .json(&json!({ "scales": uploads })),
            )
            .await?;
        serde_json::from_value(body).map_err(|_| ApiError::Server)
    }

    pub async fn start_brewcam(
        &self,
        token: &str,
        camera_name: &str,
        camera_key: &str,
    ) -> Result<Value, ApiError> {
        let body = self
            .send(
                self.http
                    .post(self.url("/api/connect/brewcam/sessions"))
                    .bearer_auth(token)
                    .json(&json!({
                        "cameraName": camera_name,
                        "cameraKey": camera_key,
                    })),
            )
            .await?;
        body.get("sessionId")
            .and_then(Value::as_str)
            .filter(|id| uuid::Uuid::parse_str(id).is_ok())
            .ok_or(ApiError::Server)?;
        Ok(body)
    }

    pub async fn brewcam_cameras(&self, token: &str) -> Result<Value, ApiError> {
        self.send(
            self.http
                .get(self.url("/api/connect/brewcam/cameras"))
                .bearer_auth(token),
        )
        .await
    }

    /// Lists the viewers, and keeps the camera shared. For longer when Batchlogg can signal Connect.
    pub async fn brewcam_offer(
        &self,
        token: &str,
        session_id: &str,
        signaled: bool,
    ) -> Result<Value, ApiError> {
        let keep = if signaled { "signal" } else { "1" };
        let session_id = uuid::Uuid::parse_str(session_id).map_err(|_| ApiError::Server)?;
        Self::send_brewcam_session_request(
            self.http
                .get(self.url(&format!(
                    "/api/connect/brewcam/sessions/{session_id}?keep={keep}"
                )))
                .bearer_auth(token),
        )
        .await
    }

    pub async fn answer_brewcam(
        &self,
        token: &str,
        session_id: &str,
        viewer_id: &str,
        answer: &Value,
    ) -> Result<(), ApiError> {
        let session_id = uuid::Uuid::parse_str(session_id).map_err(|_| ApiError::Server)?;
        self.send(
            self.http
                .post(self.url(&format!("/api/connect/brewcam/sessions/{session_id}")))
                .bearer_auth(token)
                .json(&json!({ "viewerId": viewer_id, "answer": answer })),
        )
        .await
        .map(|_| ())
    }

    /// Frees the place of a viewer whose connection is gone.
    pub async fn release_brewcam_viewer(
        &self,
        token: &str,
        session_id: &str,
        viewer_id: &str,
    ) -> Result<(), ApiError> {
        let session_id = uuid::Uuid::parse_str(session_id).map_err(|_| ApiError::Server)?;
        let viewer_id = uuid::Uuid::parse_str(viewer_id).map_err(|_| ApiError::Server)?;
        self.send(
            self.http
                .delete(self.url(&format!(
                    "/api/connect/brewcam/sessions/{session_id}?viewerId={viewer_id}"
                )))
                .bearer_auth(token),
        )
        .await
        .map(|_| ())
    }

    /// Sends a timelapse picture and returns how many seconds to wait before the next one.
    pub async fn send_brewcam_picture(
        &self,
        token: &str,
        session_id: &str,
        picture: &str,
    ) -> Result<u64, ApiError> {
        let session_id = uuid::Uuid::parse_str(session_id).map_err(|_| ApiError::Server)?;
        let body = Self::send_brewcam_session_request(
            self.http
                .post(self.url(&format!(
                    "/api/connect/brewcam/sessions/{session_id}/picture"
                )))
                .bearer_auth(token)
                .json(&json!({ "picture": picture })),
        )
        .await?;
        body.get("nextInSeconds")
            .and_then(Value::as_u64)
            .ok_or(ApiError::Server)
    }

    pub async fn brewcam_ice_servers(&self, token: &str) -> Result<Value, ApiError> {
        let body = self
            .send(
                self.http
                    .get(self.url("/api/connect/brewcam/ice-servers"))
                    .bearer_auth(token),
            )
            .await?;
        match body.get("iceServers") {
            Some(Value::Array(servers)) if !servers.is_empty() => Ok(body),
            _ => Err(ApiError::Server),
        }
    }

    async fn send_brewcam_session_request(
        request: reqwest::RequestBuilder,
    ) -> Result<Value, ApiError> {
        let response = request.send().await.map_err(|_| ApiError::Offline)?;
        if response.status() == reqwest::StatusCode::NOT_FOUND {
            return Err(ApiError::BrewcamUnavailable);
        }
        Self::read_json(response).await
    }

    pub async fn stop_brewcam(&self, token: &str, session_id: &str) -> Result<(), ApiError> {
        let session_id = uuid::Uuid::parse_str(session_id).map_err(|_| ApiError::Server)?;
        self.send(
            self.http
                .delete(self.url(&format!("/api/connect/brewcam/sessions/{session_id}")))
                .bearer_auth(token),
        )
        .await
        .map(|_| ())
    }

    pub async fn upload(
        &self,
        token: &str,
        readings: &[QueuedReading],
    ) -> Result<UploadResult, ApiError> {
        let body = self
            .send(
                self.http
                    .post(self.url("/api/connect/readings"))
                    .bearer_auth(token)
                    .json(&json!({ "readings": readings })),
            )
            .await?;
        serde_json::from_value(body).map_err(|_| ApiError::Server)
    }
}

/// Whether the server can be reached. Only opens a connection and sends no request, so it can be checked
/// often without giving Batchlogg any work.
pub fn is_reachable() -> bool {
    can_connect(&api_base_url())
}

fn can_connect(url: &str) -> bool {
    let addresses = reqwest::Url::parse(url)
        .ok()
        .and_then(|url| url.socket_addrs(|| None).ok())
        .unwrap_or_default();
    addresses.iter().any(|address| {
        std::net::TcpStream::connect_timeout(address, std::time::Duration::from_secs(3)).is_ok()
    })
}

#[cfg(test)]
mod tests {
    #[test]
    fn checks_the_connection_without_a_request() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        assert!(super::can_connect(&url));
        drop(listener);
        assert!(!super::can_connect(&url));
        assert!(!super::can_connect("not an address"));
    }

    use super::*;

    #[test]
    fn only_allows_https_or_local_http_api_urls() {
        assert_eq!(
            validate_api_url("https://batchlogg.com/"),
            Some("https://batchlogg.com".to_string())
        );
        assert_eq!(
            validate_api_url("http://localhost:3000"),
            Some("http://localhost:3000".to_string())
        );
        assert_eq!(
            validate_api_url("http://127.0.0.1:3000"),
            Some("http://127.0.0.1:3000".to_string())
        );
        assert_eq!(validate_api_url("http://batchlogg.com"), None);
        assert_eq!(validate_api_url("http://localhost.evil.test"), None);
        assert_eq!(validate_api_url("https://user@batchlogg.com"), None);
        assert_eq!(validate_api_url("ftp://batchlogg.com"), None);
    }

    #[test]
    fn classifies_api_failures() {
        assert_eq!(classify_status(401, ""), ApiError::SignedOut);
        assert_eq!(
            classify_status(403, "Batchlogg Connect requires Pro."),
            ApiError::RequiresPro
        );
        assert_eq!(
            classify_status(403, "Account restricted"),
            ApiError::Restricted
        );
        assert_eq!(classify_status(409, ""), ApiError::TooManyComputers);
        assert_eq!(classify_status(503, ""), ApiError::Server);
    }
}
