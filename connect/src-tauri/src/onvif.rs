use crate::camera_stream::{Login, authorization, local_ip};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use quick_xml::events::Event;
use quick_xml::reader::Reader;
use reqwest::{StatusCode, Url};
use serde::Serialize;
use sha1::{Digest, Sha1};
use std::io;
use std::net::{IpAddr, SocketAddr, UdpSocket};
use std::time::{Duration, Instant};
use time::{Date, Month, OffsetDateTime, Time};

const DISCOVERY_ADDRESS: &str = "239.255.255.250:3702";
const MAX_RESULTS: usize = 100;
const MAX_PACKET_SIZE: usize = 16 * 1024;
const DISCOVERY_TIMEOUT: Duration = Duration::from_secs(3);
// Wi-Fi can lose the question, so it is sent again.
const PROBE_AGAIN: Duration = Duration::from_millis(800);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(8);
const MAX_RESPONSE_SIZE: usize = 256 * 1024;
const MAX_XML_DEPTH: usize = 64;
// Up to 2560 x 1440. Larger video is heavy for the PC, so a smaller stream is used if there is one.
const MAX_PIXELS: u64 = 2560 * 1440;

const DEVICE_WSDL: &str = "http://www.onvif.org/ver10/device/wsdl";
const MEDIA_WSDL: &str = "http://www.onvif.org/ver10/media/wsdl";

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FoundCamera {
    /// Stays the same when the camera gets another address.
    pub id: String,
    pub name: String,
    pub ip: String,
    pub service: String,
}

/// An XML element with names without their namespace, which cameras do not agree on.
#[derive(Default)]
struct Node {
    name: String,
    token: String,
    text: String,
    children: Vec<Node>,
}

impl Node {
    fn all<'a>(&'a self, name: &str, found: &mut Vec<&'a Node>) {
        if self.name == name {
            found.push(self);
        }
        for child in &self.children {
            child.all(name, found);
        }
    }

    fn find(&self, name: &str) -> Option<&Node> {
        if self.name == name {
            return Some(self);
        }
        self.children.iter().find_map(|child| child.find(name))
    }

    fn text(&self, name: &str) -> Option<&str> {
        self.find(name)
            .map(|node| node.text.trim())
            .filter(|text| !text.is_empty())
    }

    fn number(&self, name: &str) -> Option<u64> {
        self.text(name)?.parse().ok()
    }
}

fn parse_xml(bytes: &[u8]) -> Option<Node> {
    let mut reader = Reader::from_reader(bytes);
    reader.config_mut().expand_empty_elements = true;
    let mut open = vec![Node::default()];
    loop {
        match reader.read_event().ok()? {
            Event::Start(element) => {
                if open.len() > MAX_XML_DEPTH {
                    return None;
                }
                let token = element
                    .attributes()
                    .flatten()
                    .find(|attribute| attribute.key.local_name().as_ref() == "token")
                    .map(|attribute| unescape(attribute.value.as_ref()))
                    .unwrap_or_default();
                open.push(Node {
                    name: element.local_name().as_ref().to_owned(),
                    token,
                    ..Node::default()
                });
            }
            Event::End(_) => {
                let node = open.pop()?;
                open.last_mut()?.children.push(node);
            }
            Event::Text(text) => open.last_mut()?.text.push_str(text.as_ref()),
            Event::CData(text) => open.last_mut()?.text.push_str(text.as_ref()),
            Event::GeneralRef(name) => {
                let name: &str = name.as_ref();
                open.last_mut()?
                    .text
                    .push_str(&unescape(&format!("&{name};")));
            }
            Event::DocType(_) => return None,
            Event::Eof => break,
            _ => {}
        }
    }
    (open.len() == 1).then(|| open.pop())?
}

fn unescape(text: &str) -> String {
    quick_xml::escape::unescape(text).map_or_else(|_| text.to_owned(), |text| text.into_owned())
}

