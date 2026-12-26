use crate::kegscale::ScaleReport;

/// Kegtron Gen 1 uses the company ID for testing, which other devices use too, so every field is checked.
pub const COMPANY_ID: u16 = 0xffff;
const PAYLOAD_LENGTH: usize = 27;
const KEG_SIZES_ML: std::ops::RangeInclusive<u16> = 1_000..=60_000;

/// Decodes the 27-byte broadcast of a Kegtron KT-100 or KT-200: keg size, start volume and dispensed
/// volume in millilitres, all big-endian, a byte of flags and the name of the tap. A KT-200 takes turns
/// broadcasting its two taps. Port and dual flags follow the open source kegtron-ble parser.
pub fn decode(
    company_id: u16,
    data: &[u8],
    address: u64,
    rssi: Option<i32>,
) -> Option<ScaleReport> {
    if company_id != COMPANY_ID || data.len() != PAYLOAD_LENGTH {
        return None;
    }
    let volume = |index: usize| u16::from_be_bytes([data[index], data[index + 1]]);
    let (keg_size, start, dispensed) = (volume(0), volume(2), volume(4));
    let flags = data[6];
    let configured = flags & 1 != 0;
    let name = data[7..].split(|byte| *byte == 0).next().unwrap_or(&[]);
    let readable = std::str::from_utf8(name).is_ok_and(|name| !name.contains(char::is_control));
    if !configured || !readable || !KEG_SIZES_ML.contains(&keg_size) || start > keg_size {
        return None;
    }
    let mac = format!("{:012x}", address & 0xffff_ffff_ffff);
    let dual = flags & (1 << 6) != 0;
    let port = if flags & (1 << 4) != 0 { 2 } else { 1 };
    let model = format!("Kegtron {}", mac[8..].to_uppercase());
    Some(ScaleReport {
        external_id: format!("kegtron-{mac}-{port}"),
        name: if dual {
            format!("{model} tap {port}")
        } else {
            model
        },
        weight_kg: None,
        remaining_l: Some(f64::from(start.saturating_sub(dispensed)) / 1000.0),
        temperature_c: None,
        battery_v: None,
        rssi,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn payload(keg_size: u16, start: u16, dispensed: u16, flags: u8, name: &str) -> Vec<u8> {
        let mut data = Vec::new();
        for value in [keg_size, start, dispensed] {
            data.extend(value.to_be_bytes());
        }
        data.push(flags);
        data.extend(name.as_bytes());
        data.resize(PAYLOAD_LENGTH, 0);
        data
    }

    #[test]
    fn works_out_what_is_left_on_each_tap() {
        let one = payload(19_550, 19_000, 4_250, 0b0000_0001, "Pale Ale");
        let report = decode(COMPANY_ID, &one, 0xd0cf_5e5c_9b75, Some(-60)).unwrap();
        assert_eq!(report.external_id, "kegtron-d0cf5e5c9b75-1");
        assert_eq!(report.name, "Kegtron 9B75");
        assert_eq!(report.remaining_l, Some(14.75));
        assert_eq!(report.weight_kg, None);

        let two = payload(19_550, 19_000, 19_500, 0b0101_0001, "");
        let report = decode(COMPANY_ID, &two, 0xd0cf_5e5c_9b75, None).unwrap();
        assert_eq!(report.external_id, "kegtron-d0cf5e5c9b75-2");
        assert_eq!(report.name, "Kegtron 9B75 tap 2");
        assert_eq!(report.remaining_l, Some(0.0));
    }

    #[test]
    fn ignores_other_devices_and_taps_that_are_not_set_up() {
        let good = payload(19_550, 19_000, 0, 1, "Stout");
        assert!(decode(COMPANY_ID, &good, 1, None).is_some());
        assert_eq!(decode(0x004c, &good, 1, None), None);
        assert_eq!(decode(COMPANY_ID, &good[..26], 1, None), None);
        for other in [
            payload(19_550, 19_000, 0, 0, "Stout"),
            payload(0, 0, 0, 1, ""),
            payload(19_550, 20_000, 0, 1, "Stout"),
            vec![0xff; PAYLOAD_LENGTH],
        ] {
            assert_eq!(decode(COMPANY_ID, &other, 1, None), None);
        }
    }
}
