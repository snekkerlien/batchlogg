//! Just enough MQTT 3.1.1 to listen to a Brewblox server. Nothing is ever published.

use std::io::{ErrorKind, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::time::{Duration, Instant};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const READ_TIMEOUT: Duration = Duration::from_millis(500);
const KEEP_ALIVE_SECONDS: u16 = 60;
const PING_INTERVAL: Duration = Duration::from_secs(25);
/// The server answers every ping, so a longer silence means that the connection is gone.
const SILENCE_LIMIT: Duration = Duration::from_secs(70);
const MAX_PACKET: usize = 1024 * 1024;

pub struct Subscription {
    stream: TcpStream,
    buffer: Vec<u8>,
    last_received: Instant,
    last_ping: Instant,
}

fn text(value: &str) -> Vec<u8> {
    let mut bytes = (value.len() as u16).to_be_bytes().to_vec();
    bytes.extend(value.as_bytes());
    bytes
}

fn packet(kind: u8, body: &[u8]) -> Vec<u8> {
    let mut bytes = vec![kind];
    let mut length = body.len();
    loop {
        let more = length > 127;
        bytes.push((length % 128) as u8 | if more { 128 } else { 0 });
        length /= 128;
        if !more {
            break;
        }
    }
    bytes.extend(body);
    bytes
}

/// The first whole packet in the buffer, and how many bytes it takes up.
fn first_packet(buffer: &[u8]) -> Result<Option<(u8, &[u8], usize)>, ()> {
    let mut length = 0;
    for index in 0..4 {
        let Some(byte) = buffer.get(index + 1) else {
            return Ok(None);
        };
        length |= usize::from(byte & 127) << (7 * index);
        if byte & 128 == 0 {
            if length > MAX_PACKET {
                return Err(());
            }
            let start = index + 2;
            let end = start + length;
            return Ok(buffer.get(start..end).map(|body| (buffer[0], body, end)));
        }
    }
    Err(())
}

/// The payload of a message, without its topic.
fn payload(kind: u8, body: &[u8]) -> Option<&[u8]> {
    let topic = usize::from(u16::from_be_bytes([*body.first()?, *body.get(1)?]));
    let packet_id = if kind & 0b0110 == 0 { 0 } else { 2 };
    body.get(2 + topic + packet_id..)
}

impl Subscription {
    /// Connects and asks for every message under a topic.
    pub fn open(address: SocketAddr, topic: &str) -> Result<Self, &'static str> {
        let unreachable = |_| "controllerUnreachable";
        let stream = TcpStream::connect_timeout(&address, CONNECT_TIMEOUT).map_err(unreachable)?;
        stream
            .set_read_timeout(Some(READ_TIMEOUT))
            .and_then(|()| stream.set_write_timeout(Some(CONNECT_TIMEOUT)))
            .map_err(unreachable)?;
        let now = Instant::now();
        let mut subscription = Self {
            stream,
            buffer: Vec::new(),
            last_received: now,
            last_ping: now,
        };
        let mut hello = text("MQTT");
        // Version 3.1.1 with a new session.
        hello.extend([4, 2]);
        hello.extend(KEEP_ALIVE_SECONDS.to_be_bytes());
        hello.extend(text(&format!(
            "batchlogg-{}",
            &uuid::Uuid::new_v4().simple().to_string()[..12]
        )));
        subscription.send(0x10, &hello)?;
        let answer = subscription.wait_for(0x20)?;
        if answer.get(1) != Some(&0) {
            return Err("brewbloxRefused");
        }
        let mut subscribe = vec![0, 1];
        subscribe.extend(text(topic));
        subscribe.push(0);
        subscription.send(0x82, &subscribe)?;
        // Messages can arrive before the answer, but they are sent again soon.
        let answer = subscription.wait_for(0x90)?;
        if answer.get(2).is_none_or(|code| *code > 2) {
            return Err("brewbloxRefused");
        }
        Ok(subscription)
    }

    fn send(&mut self, kind: u8, body: &[u8]) -> Result<(), &'static str> {
        self.stream
            .write_all(&packet(kind, body))
            .map_err(|_| "controllerUnreachable")
    }

    fn wait_for(&mut self, wanted: u8) -> Result<Vec<u8>, &'static str> {
        let started = Instant::now();
        while started.elapsed() < CONNECT_TIMEOUT {
            if let Some((kind, body)) = self.receive()? {
                if kind & 0xf0 == wanted {
                    return Ok(body);
                }
            }
        }
        Err("brewbloxNoAnswer")
    }

    /// The next packet, or None when nothing arrived for a moment.
    fn receive(&mut self) -> Result<Option<(u8, Vec<u8>)>, &'static str> {
        if let Some((kind, body, end)) =
            first_packet(&self.buffer).map_err(|()| "brewbloxNoAnswer")?
        {
            let found = (kind, body.to_vec());
            self.buffer.drain(..end);
            return Ok(Some(found));
        }
        let mut bytes = [0; 8192];
        match self.stream.read(&mut bytes) {
            Ok(0) => Err("controllerUnreachable"),
            Ok(count) => {
                self.buffer.extend(&bytes[..count]);
                self.last_received = Instant::now();
                Ok(None)
            }
            Err(error)
                if matches!(
                    error.kind(),
                    ErrorKind::WouldBlock | ErrorKind::TimedOut | ErrorKind::Interrupted
                ) =>
            {
                Ok(None)
            }
            Err(_) => Err("controllerUnreachable"),
        }
    }

    /// The next message, or None when nothing arrived for a moment.
    pub fn next_message(&mut self) -> Result<Option<Vec<u8>>, &'static str> {
        if self.last_received.elapsed() > SILENCE_LIMIT {
            return Err("controllerUnreachable");
        }
        if self.last_ping.elapsed() > PING_INTERVAL {
            self.last_ping = Instant::now();
            self.send(0xc0, &[])?;
        }
        Ok(self.receive()?.and_then(|(kind, body)| {
            (kind & 0xf0 == 0x30)
                .then(|| payload(kind, &body).map(<[u8]>::to_vec))
                .flatten()
        }))
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::net::TcpListener;

    /// A server that accepts one client and sends it the messages.
    pub fn fake_server(code: u8, messages: Vec<String>) -> SocketAddr {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            let (mut client, _) = listener.accept().unwrap();
            let mut read = |kind: u8| {
                let mut head = [0; 2];
                client.read_exact(&mut head).unwrap();
                assert_eq!(head[0], kind);
                let mut body = vec![0; usize::from(head[1])];
                client.read_exact(&mut body).unwrap();
                body
            };
            let hello = read(0x10);
            assert_eq!(&hello[..8], b"\0\x04MQTT\x04\x02");
            client.write_all(&[0x20, 2, 0, code]).unwrap();
            if code != 0 {
                return;
            }
            let mut head = [0; 2];
            client.read_exact(&mut head).unwrap();
            assert_eq!(head[0], 0x82);
            let mut body = vec![0; usize::from(head[1])];
            client.read_exact(&mut body).unwrap();
            client.write_all(&[0x90, 3, 0, 1, 0]).unwrap();
            for message in messages {
                let mut body = text("brewcast/history/spark-one");
                body.extend(message.as_bytes());
                let bytes = packet(0x30, &body);
                // In pieces, as it can arrive over a network.
                let (first, second) = bytes.split_at(bytes.len() / 2);
                client.write_all(first).unwrap();
                client.flush().unwrap();
                std::thread::sleep(Duration::from_millis(20));
                client.write_all(second).unwrap();
            }
            std::thread::sleep(Duration::from_secs(3));
        });
        address
    }

    #[test]
    fn receives_messages_of_any_length() {
        let long = "x".repeat(20_000);
        let address = fake_server(0, vec!["one".into(), long.clone()]);
        let mut subscription = Subscription::open(address, "brewcast/history/#").unwrap();
        let mut received = Vec::new();
        while received.len() < 2 {
            received.extend(subscription.next_message().unwrap());
        }
        assert_eq!(received, vec![b"one".to_vec(), long.into_bytes()]);
    }

    #[test]
    fn says_when_the_server_refuses_or_is_not_there() {
        let refused = Subscription::open(fake_server(5, vec![]), "a/#").err();
        assert_eq!(refused, Some("brewbloxRefused"));
        let closed = TcpListener::bind("127.0.0.1:0").unwrap().local_addr();
        let missing = Subscription::open(closed.unwrap(), "a/#").err();
        assert_eq!(missing, Some("controllerUnreachable"));
    }

    #[test]
    fn refuses_packets_that_are_too_long() {
        assert!(first_packet(&[0x30, 0xff, 0xff, 0xff, 0x7f]).is_err());
        assert!(first_packet(&[0x30, 0xff, 0xff, 0xff, 0xff]).is_err());
        assert_eq!(first_packet(&[0x30, 2, 1]), Ok(None));
    }
}
