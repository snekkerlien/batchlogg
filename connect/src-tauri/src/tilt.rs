use crate::devices::{DeviceReport, Gravity};

pub const APPLE_COMPANY_ID: u16 = 0x004c;
const COLORS: [&str; 8] = [
    "Red", "Green", "Black", "Purple", "Orange", "Blue", "Yellow", "Pink",
];
/// Tilt UUIDs are A495BBx0-C5B1-4B44-B512-1370F02D74DE, where x is 1 to 8 for the colours above.
const UUID_PREFIX: [u8; 3] = [0xa4, 0x95, 0xbb];
const UUID_SUFFIX: [u8; 12] = [
    0xc5, 0xb1, 0x4b, 0x44, 0xb5, 0x12, 0x13, 0x70, 0xf0, 0x2d, 0x74, 0xde,
];
/// Every few broadcasts a Tilt sends 999 as its temperature and its firmware version as gravity.
const IDENTIFY_TEMPERATURE: u16 = 999;

/// Decodes a Tilt iBeacon from Bluetooth manufacturer data, without the two company ID bytes.
/// The major value is the temperature in °F and the minor value is SG × 1000. Tilt Pro sends both
/// with one more digit, which is detected from the gravity being above 5000.
pub fn decode(company_id: u16, data: &[u8], rssi: Option<i32>) -> Option<DeviceReport> {
    if company_id != APPLE_COMPANY_ID || data.len() < 22 || data[0] != 0x02 || data[1] != 0x15 {
        return None;
    }
    let uuid = &data[2..18];
    if uuid[..3] != UUID_PREFIX || uuid[4..] != UUID_SUFFIX || uuid[3] & 0x0f != 0 {
        return None;
    }
    let color = COLORS.get(usize::from(uuid[3] >> 4).checked_sub(1)?)?;
    let major = u16::from_be_bytes([data[18], data[19]]);
    let minor = u16::from_be_bytes([data[20], data[21]]);
    if major == IDENTIFY_TEMPERATURE {
        return None;
    }
    let pro = minor > 5000;
    let (temperature_f, sg) = if pro {
        (f64::from(major) / 10.0, f64::from(minor) / 10_000.0)
    } else {
        (f64::from(major), f64::from(minor) / 1000.0)
    };
    Some(DeviceReport {
        external_id: format!("tilt-{}", color.to_lowercase()),
        kind: "tilt",
        transport: "bluetooth",
        name: format!("Tilt {color}"),
        gravity: Some(Gravity::Sg(sg)),
        target_temperature_c: None,
        temperature_c: Some((temperature_f - 32.0) * 5.0 / 9.0),
        battery_v: None,
        rssi,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn beacon(color: u8, major: u16, minor: u16) -> Vec<u8> {
        let mut data = vec![0x02, 0x15];
        data.extend_from_slice(&UUID_PREFIX);
        data.push(color << 4);
        data.extend_from_slice(&UUID_SUFFIX);
        data.extend_from_slice(&major.to_be_bytes());
        data.extend_from_slice(&minor.to_be_bytes());
        data.push(0xc5);
        data
    }

    #[test]
    fn decodes_tilt_and_tilt_pro_beacons() {
        let red = decode(APPLE_COMPANY_ID, &beacon(1, 68, 1046), Some(-62)).unwrap();
        assert_eq!(red.external_id, "tilt-red");
        assert_eq!(red.name, "Tilt Red");
        assert_eq!(red.gravity, Some(Gravity::Sg(1.046)));
        assert!((red.temperature_c.unwrap() - 20.0).abs() < 0.001);
        assert_eq!(red.rssi, Some(-62));

        let pink = decode(APPLE_COMPANY_ID, &beacon(8, 685, 10_462), None).unwrap();
        assert_eq!(pink.external_id, "tilt-pink");
        assert_eq!(pink.gravity, Some(Gravity::Sg(1.0462)));
        assert!((pink.temperature_c.unwrap() - 20.278).abs() < 0.001);
    }

    #[test]
    fn ignores_other_beacons_and_identify_frames() {
        assert_eq!(
            decode(
                APPLE_COMPANY_ID,
                &beacon(1, IDENTIFY_TEMPERATURE, 1005),
                None
            ),
            None
        );
        assert_eq!(decode(0x0059, &beacon(1, 68, 1046), None), None);
        assert_eq!(decode(APPLE_COMPANY_ID, &beacon(9, 68, 1046), None), None);
        assert_eq!(decode(APPLE_COMPANY_ID, &beacon(0, 68, 1046), None), None);
        let mut other = beacon(1, 68, 1046);
        other[10] ^= 0xff;
        assert_eq!(decode(APPLE_COMPANY_ID, &other, None), None);
        assert_eq!(
            decode(APPLE_COMPANY_ID, &beacon(1, 68, 1046)[..20], None),
            None
        );
    }
}
