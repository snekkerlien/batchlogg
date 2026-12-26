//! Reads an Inkbird ITC-308 Wi-Fi over the local network. It is a Tuya device: every message is encrypted
//! with a key that belongs to the device. Connect only asks for its values and never changes them. Written
//! from the protocol description in the tinytuya project, and not tested with a real controller.

use aes::Aes128;
use aes::cipher::{BlockDecrypt, BlockEncrypt, KeyInit, generic_array::GenericArray};
use hmac::{Hmac, Mac};
use serde_json::{Map, Value, json};
use sha2::Sha256;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::time::Duration;

pub const PORT: u16 = 6668;
const TIMEOUT: Duration = Duration::from_secs(5);
const PREFIX: u32 = 0x0000_55aa;
const SUFFIX: u32 = 0x0000_aa55;
const MAX_LENGTH: usize = 8 * 1024;
/// The controller can send other messages before the answer.
const MAX_MESSAGES: usize = 6;

const KEY_START: u32 = 3;
const KEY_ANSWER: u32 = 4;
const KEY_FINISH: u32 = 5;
const QUERY: u32 = 0x0a;
/// Named "control" in the protocol, but with only a list of empty values it is a question.
const QUERY_LISTED: u32 = 0x0d;
const QUERY_NEW: u32 = 0x10;

pub type Key = [u8; 16];

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Version {
    V33,
    V34,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Reading {
    pub temperature_c: f64,
    pub target_c: Option<f64>,
}

fn encrypt(key: &Key, data: &[u8], pad: bool) -> Vec<u8> {
    let mut bytes = data.to_vec();
    if pad {
        let fill = 16 - bytes.len() % 16;
        bytes.extend(std::iter::repeat_n(fill as u8, fill));
    }
    let cipher = Aes128::new(GenericArray::from_slice(key));
    for block in bytes.chunks_exact_mut(16) {
        cipher.encrypt_block(GenericArray::from_mut_slice(block));
    }
    bytes
}

fn decrypt(key: &Key, data: &[u8]) -> Option<Vec<u8>> {
    if data.is_empty() || data.len() % 16 != 0 {
        return None;
    }
    let mut bytes = data.to_vec();
    let cipher = Aes128::new(GenericArray::from_slice(key));
    for block in bytes.chunks_exact_mut(16) {
        cipher.decrypt_block(GenericArray::from_mut_slice(block));
    }
    let fill = usize::from(*bytes.last()?);
    if !(1..=16).contains(&fill) || bytes[bytes.len() - fill..].iter().any(|b| *b != fill as u8) {
        return None;
    }
    bytes.truncate(bytes.len() - fill);
    Some(bytes)
}

fn sign(key: &Key, data: &[u8]) -> Hmac<Sha256> {
    let mut mac = <Hmac<Sha256> as Mac>::new_from_slice(key).expect("any key length works");
    mac.update(data);
    mac
}

/// A message, signed with the key in version 3.4 and with a checksum in 3.3.
fn frame(number: u32, command: u32, payload: &[u8], key: Option<&Key>) -> Vec<u8> {
    let end = if key.is_some() { 36 } else { 8 };
    let mut bytes = Vec::new();
    for value in [PREFIX, number, command, (payload.len() + end) as u32] {
        bytes.extend(value.to_be_bytes());
    }
    bytes.extend(payload);
    match key {
        Some(key) => {
            let signature = sign(key, &bytes).finalize().into_bytes();
            bytes.extend(signature);
        }
        None => bytes.extend(crc32fast::hash(&bytes).to_be_bytes()),
    }
    bytes.extend(SUFFIX.to_be_bytes());
    bytes
}

struct Connection {
    stream: TcpStream,
    version: Version,
    key: Key,
    number: u32,
}

impl Connection {
    fn send(&mut self, command: u32, payload: &[u8]) -> Result<(), &'static str> {
        self.number += 1;
        let body = encrypt(&self.key, payload, true);
        let signing_key = (self.version == Version::V34).then_some(&self.key);
        let bytes = frame(self.number, command, &body, signing_key);
        self.stream.write_all(&bytes).map_err(|_| "inkbirdNoAnswer")
    }

    /// The next message. Its text is None when it is empty or could not be decrypted.
    fn receive(&mut self) -> Result<(u32, Option<Vec<u8>>), &'static str> {
        let failed = |_| "inkbirdNoAnswer";
        let mut head = [0; 16];
        self.stream.read_exact(&mut head).map_err(failed)?;
        let value = |index: usize| {
            u32::from_be_bytes([
                head[index],
                head[index + 1],
                head[index + 2],
                head[index + 3],
            ])
        };
        let (command, length) = (value(8), value(12) as usize);
        let end = if self.version == Version::V34 { 36 } else { 8 };
        if value(0) != PREFIX || !(end..=MAX_LENGTH).contains(&length) {
            return Err("inkbirdNoAnswer");
        }
        let mut rest = vec![0; length];
        self.stream.read_exact(&mut rest).map_err(failed)?;
        let (payload, ending) = rest.split_at(length - end);
        if self.version == Version::V34 {
            let signed = [&head[..], payload].concat();
            if sign(&self.key, &signed)
                .verify_slice(&ending[..32])
                .is_err()
            {
                return Err("inkbirdNoAnswer");
            }
        }
        // Answers can start with a result code, which is a small number.
        let payload = match payload {
            [0, 0, 0, _, rest @ ..] => rest,
            whole => whole,
        };
        // Version 3.3 puts its version before the encrypted text, and 3.4 inside it.
        let payload = without_version(payload);
        Ok((
            command,
            decrypt(&self.key, payload).map(|text| without_version(&text).to_vec()),
        ))
    }

    /// Agrees on a key that is only used for this connection, as version 3.4 requires.
    fn agree_on_key(&mut self) -> Result<(), &'static str> {
        let ours = *uuid::Uuid::new_v4().as_bytes();
        self.send(KEY_START, &ours)?;
        let (command, answer) = self.receive()?;
        let answer = answer.filter(|answer| command == KEY_ANSWER && answer.len() >= 48);
        let answer = answer.ok_or("inkbirdNoAnswer")?;
        let (theirs, signature) = (&answer[..16], &answer[16..48]);
        sign(&self.key, &ours)
            .verify_slice(signature)
            .map_err(|_| "inkbirdNoAnswer")?;
        let confirmation = sign(&self.key, theirs).finalize().into_bytes();
        self.send(KEY_FINISH, &confirmation)?;
        let mixed: Vec<u8> = ours.iter().zip(theirs).map(|(a, b)| a ^ b).collect();
        self.key = encrypt(&self.key, &mixed, false)
            .try_into()
            .map_err(|_| "inkbirdNoAnswer")?;
        Ok(())
    }
}

