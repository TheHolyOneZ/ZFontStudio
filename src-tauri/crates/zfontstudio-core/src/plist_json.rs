use plist::Value;
use serde_json::{json, Map, Value as Json};

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

pub fn base64(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = (u32::from(b[0]) << 16) | (u32::from(b[1]) << 8) | u32::from(b[2]);
        out.push(B64[(n >> 18) as usize & 63] as char);
        out.push(B64[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 {
            B64[(n >> 6) as usize & 63] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 { B64[n as usize & 63] as char } else { '=' });
    }
    out
}

pub fn to_json(value: &Value) -> Json {
    match value {
        Value::Dictionary(d) => json!({ "t": "dict", "v": dict_to_json(d) }),
        Value::Array(a) => json!({ "t": "array", "v": a.iter().map(to_json).collect::<Vec<_>>() }),
        Value::String(s) => json!({ "t": "string", "v": s }),
        Value::Integer(i) => match (i.as_signed(), i.as_unsigned()) {
            (Some(v), _) => json!({ "t": "integer", "v": v }),
            (None, Some(v)) => json!({ "t": "integer", "v": v }),
            _ => json!({ "t": "integer", "v": 0 }),
        },
        Value::Real(f) => json!({ "t": "real", "v": f }),
        Value::Boolean(b) => json!({ "t": "bool", "v": b }),
        Value::Date(d) => json!({ "t": "date", "v": d.to_xml_format() }),
        Value::Data(bytes) => json!({ "t": "data", "v": base64(bytes) }),
        Value::Uid(u) => json!({ "t": "integer", "v": u.get() }),
        _ => json!({ "t": "string", "v": "" }),
    }
}

pub fn dict_to_json(dict: &plist::Dictionary) -> Map<String, Json> {
    dict.iter().map(|(k, v)| (k.clone(), to_json(v))).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_matches_the_rfc_vectors() {
        let cases = [
            ("", ""),
            ("f", "Zg=="),
            ("fo", "Zm8="),
            ("foo", "Zm9v"),
            ("foob", "Zm9vYg=="),
            ("fooba", "Zm9vYmE="),
            ("foobar", "Zm9vYmFy"),
        ];
        for (input, expected) in cases {
            assert_eq!(base64(input.as_bytes()), expected);
        }
    }

    #[test]
    fn integers_and_reals_keep_their_plist_type() {
        let mut d = plist::Dictionary::new();
        d.insert("i".into(), Value::Integer(5.into()));
        d.insert("r".into(), Value::Real(5.0));
        d.insert("nested".into(), Value::Array(vec![Value::Boolean(true), Value::String("x".into())]));
        let j = to_json(&Value::Dictionary(d));
        assert_eq!(j["v"]["i"], json!({ "t": "integer", "v": 5 }));
        assert_eq!(j["v"]["r"], json!({ "t": "real", "v": 5.0 }));
        assert_eq!(j["v"]["nested"]["v"][0], json!({ "t": "bool", "v": true }));
    }
}