fn probe(message_id: &str) -> String {
    format!(
        r#"<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:a="http://schemas.xmlsoap.org/ws/2004/08/addressing" xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery" xmlns:dn="http://www.onvif.org/ver10/network/wsdl"><s:Header><a:MessageID>{message_id}</a:MessageID><a:To>urn:schemas-xmlsoap-org:ws:2005:04:discovery</a:To><a:Action>http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</a:Action></s:Header><s:Body><d:Probe><d:Types>dn:NetworkVideoTransmitter</d:Types></d:Probe></s:Body></s:Envelope>"#
    )
}

/// The name a camera gives itself, from addresses such as onvif://www.onvif.org/name/Tapo_C100.
fn camera_name(scopes: &str) -> String {
    let scope = |kind: &str| {
        scopes.split_whitespace().find_map(|scope| {
            let value = scope
                .strip_prefix("onvif://www.onvif.org/")?
                .strip_prefix(kind)?;
            // Only used to decode %20 and similar.
            let pair = format!("name={}", value.replace('+', "%2B"));
            let url = Url::parse(&format!("http://localhost/?{pair}")).ok()?;
            let (_, name) = url.query_pairs().next()?;
            let name = name.replace('_', " ");
            let name: String = name
                .trim()
                .chars()
                .filter(|c| !c.is_control())
                .take(60)
                .collect();
            (!name.is_empty()).then_some(name)
        })
    };
    match (scope("name/"), scope("hardware/")) {
        (Some(name), Some(model)) if !name.to_lowercase().contains(&model.to_lowercase()) => {
            format!("{name} {model}")
        }
        (name, model) => name.or(model).unwrap_or_default(),
    }
}

fn parse_response(packet: &[u8], expected_id: &str, sender: IpAddr) -> Vec<FoundCamera> {
    let Some(xml) = parse_xml(packet).filter(|xml| xml.text("RelatesTo") == Some(expected_id))
    else {
        return Vec::new();
    };
    let mut matches = Vec::new();
    xml.all("ProbeMatch", &mut matches);
    matches
        .into_iter()
        .filter_map(|found| {
            let mut services: Vec<Url> = found
                .text("XAddrs")?
                .split_whitespace()
                .filter_map(|address| Url::parse(address).ok())
                .filter(|url| {
                    matches!(url.scheme(), "http" | "https")
                        && url.username().is_empty()
                        && url.password().is_none()
                        && url.host_str().and_then(|host| host.parse::<IpAddr>().ok())
                            == Some(sender)
                })
                .collect();
            // Cameras rarely have a certificate that can be checked.
            services.sort_by_key(|url| url.scheme() == "https");
            let service: String = services.into_iter().next()?.into();
            let id = found
                .find("EndpointReference")
                .and_then(|node| node.text("Address"));
            Some(FoundCamera {
                id: id.unwrap_or(&service).chars().take(200).collect(),
                name: camera_name(found.text("Scopes").unwrap_or_default()),
                ip: sender.to_string(),
                service,
            })
        })
        .collect()
}

/// Finds ONVIF cameras on the local network without logging in to them. Stops early when `id` is found.
pub fn discover(id: Option<&str>) -> io::Result<Vec<FoundCamera>> {
    let socket = UdpSocket::bind("0.0.0.0:0")?;
    socket.set_multicast_ttl_v4(1)?;
    let message_id = format!("urn:uuid:{}", uuid::Uuid::new_v4());
    discover_with_socket(
        &socket,
        DISCOVERY_ADDRESS.parse().expect("valid multicast address"),
        &message_id,
        DISCOVERY_TIMEOUT,
        id,
    )
}