fn without_version(bytes: &[u8]) -> &[u8] {
    if bytes.len() >= 15 && (bytes.starts_with(b"3.3") || bytes.starts_with(b"3.4")) {
        &bytes[15..]
    } else {
        bytes
    }
}

fn values(text: &[u8]) -> Option<Map<String, Value>> {
    let mut message: Value = serde_json::from_slice(text).ok()?;
    let found = match message.get_mut("dps") {
        Some(found) => found.take(),
        None => message.get_mut("data")?.get_mut("dps")?.take(),
    };
    match found {
        Value::Object(values) => Some(values),
        _ => None,
    }
}

/// Value 104 is the temperature in °C and 116 in °F. The target in 106 follows the unit in 101. All of
/// them are in tenths of a degree.
fn reading(values: &Map<String, Value>) -> Result<Reading, &'static str> {
    if values.get("113").and_then(Value::as_bool) == Some(true) {
        return Err("inkbirdSensorFault");
    }
    let tenths = |id: &str| values.get(id)?.as_f64().map(|value| value / 10.0);
    let celsius = |fahrenheit: f64| (fahrenheit - 32.0) * 5.0 / 9.0;
    let fahrenheit = values.get("101").and_then(Value::as_str) == Some("F");
    let temperature_c = match tenths("116") {
        Some(value) if fahrenheit => Some(celsius(value)),
        _ => tenths("104"),
    };
    Ok(Reading {
        temperature_c: temperature_c.ok_or("controllerNoTemperature")?,
        target_c: tenths("106").map(|value| if fahrenheit { celsius(value) } else { value }),
    })
}

