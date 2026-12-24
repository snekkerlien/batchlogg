use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use md5::{Digest, Md5};
use reqwest::Url;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpStream};
use std::time::Duration;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(4);
const READ_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_HEADERS: usize = 100;
const MAX_LINE: u64 = 8 * 1024;
const MAX_BODY: usize = 64 * 1024;

#[derive(Clone, Default)]
pub struct Login {
    pub username: String,
    pub password: String,
}

/// The camera's address when it is on the local network. Connect never sends a camera login anywhere else.
pub fn local_ip(url: &Url) -> Option<Ipv4Addr> {
    let ip = url.host_str()?.parse::<Ipv4Addr>().ok()?;
    (ip.is_private() || ip.is_link_local()).then_some(ip)
}

pub fn parse_address(address: &str) -> Result<Url, &'static str> {
    let url = Url::parse(address.trim()).map_err(|_| "cameraInvalidAddress")?;
    if !matches!(url.scheme(), "rtsp" | "rtsps")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
        || local_ip(&url).is_none()
    {
        return Err("cameraInvalidAddress");
    }
    Ok(url)
}

/// The address with the login in it, for the local bridge only.
pub fn with_login(mut url: Url, login: &Login) -> Result<String, &'static str> {
    if !login.username.is_empty() {
        url.set_username(&login.username)
            .and_then(|()| url.set_password(Some(&login.password)))
            .map_err(|()| "cameraInvalidAddress")?;
    } else if !login.password.is_empty() {
        return Err("cameraInvalidAddress");
    }
    Ok(url.into())
}

