use crate::devices::{DeviceReport, Gravity};
use serde_json::{Map, Value};
use std::io::Read;
use std::net::{IpAddr, UdpSocket};
use std::sync::Arc;

pub const WIFI_PORT: u16 = 8085;
pub const READINGS_PATH: &str = "/readings";
pub const BREWFATHER_STREAM_PATH: &str = "/stream";
pub const BREWPILESS_PATH: &str = "/brewpiless";
const MAX_BODY_BYTES: u64 = 16 * 1024;

fn number(object: &Map<String, Value>, key: &str) -> Option<f64> {
    match object.get(key)? {
        Value::Number(value) => value.as_f64(),
        Value::String(text) => text.trim().parse().ok(),
        _ => None,
    }
    .filter(|value: &f64| value.is_finite())
}

fn text(object: &Map<String, Value>, key: &str) -> Option<String> {
    match object.get(key)? {
        Value::String(text) => Some(text.clone()),
        Value::Number(value) => Some(value.to_string()),
        _ => None,
    }
}

fn clean_id(raw: &str) -> Option<String> {
    let id: String = raw
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .take(40)
        .collect::<String>()
        .to_lowercase();
    (!id.is_empty()).then_some(id)
}

fn clean_name(raw: Option<String>, fallback: String) -> String {
    let name = raw
        .map(|name| name.split_whitespace().collect::<Vec<_>>().join(" "))
        .unwrap_or_default();
    if name.is_empty() {
        fallback
    } else {
        name.chars().take(80).collect()
    }
}

/// Parses the JSON that iSpindel and GravityMon send with their HTTP or "Fermentrack" service.
/// GravityMon adds `gravity-unit`, `corr-gravity` and `run-time` to the iSpindel format.
pub fn parse_payload(body: &[u8]) -> Result<DeviceReport, &'static str> {
    let value: Value = serde_json::from_slice(body).map_err(|_| "invalid_json")?;
    let object = value.as_object().ok_or("invalid_json")?;
    let device_id = text(object, "ID")
        .as_deref()
        .and_then(clean_id)
        .ok_or("missing_id")?;
    let gravitymon = ["gravity-unit", "corr-gravity", "run-time"]
        .iter()
        .any(|key| object.contains_key(*key));
    let (kind, model) = if gravitymon {
        ("gravitymon", "GravityMon")
    } else {
        ("ispindel", "iSpindel")
    };

    let raw_gravity = number(object, "gravity").ok_or("missing_gravity")?;
    let gravity = match text(object, "gravity-unit")
        .or_else(|| text(object, "gravity_unit"))
        .as_deref()
        .map(str::trim)
    {
        Some("G" | "g" | "SG" | "sg") => Gravity::Sg(raw_gravity),
        Some("P" | "p" | "plato") => Gravity::Plato(raw_gravity),
        _ => Gravity::Unknown(raw_gravity),
    };
    let temperature_c = number(object, "temperature").map(|value| {
        match text(object, "temp_units")
            .or_else(|| text(object, "temp-units"))
            .as_deref()
            .map(str::trim)
        {
            Some("F" | "f") => (value - 32.0) * 5.0 / 9.0,
            Some("K" | "k") => value - 273.15,
            _ => value,
        }
    });

    Ok(DeviceReport {
        external_id: format!("{kind}-{device_id}"),
        kind,
        transport: "wifi",
        name: clean_name(text(object, "name"), format!("{model} {device_id}")),
        gravity: Some(gravity),
        temperature_c,
        target_temperature_c: None,
        battery_v: number(object, "battery"),
        rssi: number(object, "RSSI")
            .or_else(|| number(object, "rssi"))
            .map(|value| value.round() as i32),
    })
}