fn discover_with_socket(
    socket: &UdpSocket,
    target: SocketAddr,
    message_id: &str,
    timeout: Duration,
    id: Option<&str>,
) -> io::Result<Vec<FoundCamera>> {
    let start = Instant::now();
    socket.send_to(probe(message_id).as_bytes(), target)?;
    let mut repeated = false;
    let mut packet = [0; MAX_PACKET_SIZE];
    let mut results: Vec<FoundCamera> = Vec::new();
    loop {
        let elapsed = start.elapsed();
        if !repeated && elapsed >= PROBE_AGAIN {
            repeated = true;
            let _ = socket.send_to(probe(message_id).as_bytes(), target);
        }
        let until = if repeated {
            timeout
        } else {
            timeout.min(PROBE_AGAIN)
        };
        let remaining = until.saturating_sub(elapsed);
        if remaining.is_zero() {
            if elapsed >= timeout {
                break;
            }
            continue;
        }
        socket.set_read_timeout(Some(remaining))?;
        let (size, sender): (usize, SocketAddr) = match socket.recv_from(&mut packet) {
            Ok(value) => value,
            // Windows reports it here when an earlier message could not be delivered.
            Err(error)
                if matches!(
                    error.kind(),
                    io::ErrorKind::TimedOut
                        | io::ErrorKind::WouldBlock
                        | io::ErrorKind::ConnectionReset
                ) =>
            {
                continue;
            }
            Err(error) => return Err(error),
        };
        for camera in parse_response(&packet[..size], message_id, sender.ip()) {
            if results.iter().any(|known| known.id == camera.id) {
                continue;
            }
            let wanted = id == Some(camera.id.as_str());
            results.push(camera);
            if wanted || results.len() == MAX_RESULTS {
                return Ok(results);
            }
        }
    }
    results.sort_by_key(|camera| camera.ip.parse::<std::net::Ipv4Addr>().ok());
    Ok(results)
}

struct Client<'a> {
    http: reqwest::Client,
    login: &'a Login,
    // Seconds the camera's clock is ahead. Logins are only accepted close to the camera's own time.
    clock: i64,
}

fn security_header(login: &Login, clock: i64) -> String {
    if login.username.is_empty() {
        return String::new();
    }
    let now = OffsetDateTime::now_utc() + time::Duration::seconds(clock);
    let created = format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z",
        now.year(),
        now.month() as u8,
        now.day(),
        now.hour(),
        now.minute(),
        now.second()
    );
    let nonce = uuid::Uuid::new_v4();
    let mut hash = Sha1::new();
    hash.update(nonce.as_bytes());
    hash.update(created.as_bytes());
    hash.update(login.password.as_bytes());
    let digest = STANDARD.encode(hash.finalize());
    let nonce = STANDARD.encode(nonce.as_bytes());
    let username = quick_xml::escape::escape(login.username.as_str());
    format!(
        r#"<s:Header><w:Security s:mustUnderstand="1" xmlns:w="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd" xmlns:u="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd"><w:UsernameToken><w:Username>{username}</w:Username><w:Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordDigest">{digest}</w:Password><w:Nonce EncodingType="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary">{nonce}</w:Nonce><u:Created>{created}</u:Created></w:UsernameToken></w:Security></s:Header>"#
    )
}

impl Client<'_> {
    async fn call(
        &self,
        service: &Url,
        action: &str,
        body: &str,
        secured: bool,
    ) -> Result<Node, &'static str> {
        let header = if secured {
            security_header(self.login, self.clock)
        } else {
            String::new()
        };
        let envelope = format!(
            r#"<?xml version="1.0" encoding="UTF-8"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope">{header}<s:Body>{body}</s:Body></s:Envelope>"#
        );
        let mut authorized: Option<String> = None;
        loop {
            let mut request = self
                .http
                .post(service.clone())
                .header(
                    reqwest::header::CONTENT_TYPE,
                    format!(r#"application/soap+xml; charset=utf-8; action="{action}""#),
                )
                .body(envelope.clone());
            if let Some(value) = &authorized {
                request = request.header(reqwest::header::AUTHORIZATION, value);
            }
            let mut response = request.send().await.map_err(|_| "cameraNoAnswer")?;
            let status = response.status();
            if status == StatusCode::UNAUTHORIZED && authorized.is_none() && secured {
                let challenges: Vec<String> = response
                    .headers()
                    .get_all(reqwest::header::WWW_AUTHENTICATE)
                    .iter()
                    .filter_map(|value| value.to_str().ok().map(str::to_owned))
                    .collect();
                if !self.login.username.is_empty() {
                    authorized = authorization(&challenges, "POST", service.path(), self.login);
                }
                if authorized.is_some() {
                    continue;
                }
            }
            if matches!(status, StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN) {
                return Err("cameraLoginFailed");
            }
            let mut answer = Vec::new();
            while let Some(chunk) = response.chunk().await.map_err(|_| "cameraNoAnswer")? {
                if answer.len() + chunk.len() > MAX_RESPONSE_SIZE {
                    return Err("cameraNoStream");
                }
                answer.extend_from_slice(&chunk);
            }
            let xml = parse_xml(&answer).ok_or("cameraNoStream")?;
            if let Some(fault) = xml.find("Fault") {
                let mut values = Vec::new();
                fault.all("Value", &mut values);
                let denied = values.iter().any(|value| {
                    let code = value.text.trim().rsplit(':').next().unwrap_or_default();
                    matches!(
                        code,
                        "NotAuthorized"
                            | "FailedAuthentication"
                            | "InvalidSecurity"
                            | "InvalidSecurityToken"
                    )
                });
                return Err(if denied {
                    "cameraLoginFailed"
                } else {
                    "cameraNoStream"
                });
            }
            return if status.is_success() {
                Ok(xml)
            } else {
                Err("cameraNoStream")
            };
        }
    }
}