fn read_with(
    address: SocketAddr,
    device_id: &str,
    key: &Key,
    version: Version,
    time: u64,
) -> Result<Reading, &'static str> {
    let unreachable = |_| "controllerUnreachable";
    let stream = TcpStream::connect_timeout(&address, TIMEOUT).map_err(unreachable)?;
    stream
        .set_read_timeout(Some(TIMEOUT))
        .and_then(|()| stream.set_write_timeout(Some(TIMEOUT)))
        .map_err(unreachable)?;
    let mut connection = Connection {
        stream,
        version,
        key: *key,
        number: 0,
    };
    let time = time.to_string();
    if version == Version::V34 {
        connection.agree_on_key()?;
        connection.send(QUERY_NEW, b"{}")?;
    } else {
        let question = json!({"gwId": device_id, "devId": device_id, "uid": device_id, "t": time});
        connection.send(QUERY, question.to_string().as_bytes())?;
    }
    let mut asked_again = false;
    let mut known = Map::new();
    for _ in 0..MAX_MESSAGES {
        let text = match connection.receive() {
            Ok((_, Some(text))) => text,
            Ok((_, None)) => continue,
            Err(_) if known.contains_key("104") => break,
            Err(error) => return Err(error),
        };
        if let Some(values) = values(&text) {
            // A message about a single change only has that value.
            known.extend(values);
            if known.contains_key("104") && known.contains_key("106") {
                break;
            }
            continue;
        }
        // Some 3.3 devices only answer when the values are listed.
        let unknown_question = String::from_utf8_lossy(&text).contains("data unvalid");
        if version == Version::V33 && unknown_question && !asked_again {
            asked_again = true;
            let listed: Map<String, Value> = ["101", "104", "106", "113", "116"]
                .map(|id| (id.to_string(), Value::Null))
                .into_iter()
                .collect();
            let question =
                json!({"devId": device_id, "uid": device_id, "t": time, "dps": listed}).to_string();
            connection.send_listed(&question)?;
        }
    }
    reading(&known)
}

impl Connection {
    /// Unlike the other questions, this one has the version in front.
    fn send_listed(&mut self, question: &str) -> Result<(), &'static str> {
        self.number += 1;
        let mut body = b"3.3".to_vec();
        body.extend([0; 12]);
        body.extend(encrypt(&self.key, question.as_bytes(), true));
        self.stream
            .write_all(&frame(self.number, QUERY_LISTED, &body, None))
            .map_err(|_| "inkbirdNoAnswer")
    }
}