fn md5_hex(text: &str) -> String {
    Md5::digest(text)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// Splits `realm="a, b", nonce="c"` without breaking commas inside quotes.
fn challenge_values(text: &str) -> Vec<(String, String)> {
    let mut parts = vec![String::new()];
    let mut quoted = false;
    for character in text.chars() {
        match character {
            '"' => quoted = !quoted,
            ',' if !quoted => parts.push(String::new()),
            _ => parts.last_mut().expect("never empty").push(character),
        }
    }
    parts
        .iter()
        .filter_map(|part| part.split_once('='))
        .map(|(key, value)| (key.trim().to_ascii_lowercase(), value.trim().to_owned()))
        .collect()
}

/// Answers a camera's request for a login, for both HTTP and RTSP. None when it asks in a way that is not known.
pub fn authorization(
    challenges: &[String],
    method: &str,
    uri: &str,
    login: &Login,
) -> Option<String> {
    let scheme = |name: &str| {
        challenges.iter().find_map(|challenge| {
            let (scheme, rest) = challenge.trim().split_once(' ').unwrap_or((challenge, ""));
            scheme.trim().eq_ignore_ascii_case(name).then_some(rest)
        })
    };
    if let Some(rest) = scheme("Digest") {
        let values = challenge_values(rest);
        let value = |name: &str| {
            values
                .iter()
                .find(|(key, _)| key == name)
                .map(|(_, value)| value.as_str())
        };
        if value("algorithm").is_none_or(|name| name.eq_ignore_ascii_case("MD5")) {
            let (realm, nonce) = (value("realm")?, value("nonce")?);
            let Login { username, password } = login;
            let secret = md5_hex(&format!("{username}:{realm}:{password}"));
            let request = md5_hex(&format!("{method}:{uri}"));
            let mut header = format!(
                r#"Digest username="{username}", realm="{realm}", nonce="{nonce}", uri="{uri}""#
            );
            let auth =
                value("qop").is_some_and(|qop| qop.split(',').any(|kind| kind.trim() == "auth"));
            let response = if auth {
                let client = uuid::Uuid::new_v4().simple().to_string();
                header.push_str(&format!(r#", qop=auth, nc=00000001, cnonce="{client}""#));
                md5_hex(&format!(
                    "{secret}:{nonce}:00000001:{client}:auth:{request}"
                ))
            } else {
                md5_hex(&format!("{secret}:{nonce}:{request}"))
            };
            header.push_str(&format!(r#", response="{response}""#));
            if let Some(opaque) = value("opaque") {
                header.push_str(&format!(r#", opaque="{opaque}""#));
            }
            return Some(header);
        }
    }
    scheme("Basic").map(|_| {
        let text = format!("{}:{}", login.username, login.password);
        format!("Basic {}", STANDARD.encode(text))
    })
}

struct Response {
    status: u16,
    challenges: Vec<String>,
    body: String,
}

fn read_line(reader: &mut impl BufRead) -> Option<String> {
    let mut line = Vec::new();
    reader.take(MAX_LINE).read_until(b'\n', &mut line).ok()?;
    line.ends_with(b"\n")
        .then(|| String::from_utf8_lossy(&line).trim_end().to_owned())
}

fn describe(
    reader: &mut BufReader<TcpStream>,
    uri: &str,
    sequence: u8,
    authorization: Option<&str>,
) -> Option<Response> {
    let authorization =
        authorization.map_or(String::new(), |value| format!("Authorization: {value}\r\n"));
    let request = format!(
        "DESCRIBE {uri} RTSP/1.0\r\nCSeq: {sequence}\r\nAccept: application/sdp\r\nUser-Agent: Batchlogg Connect\r\n{authorization}\r\n"
    );
    reader.get_mut().write_all(request.as_bytes()).ok()?;
    let status = read_line(reader)?;
    let status = status
        .strip_prefix("RTSP/")?
        .split(' ')
        .nth(1)?
        .parse()
        .ok()?;
    let mut challenges = Vec::new();
    let mut length = 0;
    for _ in 0..MAX_HEADERS {
        let line = read_line(reader)?;
        if line.is_empty() {
            let mut body = vec![0; length];
            reader.read_exact(&mut body).ok()?;
            return Some(Response {
                status,
                challenges,
                body: String::from_utf8_lossy(&body).into_owned(),
            });
        }
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        if name.eq_ignore_ascii_case("www-authenticate") {
            challenges.push(value.trim().to_owned());
        } else if name.eq_ignore_ascii_case("content-length") {
            length = value.trim().parse().ok().filter(|size| *size <= MAX_BODY)?;
        }
    }
    None
}

/// The video format in a stream description, such as H264. None when the stream has no video.
fn video_codec(description: &str) -> Option<String> {
    let mut video = false;
    let mut found = None;
    for line in description.lines().map(str::trim) {
        if line.starts_with("m=") {
            video = line.starts_with("m=video");
            if video {
                found.get_or_insert_with(String::new);
            }
        } else if let Some(map) = line.strip_prefix("a=rtpmap:").filter(|_| video) {
            let codec = map.split(' ').nth(1)?.split('/').next()?;
            return Some(codec.to_ascii_uppercase());
        }
    }
    found
}

/// Asks the camera about its stream, to tell a wrong login or address from other problems. Returns the video
/// format, or None when the camera answers in a way that leaves it to the bridge to find out.
pub fn probe(address: &Url, login: &Login) -> Result<Option<String>, &'static str> {
    let ip = local_ip(address).ok_or("cameraInvalidAddress")?;
    let port = address.port().unwrap_or(if address.scheme() == "rtsps" {
        322
    } else {
        554
    });
    let stream =
        TcpStream::connect_timeout(&SocketAddr::new(IpAddr::V4(ip), port), CONNECT_TIMEOUT)
            .map_err(|_| "cameraNoAnswer")?;
    if address.scheme() == "rtsps"
        || stream.set_read_timeout(Some(READ_TIMEOUT)).is_err()
        || stream.set_write_timeout(Some(READ_TIMEOUT)).is_err()
    {
        return Ok(None);
    }
    let uri = address.as_str();
    let mut reader = BufReader::new(stream);
    let Some(mut response) = describe(&mut reader, uri, 1, None) else {
        return Ok(None);
    };
    if response.status == 401 {
        if login.username.is_empty() {
            return Err("cameraLoginFailed");
        }
        let Some(header) = authorization(&response.challenges, "DESCRIBE", uri, login) else {
            return Ok(None);
        };
        match describe(&mut reader, uri, 2, Some(&header)) {
            Some(second) => response = second,
            None => return Ok(None),
        }
    }
    match response.status {
        200 => video_codec(&response.body)
            .map(Some)
            .ok_or("cameraNoStream"),
        401 | 403 => Err("cameraLoginFailed"),
        404 => Err("cameraNoStream"),
        _ => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn login() -> Login {
        Login {
            username: "cam user".into(),
            password: "p@ss".into(),
        }
    }

    #[test]
    fn accepts_local_camera_addresses_and_encodes_credentials() {
        let url = parse_address(" rtsp://192.168.1.5:8554/live ").unwrap();
        assert_eq!(
            with_login(url, &login()).unwrap(),
            "rtsp://cam%20user:p%40ss@192.168.1.5:8554/live"
        );
    }

    #[test]
    fn rejects_nonlocal_addresses_and_embedded_credentials() {
        for address in [
            "http://192.168.1.5/live",
            "rtsp://user:pass@192.168.1.5/live",
            "rtsp://127.0.0.1/live",
            "rtsp://8.8.8.8/live",
            "rtsp://camera.local/live",
            "rtsp://192.168.1.5/live#fragment",
        ] {
            assert!(parse_address(address).is_err(), "{address}");
        }
        let url = parse_address("rtsp://192.168.1.5/live").unwrap();
        let only_password = Login {
            password: "secret".into(),
            ..Login::default()
        };
        assert!(with_login(url, &only_password).is_err());
    }

    #[test]
    fn answers_digest_and_basic_logins() {
        // The example in RFC 2069, with the errata's response.
        let login = Login {
            username: "Mufasa".into(),
            password: "CircleOfLife".into(),
        };
        let digest = r#"Digest realm="testrealm@host.com", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093", opaque="5ccc069c403ebaf9f0171e9517f40e41""#;
        let header = authorization(
            &["Basic realm=\"x\"".into(), digest.into()],
            "GET",
            "/dir/index.html",
            &login,
        )
        .unwrap();
        assert!(
            header.contains(r#"response="1949323746fe6a43ef61f9606e7febea""#),
            "{header}"
        );
        assert_eq!(
            authorization(&["Basic realm=\"a, b\"".into()], "GET", "/", &login).unwrap(),
            "Basic TXVmYXNhOkNpcmNsZU9mTGlmZQ=="
        );
        let unknown = r#"Digest realm="a", nonce="b", algorithm=SHA-256"#;
        assert!(authorization(&[unknown.into()], "GET", "/", &login).is_none());
    }

    #[test]
    fn finds_the_video_format() {
        let sdp = "v=0\r\nm=audio 0 RTP/AVP 8\r\na=rtpmap:8 PCMA/8000\r\nm=video 0 RTP/AVP 96\r\na=rtpmap:96 h265/90000\r\n";
        assert_eq!(video_codec(sdp).as_deref(), Some("H265"));
        assert_eq!(video_codec("m=video 0 RTP/AVP 26\r\n").as_deref(), Some(""));
        assert_eq!(video_codec("m=audio 0 RTP/AVP 8\r\n"), None);
    }
}