fn camera_clock(xml: &Node) -> Option<i64> {
    let utc = xml.find("UTCDateTime")?;
    let (date, clock) = (utc.find("Date")?, utc.find("Time")?);
    let part =
        |node: &Node, name: &str| node.number(name).and_then(|value| u8::try_from(value).ok());
    let date = Date::from_calendar_date(
        i32::try_from(date.number("Year")?).ok()?,
        Month::try_from(part(date, "Month")?).ok()?,
        part(date, "Day")?,
    )
    .ok()?;
    let time = Time::from_hms(
        part(clock, "Hour")?,
        part(clock, "Minute")?,
        part(clock, "Second")?,
    )
    .ok()?;
    let camera = date.with_time(time).assume_utc();
    Some((camera - OffsetDateTime::now_utc()).whole_seconds())
}

/// The profile to show: H.264 if there is one, and the sharpest that is not too heavy.
fn best_profile(xml: &Node) -> Option<String> {
    let mut profiles = Vec::new();
    xml.all("Profiles", &mut profiles);
    profiles
        .into_iter()
        .filter(|profile| !profile.token.is_empty())
        .max_by_key(|profile| {
            let video = profile.find("VideoEncoderConfiguration");
            let h264 = video.and_then(|video| video.text("Encoding")) == Some("H264");
            let pixels = video
                .and_then(|video| {
                    Some(
                        video
                            .number("Width")?
                            .saturating_mul(video.number("Height")?),
                    )
                })
                .unwrap_or(0);
            let fits = pixels <= MAX_PIXELS;
            let size = i128::from(pixels);
            (h264, fits, if fits { size } else { -size })
        })
        .map(|profile| profile.token.clone())
}

/// Cameras can answer with an address from another network, so only the port and path are used.
fn on_host(address: &str, service: &Url) -> Option<Url> {
    let mut url = Url::parse(address).ok()?;
    url.set_host(service.host_str()).ok()?;
    url.set_username("").ok()?;
    url.set_password(None).ok()?;
    url.set_fragment(None);
    Some(url)
}