/// Parses the gravity and temperature fields from Brewfather's Custom Stream format.
pub fn parse_brewfather_payload(body: &[u8]) -> Result<DeviceReport, &'static str> {
    let value: Value = serde_json::from_slice(body).map_err(|_| "invalid_json")?;
    let object = value.as_object().ok_or("invalid_json")?;
    let name = match object.get("name") {
        Some(Value::String(name)) => clean_name(Some(name.clone()), String::new()),
        _ => return Err("missing_name"),
    };
    if name.is_empty() {
        return Err("missing_name");
    }

    let raw_gravity = number(object, "gravity").ok_or("missing_gravity")?;
    let gravity = match text(object, "gravity_unit")
        .as_deref()
        .map(str::trim)
        .unwrap_or("G")
        .to_ascii_uppercase()
        .as_str()
    {
        "G" => Gravity::Sg(raw_gravity),
        "P" => Gravity::Plato(raw_gravity),
        _ => return Err("invalid_gravity_unit"),
    };
    let temperature = if object.contains_key("temp") {
        Some(number(object, "temp").ok_or("invalid_temperature")?)
    } else {
        None
    };
    let temperature_c = match temperature {
        Some(value) => {
            let unit = text(object, "temp_unit").unwrap_or_else(|| "C".to_string());
            Some(match unit.trim().to_ascii_uppercase().as_str() {
                "C" => value,
                "F" => (value - 32.0) * 5.0 / 9.0,
                "K" => value - 273.15,
                _ => return Err("invalid_temperature_unit"),
            })
        }
        None => None,
    };
    let external_id = format!("brewfather-{}", name.to_lowercase());

    Ok(DeviceReport {
        external_id,
        kind: "brewfather",
        transport: "wifi",
        name,
        gravity: Some(gravity),
        temperature_c,
        target_temperature_c: None,
        battery_v: number(object, "battery"),
        rssi: number(object, "rssi").map(|value| value.round() as i32),
    })
}

/// Parses what BrewPiLess sends with the format shown in Connect. Values it does not have are null. The
/// beer counts before the fridge, and gravity is only there when a hydrometer is connected.
pub fn parse_brewpiless_payload(body: &[u8]) -> Result<DeviceReport, &'static str> {
    let value: Value = serde_json::from_slice(body).map_err(|_| "invalid_json")?;
    let object = value.as_object().ok_or("invalid_json")?;
    let name = clean_name(
        text(object, "name").or_else(|| text(object, "id")),
        "BrewPiLess".into(),
    );
    let unit = text(object, "tempUnit").unwrap_or_else(|| "C".into());
    let fahrenheit = match unit.trim() {
        "C" | "c" => false,
        "F" | "f" => true,
        _ => return Err("invalid_temperature_unit"),
    };
    let first = |keys: [&str; 2]| {
        keys.into_iter().find_map(|key| {
            number(object, key)
                .map(|value| {
                    if fahrenheit {
                        (value - 32.0) * 5.0 / 9.0
                    } else {
                        value
                    }
                })
                .filter(|value| (-20.0..=110.0).contains(value))
        })
    };
    // Below 0.98 there is no hydrometer, or it is not ready.
    let gravity = number(object, "gravity")
        .filter(|value| (0.98..=45.0).contains(value))
        .map(Gravity::Unknown);
    let temperature_c = first(["beerTemp", "fridgeTemp"]);
    if temperature_c.is_none() && gravity.is_none() {
        return Err("missing_temperature");
    }
    Ok(DeviceReport {
        external_id: format!("brewpiless-{}", name.to_lowercase()),
        kind: "brewpiless",
        transport: "wifi",
        name,
        gravity,
        temperature_c,
        target_temperature_c: first(["beerSet", "fridgeSet"]),
        battery_v: None,
        rssi: None,
    })
}

/// The address on this computer's local network that devices should send readings to.
pub fn receiver_address() -> Option<String> {
    // Connecting a UDP socket only picks the outgoing interface; no packet is sent.
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("8.8.8.8:80").ok()?;
    match socket.local_addr().ok()?.ip() {
        IpAddr::V4(ip) if !ip.is_unspecified() && !ip.is_loopback() => {
            Some(format!("http://{ip}:{WIFI_PORT}{READINGS_PATH}"))
        }
        _ => None,
    }
}

pub type ReportHandler = Arc<dyn Fn(DeviceReport) -> Result<(), &'static str> + Send + Sync>;

fn respond(request: tiny_http::Request, status: u16, body: &str) {
    let header = tiny_http::Header::from_bytes("Content-Type", "application/json")
        .expect("static header is valid");
    let response = tiny_http::Response::from_string(body)
        .with_status_code(status)
        .with_header(header);
    let _ = request.respond(response);
}

