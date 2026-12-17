use quick_xml::events::Event;
use quick_xml::name::ResolveResult;
use quick_xml::reader::NsReader;
use std::collections::BTreeSet;
use std::io;
use std::net::{IpAddr, SocketAddr, UdpSocket};
use std::time::{Duration, Instant};

const DISCOVERY_ADDRESS: &str = "239.255.255.250:3702";
const DISCOVERY_NS: &str = "http://schemas.xmlsoap.org/ws/2005/04/discovery";
const ADDRESSING_NS: &str = "http://schemas.xmlsoap.org/ws/2004/08/addressing";
const MAX_RESULTS: usize = 100;
const MAX_PACKET_SIZE: usize = 16 * 1024;
const DISCOVERY_TIMEOUT: Duration = Duration::from_secs(3);

fn probe(message_id: &str) -> String {
    format!(
        r#"<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:a="http://schemas.xmlsoap.org/ws/2004/08/addressing" xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery" xmlns:dn="http://www.onvif.org/ver10/network/wsdl"><s:Header><a:MessageID>{message_id}</a:MessageID><a:To>urn:schemas-xmlsoap-org:ws:2005:04:discovery</a:To><a:Action>http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</a:Action></s:Header><s:Body><d:Probe><d:Types>dn:NetworkVideoTransmitter</d:Types></d:Probe></s:Body></s:Envelope>"#
    )
}

fn parse_response(packet: &[u8], expected_id: &str, sender: IpAddr) -> Vec<String> {
    let mut reader = NsReader::from_reader(packet);
    reader.config_mut().trim_text(true);
    let mut relates_to = false;
    let mut in_match = false;
    let mut field = None;
    let mut addresses = Vec::new();
    loop {
        let (namespace, event) = match reader.read_resolved_event() {
            Ok(value) => value,
            Err(_) => return Vec::new(),
        };
        match event {
            Event::Start(ref element) => {
                let name = element.local_name();
                let ns = match namespace {
                    ResolveResult::Bound(ns) => ns.0,
                    _ => "",
                };
                if ns == DISCOVERY_NS && name.as_ref() == "ProbeMatch" {
                    in_match = true;
                } else if ns == ADDRESSING_NS && name.as_ref() == "RelatesTo" {
                    field = Some(true);
                } else if in_match && ns == DISCOVERY_NS && name.as_ref() == "XAddrs" {
                    field = Some(false);
                }
            }
            Event::Text(text) => {
                let text = text.as_ref();
                match field {
                    Some(true) => relates_to = text.trim() == expected_id,
                    Some(false) => addresses.extend(text.split_whitespace().map(str::to_owned)),
                    None => {}
                }
            }
            Event::End(ref element) => {
                if element.local_name().as_ref() == "ProbeMatch" {
                    in_match = false;
                }
                field = None;
            }
            Event::DocType(_) => return Vec::new(),
            Event::Eof => break,
            _ => {}
        }
    }
    if !relates_to {
        return Vec::new();
    }
    addresses
        .into_iter()
        .filter(|address| {
            let Ok(url) = reqwest::Url::parse(address) else {
                return false;
            };
            matches!(url.scheme(), "http" | "https")
                && url.username().is_empty()
                && url.password().is_none()
                && url.host_str().and_then(|host| host.parse::<IpAddr>().ok()) == Some(sender)
        })
        .take(MAX_RESULTS)
        .collect()
}

/// Discovers ONVIF service addresses without authenticating or connecting to cameras.
pub fn discover() -> io::Result<Vec<String>> {
    let socket = UdpSocket::bind("0.0.0.0:0")?;
    socket.set_multicast_ttl_v4(1)?;
    let message_id = format!("urn:uuid:{}", uuid::Uuid::new_v4());
    discover_with_socket(
        &socket,
        DISCOVERY_ADDRESS.parse().expect("valid multicast address"),
        &message_id,
        DISCOVERY_TIMEOUT,
    )
}

fn discover_with_socket(
    socket: &UdpSocket,
    target: SocketAddr,
    message_id: &str,
    timeout: Duration,
) -> io::Result<Vec<String>> {
    socket.send_to(probe(message_id).as_bytes(), target)?;
    let deadline = Instant::now() + timeout;
    let mut packet = [0; MAX_PACKET_SIZE];
    let mut results = BTreeSet::new();
    while let Some(remaining) = deadline.checked_duration_since(Instant::now()) {
        if remaining.is_zero() {
            break;
        }
        socket.set_read_timeout(Some(remaining))?;
        let (size, sender): (usize, SocketAddr) = match socket.recv_from(&mut packet) {
            Ok(value) => value,
            Err(error)
                if matches!(
                    error.kind(),
                    io::ErrorKind::TimedOut | io::ErrorKind::WouldBlock
                ) =>
            {
                break;
            }
            Err(error) => return Err(error),
        };
        for address in parse_response(&packet[..size], message_id, sender.ip()) {
            results.insert(address);
            if results.len() == MAX_RESULTS {
                return Ok(results.into_iter().collect());
            }
        }
    }
    Ok(results.into_iter().collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn response(relates_to: &str, addresses: &str) -> String {
        format!(
            r#"<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:a="http://schemas.xmlsoap.org/ws/2004/08/addressing" xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery"><s:Header><a:RelatesTo>{relates_to}</a:RelatesTo></s:Header><s:Body><d:ProbeMatches><d:ProbeMatch><d:XAddrs>{addresses}</d:XAddrs></d:ProbeMatch></d:ProbeMatches></s:Body></s:Envelope>"#
        )
    }

    #[test]
    fn only_accepts_correlated_endpoints_on_the_responding_host() {
        let sender = "192.168.1.10".parse().unwrap();
        let xml = response(
            "urn:uuid:123",
            "http://192.168.1.10/onvif/device_service http://192.168.1.11/other http://user:secret@192.168.1.10/private",
        );
        assert_eq!(
            parse_response(xml.as_bytes(), "urn:uuid:123", sender),
            vec!["http://192.168.1.10/onvif/device_service"]
        );
        assert!(parse_response(xml.as_bytes(), "urn:uuid:other", sender).is_empty());
    }

    #[test]
    fn ignores_malformed_or_unrelated_xml() {
        let sender = "192.168.1.10".parse().unwrap();
        assert!(parse_response(b"<broken", "urn:uuid:123", sender).is_empty());
        assert!(
            parse_response(
                b"<XAddrs>http://192.168.1.10/</XAddrs>",
                "urn:uuid:123",
                sender
            )
            .is_empty()
        );
    }

    #[test]
    fn sends_probe_and_collects_responses_until_timeout() {
        let camera = UdpSocket::bind("127.0.0.1:0").unwrap();
        camera
            .set_read_timeout(Some(Duration::from_secs(2)))
            .unwrap();
        let target = camera.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let mut packet = [0; 4096];
            let (size, sender) = camera.recv_from(&mut packet).unwrap();
            let request = std::str::from_utf8(&packet[..size]).unwrap();
            assert!(request.contains("urn:uuid:test"));
            let message = response("urn:uuid:test", "http://127.0.0.1/onvif/device_service");
            camera.send_to(message.as_bytes(), sender).unwrap();
        });
        let client = UdpSocket::bind("127.0.0.1:0").unwrap();
        let devices =
            discover_with_socket(&client, target, "urn:uuid:test", Duration::from_millis(250))
                .unwrap();
        server.join().unwrap();
        assert_eq!(devices, vec!["http://127.0.0.1/onvif/device_service"]);
    }
}