/// Logs in to a camera and asks for the address of its video.
pub async fn stream_address(service: &str, login: &Login) -> Result<Url, &'static str> {
    let service = Url::parse(service).map_err(|_| "cameraInvalidAddress")?;
    if !matches!(service.scheme(), "http" | "https") || local_ip(&service).is_none() {
        return Err("cameraInvalidAddress");
    }
    let mut client = Client {
        http: reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(4))
            .timeout(REQUEST_TIMEOUT)
            .build()
            .map_err(|_| "cameraBridgeFailed")?,
        login,
        clock: 0,
    };
    let clock = client
        .call(
            &service,
            &format!("{DEVICE_WSDL}/GetSystemDateAndTime"),
            &format!(r#"<GetSystemDateAndTime xmlns="{DEVICE_WSDL}"/>"#),
            false,
        )
        .await;
    match clock {
        Ok(xml) => client.clock = camera_clock(&xml).unwrap_or(0),
        Err("cameraNoAnswer") => return Err("cameraNoAnswer"),
        Err(_) => {}
    }
    let capabilities = client
        .call(
            &service,
            &format!("{DEVICE_WSDL}/GetCapabilities"),
            &format!(r#"<GetCapabilities xmlns="{DEVICE_WSDL}"><Category>Media</Category></GetCapabilities>"#),
            true,
        )
        .await;
    let media = match capabilities {
        Err(error @ ("cameraLoginFailed" | "cameraNoAnswer")) => return Err(error),
        // Many cameras have everything at one address.
        result => result
            .ok()
            .and_then(|xml| on_host(xml.find("Media")?.text("XAddr")?, &service))
            .filter(|url| matches!(url.scheme(), "http" | "https"))
            .unwrap_or_else(|| service.clone()),
    };
    let profiles = client
        .call(
            &media,
            &format!("{MEDIA_WSDL}/GetProfiles"),
            &format!(r#"<GetProfiles xmlns="{MEDIA_WSDL}"/>"#),
            true,
        )
        .await?;
    let profile = best_profile(&profiles).ok_or("cameraNoStream")?;
    let profile = quick_xml::escape::escape(profile.as_str());
    let stream = client
        .call(
            &media,
            &format!("{MEDIA_WSDL}/GetStreamUri"),
            &format!(
                r#"<GetStreamUri xmlns="{MEDIA_WSDL}"><StreamSetup><Stream xmlns="http://www.onvif.org/ver10/schema">RTP-Unicast</Stream><Transport xmlns="http://www.onvif.org/ver10/schema"><Protocol>RTSP</Protocol></Transport></StreamSetup><ProfileToken>{profile}</ProfileToken></GetStreamUri>"#
            ),
            true,
        )
        .await?;
    stream
        .text("Uri")
        .and_then(|address| on_host(address, &service))
        .filter(|url| matches!(url.scheme(), "rtsp" | "rtsps"))
        .ok_or("cameraNoStream")
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "urn:uuid:3fa1fe68-b915-4053-a3e1-c006c3afec0e";

    fn response(relates_to: &str, addresses: &str) -> String {
        format!(
            r#"<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:a="http://schemas.xmlsoap.org/ws/2004/08/addressing" xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery"><s:Header><a:RelatesTo>{relates_to}</a:RelatesTo></s:Header><s:Body><d:ProbeMatches><d:ProbeMatch><a:EndpointReference><a:Address>{ID}</a:Address></a:EndpointReference><d:Scopes>onvif://www.onvif.org/type/video_encoder onvif://www.onvif.org/name/Brew%20cam onvif://www.onvif.org/hardware/C100</d:Scopes><d:XAddrs>{addresses}</d:XAddrs></d:ProbeMatch></d:ProbeMatches></s:Body></s:Envelope>"#
        )
    }

    #[test]
    fn only_accepts_correlated_endpoints_on_the_responding_host() {
        let sender = "192.168.1.10".parse().unwrap();
        let xml = response(
            "urn:uuid:123",
            "http://192.168.1.11/other http://user:secret@192.168.1.10/private https://192.168.1.10/onvif http://192.168.1.10/onvif/device_service",
        );
        assert_eq!(
            parse_response(xml.as_bytes(), "urn:uuid:123", sender),
            vec![FoundCamera {
                id: ID.into(),
                name: "Brew cam C100".into(),
                ip: "192.168.1.10".into(),
                service: "http://192.168.1.10/onvif/device_service".into(),
            }]
        );
        assert!(parse_response(xml.as_bytes(), "urn:uuid:other", sender).is_empty());
    }

    #[test]
    fn ignores_malformed_or_unrelated_xml() {
        let sender = "192.168.1.10".parse().unwrap();
        for packet in [
            "<broken",
            "<XAddrs>http://192.168.1.10/</XAddrs>",
            "<!DOCTYPE x><x/>",
        ] {
            assert!(parse_response(packet.as_bytes(), "urn:uuid:123", sender).is_empty());
        }
        assert!(parse_xml("<a>".repeat(100).as_bytes()).is_none());
    }

    #[test]
    fn sends_probe_again_and_stops_when_the_camera_is_found() {
        let camera = UdpSocket::bind("127.0.0.1:0").unwrap();
        camera
            .set_read_timeout(Some(Duration::from_secs(5)))
            .unwrap();
        let target = camera.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let mut packet = [0; 4096];
            // The first question is lost.
            camera.recv_from(&mut packet).unwrap();
            let (size, sender) = camera.recv_from(&mut packet).unwrap();
            let request = std::str::from_utf8(&packet[..size]).unwrap();
            assert!(request.contains("urn:uuid:test"));
            let message = response("urn:uuid:test", "http://127.0.0.1/onvif/device_service");
            camera.send_to(message.as_bytes(), sender).unwrap();
            camera.send_to(message.as_bytes(), sender).unwrap();
        });
        let client = UdpSocket::bind("127.0.0.1:0").unwrap();
        let start = Instant::now();
        let cameras = discover_with_socket(
            &client,
            target,
            "urn:uuid:test",
            Duration::from_secs(20),
            Some(ID),
        )
        .unwrap();
        server.join().unwrap();
        assert_eq!(cameras.len(), 1);
        assert_eq!(cameras[0].service, "http://127.0.0.1/onvif/device_service");
        assert!(start.elapsed() < Duration::from_secs(10));
    }

    #[test]
    fn prefers_h264_that_is_not_too_large() {
        let profile = |token: &str, encoding: &str, width: u32, height: u32| {
            format!(
                r#"<t:Profiles token="{token}"><tt:VideoEncoderConfiguration token="x"><tt:Encoding>{encoding}</tt:Encoding><tt:Resolution><tt:Width>{width}</tt:Width><tt:Height>{height}</tt:Height></tt:Resolution></tt:VideoEncoderConfiguration></t:Profiles>"#
            )
        };
        let best = |profiles: &[String]| {
            best_profile(&parse_xml(format!("<x>{}</x>", profiles.concat()).as_bytes()).unwrap())
        };
        let small = profile("small", "H264", 640, 360);
        let hd = profile("hd", "H264", 1920, 1080);
        let huge = profile("huge", "H264", 3840, 2160);
        let h265 = profile("h265", "H265", 2560, 1440);
        assert_eq!(
            best(&[small.clone(), huge.clone(), hd, h265.clone()]).as_deref(),
            Some("hd")
        );
        assert_eq!(best(&[huge, small.clone()]).as_deref(), Some("small"));
        assert_eq!(best(&[h265.clone(), small]).as_deref(), Some("small"));
        assert_eq!(best(&[h265]).as_deref(), Some("h265"));
        assert_eq!(
            best(&["<Profiles token=\"bare\"/>".into()]).as_deref(),
            Some("bare")
        );
    }

    #[test]
    fn stream_addresses_stay_on_the_camera() {
        let service = Url::parse("http://192.168.1.10:2020/onvif").unwrap();
        let xml = parse_xml(
            b"<Uri>rtsp://admin:x@10.0.0.9:554/cam/realmonitor?channel=1&amp;subtype=0</Uri>",
        )
        .unwrap();
        assert_eq!(
            on_host(xml.text("Uri").unwrap(), &service)
                .unwrap()
                .as_str(),
            "rtsp://192.168.1.10:554/cam/realmonitor?channel=1&subtype=0"
        );
    }

    #[test]
    fn reads_the_camera_clock() {
        let xml = parse_xml(b"<a><UTCDateTime><Time><Hour>1</Hour><Minute>2</Minute><Second>3</Second></Time><Date><Year>1970</Year><Month>1</Month><Day>1</Day></Date></UTCDateTime></a>").unwrap();
        let now = OffsetDateTime::now_utc().unix_timestamp();
        assert!((camera_clock(&xml).unwrap() + now - 3723).abs() <= 1);
    }
}