fn handle(mut request: tiny_http::Request, on_report: &ReportHandler) {
    let path = request
        .url()
        .split('?')
        .next()
        .unwrap_or("")
        .trim_end_matches('/')
        .to_string();
    let brewfather = path == BREWFATHER_STREAM_PATH;
    let parse = match path.as_str() {
        "" | READINGS_PATH => parse_payload,
        BREWFATHER_STREAM_PATH => parse_brewfather_payload,
        BREWPILESS_PATH => parse_brewpiless_payload,
        _ => return respond(request, 404, r#"{"error":"not_found"}"#),
    };
    if *request.method() != tiny_http::Method::Post {
        return respond(request, 405, r#"{"error":"method_not_allowed"}"#);
    }
    let mut body = Vec::new();
    if request
        .as_reader()
        .take(MAX_BODY_BYTES + 1)
        .read_to_end(&mut body)
        .is_err()
    {
        return respond(request, 400, r#"{"error":"invalid_body"}"#);
    }
    if body.len() as u64 > MAX_BODY_BYTES {
        return respond(request, 413, r#"{"error":"too_large"}"#);
    }
    match parse(&body).and_then(|report| on_report(report)) {
        Ok(()) if brewfather => respond(request, 200, r#"{"result":"OK"}"#),
        Ok(()) => respond(request, 200, r#"{"ok":true}"#),
        Err(code) => respond(request, 400, &format!(r#"{{"error":"{code}"}}"#)),
    }
}

/// Listens for hydrometer readings on a background thread. Returns an error when the port cannot
/// be opened, for example because another program is already using it.
pub fn start(bind: &str, on_report: ReportHandler) -> Result<std::net::SocketAddr, String> {
    let server = tiny_http::Server::http(bind).map_err(|error| error.to_string())?;
    let address = server
        .server_addr()
        .to_ip()
        .ok_or("The receiver has no IP address")?;
    std::thread::Builder::new()
        .name("wifi-receiver".into())
        .spawn(move || {
            for request in server.incoming_requests() {
                handle(request, &on_report);
            }
        })
        .map_err(|error| error.to_string())?;
    Ok(address)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::net::TcpStream;
    use std::sync::Mutex;

    const ISPINDEL: &str = r#"{"name":"iSpindel002","ID":11795794,"token":"fermentrack","angle":46.20663,"temperature":17.625,"temp_units":"C","battery":4.160584,"gravity":11.02123,"interval":300,"RSSI":-85}"#;
    const GRAVITYMON: &str = r#"{"name":"gravmon","ID":"2E6753","token":"gravmon","interval":900,"temperature":68.9,"temp_units":"F","gravity":1.0050,"angle":45.34,"battery":3.67,"RSSI":-12,"corr-gravity":1.0050,"gravity-unit":"G","run-time":6}"#;
    const BREWFATHER: &str = r#"{"name":"Tilt Red","temp":68,"temp_unit":"F","gravity":11.02,"gravity_unit":"P","battery":4.1,"rssi":-62}"#;

    #[test]
    fn parses_documented_ispindel_and_gravitymon_payloads() {
        let ispindel = parse_payload(ISPINDEL.as_bytes()).unwrap();
        assert_eq!(ispindel.external_id, "ispindel-11795794");
        assert_eq!(ispindel.kind, "ispindel");
        assert_eq!(ispindel.name, "iSpindel002");
        assert_eq!(ispindel.gravity, Some(Gravity::Unknown(11.02123)));
        assert_eq!(ispindel.temperature_c, Some(17.625));
        assert_eq!(ispindel.rssi, Some(-85));

        let gravitymon = parse_payload(GRAVITYMON.as_bytes()).unwrap();
        assert_eq!(gravitymon.external_id, "gravitymon-2e6753");
        assert_eq!(gravitymon.kind, "gravitymon");
        assert_eq!(gravitymon.gravity, Some(Gravity::Sg(1.005)));
        assert!((gravitymon.temperature_c.unwrap() - 20.5).abs() < 0.01);
        assert_eq!(gravitymon.battery_v, Some(3.67));
    }

    #[test]
    fn rejects_payloads_without_an_id_or_gravity() {
        assert_eq!(parse_payload(b"not json"), Err("invalid_json"));
        assert_eq!(parse_payload(br#"{"gravity":1.05}"#), Err("missing_id"));
        assert_eq!(
            parse_payload(br#"{"ID":"!!!","gravity":1.05}"#),
            Err("missing_id")
        );
        assert_eq!(parse_payload(br#"{"ID":7}"#), Err("missing_gravity"));
        assert_eq!(
            parse_payload(br#"{"ID":7,"gravity":"1.050"}"#)
                .unwrap()
                .name,
            "iSpindel 7"
        );
    }

    #[test]
    fn parses_brewfather_custom_stream_with_default_and_explicit_units() {
        let report = parse_brewfather_payload(BREWFATHER.as_bytes()).unwrap();
        assert_eq!(report.external_id, "brewfather-tilt red");
        assert_eq!(report.kind, "brewfather");
        assert_eq!(report.name, "Tilt Red");
        assert_eq!(report.gravity, Some(Gravity::Plato(11.02)));
        assert_eq!(report.temperature_c, Some(20.0));
        assert_eq!(report.battery_v, Some(4.1));
        assert_eq!(report.rssi, Some(-62));

        let defaults =
            parse_brewfather_payload(br#"{"name":"Fermenter 1","temp":20.32,"gravity":1.042}"#)
                .unwrap();
        assert_eq!(defaults.gravity, Some(Gravity::Sg(1.042)));
        assert_eq!(defaults.temperature_c, Some(20.32));
    }

    #[test]
    fn parses_brewpiless_with_and_without_a_hydrometer() {
        let cold = parse_brewpiless_payload(
            br#"{"name":"Fermenter 1","tempUnit":"C","beerTemp":18.52,"beerSet":18.0,"fridgeTemp":12.1,"fridgeSet":11.5,"gravity":null}"#,
        )
        .unwrap();
        assert_eq!(cold.external_id, "brewpiless-fermenter 1");
        assert_eq!(cold.gravity, None);
        assert_eq!(cold.temperature_c, Some(18.52));
        assert_eq!(cold.target_temperature_c, Some(18.0));

        let fridge = parse_brewpiless_payload(
            br#"{"tempUnit":"F","beerTemp":null,"beerSet":null,"fridgeTemp":50,"fridgeSet":41,"gravity":1.046}"#,
        )
        .unwrap();
        assert_eq!(fridge.name, "BrewPiLess");
        assert_eq!(fridge.temperature_c, Some(10.0));
        assert_eq!(fridge.target_temperature_c, Some(5.0));
        assert_eq!(fridge.gravity, Some(Gravity::Unknown(1.046)));

        assert_eq!(
            parse_brewpiless_payload(br#"{"beerTemp":null,"gravity":0}"#),
            Err("missing_temperature")
        );
        assert_eq!(
            parse_brewpiless_payload(br#"{"beerTemp":18,"tempUnit":"X"}"#),
            Err("invalid_temperature_unit")
        );
    }

    #[test]
    fn rejects_brewfather_payloads_without_required_gravity_fields() {
        assert_eq!(
            parse_brewfather_payload(br#"{"temp":20}"#),
            Err("missing_name")
        );
        assert_eq!(
            parse_brewfather_payload(br#"{"name":"Tilt"}"#),
            Err("missing_gravity")
        );
        assert_eq!(
            parse_brewfather_payload(br#"{"name":"Tilt","gravity":1.04,"gravity_unit":"B"}"#),
            Err("invalid_gravity_unit")
        );
        assert_eq!(
            parse_brewfather_payload(
                br#"{"name":"Tilt","gravity":1.04,"temp":20,"temp_unit":"R"}"#
            ),
            Err("invalid_temperature_unit")
        );
    }

    fn post(address: std::net::SocketAddr, path: &str, body: &str) -> String {
        let mut stream = TcpStream::connect(address).unwrap();
        write!(
            stream,
            "POST {path} HTTP/1.1\r\nHost: test\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        )
        .unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        response
    }

    #[test]
    fn receives_readings_over_http() {
        let received = Arc::new(Mutex::new(Vec::new()));
        let sink = received.clone();
        let address = start(
            "127.0.0.1:0",
            Arc::new(move |report| {
                sink.lock().unwrap().push(report.external_id);
                Ok(())
            }),
        )
        .unwrap();

        assert!(post(address, "/readings", GRAVITYMON).starts_with("HTTP/1.1 200"));
        assert!(post(address, "/", ISPINDEL).starts_with("HTTP/1.1 200"));
        assert!(post(address, "/brewpiless", r#"{"beerTemp":18}"#).starts_with("HTTP/1.1 200"));
        assert!(post(address, "/readings", "{}").starts_with("HTTP/1.1 400"));
        assert!(post(address, "/other", ISPINDEL).starts_with("HTTP/1.1 404"));
        assert_eq!(
            *received.lock().unwrap(),
            vec![
                "gravitymon-2e6753",
                "ispindel-11795794",
                "brewpiless-brewpiless"
            ]
        );
    }

    #[test]
    fn receives_brewfather_custom_stream_requests() {
        let received = Arc::new(Mutex::new(Vec::new()));
        let sink = received.clone();
        let address = start(
            "127.0.0.1:0",
            Arc::new(move |report| {
                sink.lock().unwrap().push(report);
                Ok(())
            }),
        )
        .unwrap();

        let response = post(address, "/stream?id=test-logging-id", BREWFATHER);
        assert!(response.starts_with("HTTP/1.1 200"));
        assert!(response.contains(r#"{"result":"OK"}"#));
        let reports = received.lock().unwrap();
        assert_eq!(reports.len(), 1);
        assert_eq!(reports[0].external_id, "brewfather-tilt red");
        assert_eq!(reports[0].gravity, Some(Gravity::Plato(11.02)));
    }
}