/// Reads the controller, and finds out which version it speaks when that is not known.
pub fn read(
    address: SocketAddr,
    device_id: &str,
    key: &Key,
    version: Option<Version>,
    time: u64,
) -> Result<(Reading, Version), &'static str> {
    if let Some(version) = version {
        return read_with(address, device_id, key, version, time).map(|found| (found, version));
    }
    match read_with(address, device_id, key, Version::V34, time) {
        Err("inkbirdNoAnswer") => {
            // It only accepts one connection at a time and may need a moment to end the last one.
            std::thread::sleep(Duration::from_millis(500));
            read_with(address, device_id, key, Version::V33, time)
                .map(|found| (found, Version::V33))
        }
        result => result.map(|found| (found, Version::V34)),
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::net::TcpListener;

    pub const KEY: Key = *b"0123456789abcdef";
    const VALUES: &str = r#"{"dps":{"101":"C","104":195,"106":180,"113":false,"115":"3"}}"#;

    /// A controller that speaks one version, and answers until it is dropped.
    pub fn fake_controller(version: Version, picky: bool) -> SocketAddr {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            while let Ok((stream, _)) = listener.accept() {
                let mut device = Connection {
                    stream,
                    version,
                    key: KEY,
                    number: 0,
                };
                let _ = answer(&mut device, picky);
            }
        });
        address
    }

    fn reply(device: &mut Connection, command: u32, text: &[u8]) -> Result<(), &'static str> {
        let mut body = vec![0; 4];
        body.extend(encrypt(&device.key, text, true));
        let key = (device.version == Version::V34).then_some(&device.key);
        let bytes = frame(1, command, &body, key);
        device.stream.write_all(&bytes).map_err(|_| "closed")
    }

    fn answer(device: &mut Connection, picky: bool) -> Result<(), &'static str> {
        if device.version == Version::V34 {
            let (command, theirs) = device.receive()?;
            assert_eq!(command, KEY_START);
            let theirs = theirs.ok_or("wrong key")?;
            let ours = [7; 16];
            let mut hello = ours.to_vec();
            hello.extend(sign(&KEY, &theirs).finalize().into_bytes());
            reply(device, KEY_ANSWER, &hello)?;
            let (command, confirmation) = device.receive()?;
            assert_eq!(command, KEY_FINISH);
            let expected = sign(&KEY, &ours).finalize().into_bytes().to_vec();
            assert_eq!(confirmation, Some(expected));
            let mixed: Vec<u8> = ours.iter().zip(&theirs).map(|(a, b)| a ^ b).collect();
            device.key = encrypt(&KEY, &mixed, false).try_into().unwrap();
        }
        let (command, question) = device.receive()?;
        question.ok_or("wrong key")?;
        assert!([QUERY, QUERY_NEW].contains(&command));
        if picky {
            reply(device, command, b"json obj data unvalid")?;
            let (command, question) = device.receive()?;
            assert_eq!(command, QUERY_LISTED);
            assert!(
                String::from_utf8(question.unwrap())
                    .unwrap()
                    .contains(r#""104":null"#)
            );
        }
        // Another change arrives first.
        reply(device, 8, br#"{"dps":{"115":"3"}}"#)?;
        reply(device, command, VALUES.as_bytes())
    }

    #[test]
    fn matches_the_published_aes_example() {
        let key: Key = std::array::from_fn(|index| index as u8);
        let text: Vec<u8> = (0..16).map(|index| index * 0x11).collect();
        let coded = encrypt(&key, &text, false);
        assert_eq!(coded[..4], [0x69, 0xc4, 0xe0, 0xd8]);
        assert_eq!(
            decrypt(&key, &encrypt(&key, b"hello", true)).unwrap(),
            b"hello"
        );
        assert_eq!(decrypt(&key, &coded[..15]), None);
    }

    #[test]
    fn reads_both_versions_and_remembers_which() {
        let expected = Reading {
            temperature_c: 19.5,
            target_c: Some(18.0),
        };
        for (version, picky) in [
            (Version::V34, false),
            (Version::V33, false),
            (Version::V33, true),
        ] {
            let address = fake_controller(version, picky);
            let found = read(address, "device", &KEY, None, 0).unwrap();
            assert_eq!(found, (expected, version));
            let again = read(address, "device", &KEY, Some(version), 0).unwrap();
            assert_eq!(again.0, expected);
        }
    }

    #[test]
    fn a_wrong_key_gives_no_reading() {
        for version in [Version::V34, Version::V33] {
            let address = fake_controller(version, false);
            let result = read(address, "device", b"another key 1234", Some(version), 0);
            assert_eq!(result, Err("inkbirdNoAnswer"));
        }
    }

    #[test]
    fn understands_fahrenheit_and_sensor_faults() {
        let parse = |text: &str| reading(&values(text.as_bytes()).unwrap());
        let warm = parse(r#"{"data":{"dps":{"101":"F","104":200,"116":680,"106":500}}}"#).unwrap();
        assert!((warm.temperature_c - 20.0).abs() < 1e-9);
        assert!((warm.target_c.unwrap() - 10.0).abs() < 1e-9);
        assert_eq!(
            parse(r#"{"dps":{"104":200,"113":true}}"#),
            Err("inkbirdSensorFault")
        );
        assert_eq!(
            parse(r#"{"dps":{"101":"C"}}"#),
            Err("controllerNoTemperature")
        );
    }
}
