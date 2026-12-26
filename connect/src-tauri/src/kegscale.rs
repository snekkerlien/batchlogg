/// KegMaster KegScale KS-1 broadcasts its readings as Bluetooth service data under this 16-bit
/// UUID roughly every 30 seconds, so it needs no pairing.
pub const SERVICE_UUID: u16 = 0xe4be;

#[derive(Clone, Debug, PartialEq)]
pub struct ScaleReport {
    pub external_id: String,
    pub name: String,
    /// From a scale. The Taproom subtracts the empty weight of the keg.
    pub weight_kg: Option<f64>,
    /// From a flow meter, which knows how much beer is left.
    pub remaining_l: Option<f64>,
    pub temperature_c: Option<f64>,
    pub battery_v: Option<f64>,
    pub rssi: Option<i32>,
}

/// Decodes the 17-byte KS-1 service data payload, without the UUID bytes. Battery is millivolts
/// in bytes 2–3, temperature is (raw / 10) − 50 °C in bytes 4–5 and weight is a signed count of
/// 4 g steps in bytes 15–16, all big-endian. The layout was reverse-engineered by the community
/// (github.com/hansworst24/kegmaster-ks-1-homeassistant), so values are range-checked.
pub fn decode(
    service_uuid: u16,
    data: &[u8],
    address: u64,
    rssi: Option<i32>,
) -> Option<ScaleReport> {
    if service_uuid != SERVICE_UUID || data.len() < 17 {
        return None;
    }
    let battery_mv = u16::from_be_bytes([data[2], data[3]]);
    let temperature_c = f64::from(u16::from_be_bytes([data[4], data[5]])) / 10.0 - 50.0;
    let weight_kg = f64::from(i16::from_be_bytes([data[15], data[16]])) * 4.0 / 1000.0;
    if !(-10.0..=250.0).contains(&weight_kg) {
        return None;
    }
    let mac = format!("{:012x}", address & 0xffff_ffff_ffff);
    Some(ScaleReport {
        name: format!("KegScale {}", mac[8..].to_uppercase()),
        external_id: format!("kegscale-{mac}"),
        weight_kg: Some(weight_kg),
        remaining_l: None,
        temperature_c: (-30.0..=70.0)
            .contains(&temperature_c)
            .then_some((temperature_c * 10.0).round() / 10.0),
        battery_v: (1..=10_000)
            .contains(&battery_mv)
            .then_some(f64::from(battery_mv) / 1000.0),
        rssi,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn payload(battery_mv: u16, temperature_raw: u16, weight_raw: i16) -> Vec<u8> {
        let mut data = vec![0u8; 17];
        data[2..4].copy_from_slice(&battery_mv.to_be_bytes());
        data[4..6].copy_from_slice(&temperature_raw.to_be_bytes());
        data[15..17].copy_from_slice(&weight_raw.to_be_bytes());
        data
    }

    #[test]
    fn decodes_weight_temperature_and_battery() {
        let report = decode(
            SERVICE_UUID,
            &payload(3972, 570, 4900),
            0xf024_f92a_8366,
            Some(-71),
        )
        .unwrap();
        assert_eq!(report.external_id, "kegscale-f024f92a8366");
        assert_eq!(report.name, "KegScale 8366");
        assert!((report.weight_kg.unwrap() - 19.6).abs() < 1e-9);
        assert_eq!(report.temperature_c, Some(7.0));
        assert_eq!(report.battery_v, Some(3.972));
        assert_eq!(report.rssi, Some(-71));
    }

    #[test]
    fn ignores_other_services_and_short_payloads() {
        assert_eq!(decode(0xfeaa, &payload(3972, 570, 4900), 1, None), None);
        assert_eq!(
            decode(SERVICE_UUID, &payload(3972, 570, 4900)[..16], 1, None),
            None
        );
        let empty = decode(SERVICE_UUID, &payload(0, 0, -2), 1, None).unwrap();
        assert!((empty.weight_kg.unwrap() + 0.008).abs() < 1e-9);
        assert_eq!(empty.temperature_c, None);
        assert_eq!(empty.battery_v, None);
    }
}
