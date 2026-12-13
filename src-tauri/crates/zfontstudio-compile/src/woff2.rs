const KNOWN_TAGS: [&[u8; 4]; 63] = [
    b"cmap", b"head", b"hhea", b"hmtx", b"maxp", b"name", b"OS/2", b"post", b"cvt ", b"fpgm", b"glyf", b"loca", b"prep", b"CFF ", b"VORG",
    b"EBDT", b"EBLC", b"gasp", b"hdmx", b"kern", b"LTSH", b"PCLT", b"VDMX", b"vhea", b"vmtx", b"BASE", b"GDEF", b"GPOS", b"GSUB", b"EBSC",
    b"JSTF", b"MATH", b"CBDT", b"CBLC", b"COLR", b"CPAL", b"SVG ", b"sbix", b"acnt", b"avar", b"bdat", b"bloc", b"bsln", b"cvar", b"fdsc",
    b"feat", b"fmtx", b"fvar", b"gvar", b"hsty", b"just", b"lcar", b"mort", b"morx", b"opbd", b"prop", b"trak", b"Zapf", b"Silf", b"Glat",
    b"Gloc", b"Feat", b"Sill",
];

const NULL_TRANSFORM: u8 = 3 << 6;
const HEADER_SIZE: usize = 48;

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum Woff2Error {
    #[error("the data is not a TrueType or OpenType font")]
    NotSfnt,
    #[error("font collections cannot be written as WOFF2")]
    Collection,
    #[error("a table points outside the font data")]
    Truncated,
    #[error("Brotli compression failed: {0}")]
    Compress(String),
}

fn be16(d: &[u8], at: usize) -> Option<u16> {
    d.get(at..at + 2).map(|b| u16::from_be_bytes([b[0], b[1]]))
}

fn be32(d: &[u8], at: usize) -> Option<u32> {
    d.get(at..at + 4).map(|b| u32::from_be_bytes([b[0], b[1], b[2], b[3]]))
}

pub fn base128(mut value: u32, out: &mut Vec<u8>) {
    let mut groups = [0u8; 5];
    let mut n = 0;
    loop {
        groups[n] = (value & 0x7f) as u8;
        value >>= 7;
        n += 1;
        if value == 0 {
            break;
        }
    }
    for i in (0..n).rev() {
        out.push(groups[i] | if i > 0 { 0x80 } else { 0 });
    }
}

const fn pad4(n: usize) -> usize {
    (n + 3) & !3
}

pub fn encode(sfnt: &[u8]) -> Result<Vec<u8>, Woff2Error> {
    let flavor = be32(sfnt, 0).ok_or(Woff2Error::NotSfnt)?;
    if &flavor.to_be_bytes() == b"ttcf" {
        return Err(Woff2Error::Collection);
    }
    if flavor != 0x0001_0000 && &flavor.to_be_bytes() != b"OTTO" && &flavor.to_be_bytes() != b"true" {
        return Err(Woff2Error::NotSfnt);
    }
    let count = be16(sfnt, 4).ok_or(Woff2Error::NotSfnt)? as usize;
    let mut tables: Vec<([u8; 4], &[u8])> = Vec::with_capacity(count);
    for i in 0..count {
        let rec = 12 + 16 * i;
        let tag: [u8; 4] = sfnt.get(rec..rec + 4).ok_or(Woff2Error::Truncated)?.try_into().unwrap();
        let offset = be32(sfnt, rec + 8).ok_or(Woff2Error::Truncated)? as usize;
        let length = be32(sfnt, rec + 12).ok_or(Woff2Error::Truncated)? as usize;
        let data = sfnt
            .get(offset..offset.checked_add(length).ok_or(Woff2Error::Truncated)?)
            .ok_or(Woff2Error::Truncated)?;
        tables.push((tag, data));
    }
    tables.sort_by_key(|t| t.0);

    let mut directory = Vec::new();
    let mut stream = Vec::with_capacity(tables.iter().map(|t| t.1.len()).sum());
    let mut sfnt_size = 12 + 16 * tables.len();
    for (tag, data) in &tables {
        let transform = if tag == b"glyf" || tag == b"loca" { NULL_TRANSFORM } else { 0 };
        match KNOWN_TAGS.iter().position(|k| *k == tag) {
            Some(index) => directory.push(index as u8 | transform),
            None => {
                directory.push(63 | transform);
                directory.extend_from_slice(tag);
            }
        }
        base128(data.len() as u32, &mut directory);
        stream.extend_from_slice(data);
        sfnt_size += pad4(data.len());
    }

    let params = brotli::enc::BrotliEncoderParams {
        quality: 11,
        lgwin: 22,
        mode: brotli::enc::backward_references::BrotliEncoderMode::BROTLI_MODE_FONT,
        size_hint: stream.len(),
        ..Default::default()
    };
    let mut compressed = Vec::new();
    brotli::BrotliCompress(&mut stream.as_slice(), &mut compressed, &params).map_err(|e| Woff2Error::Compress(e.to_string()))?;

    let length = pad4(HEADER_SIZE + directory.len() + compressed.len());
    let mut out = Vec::with_capacity(length);
    out.extend_from_slice(b"wOF2");
    out.extend_from_slice(&flavor.to_be_bytes());
    out.extend_from_slice(&(length as u32).to_be_bytes());
    out.extend_from_slice(&(tables.len() as u16).to_be_bytes());
    out.extend_from_slice(&0u16.to_be_bytes());
    out.extend_from_slice(&(sfnt_size as u32).to_be_bytes());
    out.extend_from_slice(&(compressed.len() as u32).to_be_bytes());
    out.extend_from_slice(&1u16.to_be_bytes());
    out.extend_from_slice(&0u16.to_be_bytes());
    out.extend_from_slice(&[0u8; 20]);
    out.extend_from_slice(&directory);
    out.extend_from_slice(&compressed);
    out.resize(length, 0);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read_base128(d: &[u8], at: &mut usize) -> u32 {
        let mut v = 0u32;
        loop {
            let b = d[*at];
            *at += 1;
            v = (v << 7) | u32::from(b & 0x7f);
            if b & 0x80 == 0 {
                return v;
            }
        }
    }

    fn sfnt(tables: &[(&[u8; 4], Vec<u8>)]) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(&0x0001_0000u32.to_be_bytes());
        out.extend_from_slice(&(tables.len() as u16).to_be_bytes());
        out.extend_from_slice(&[0; 6]);
        let mut offset = 12 + 16 * tables.len();
        let mut body = Vec::new();
        for (tag, data) in tables {
            out.extend_from_slice(*tag);
            out.extend_from_slice(&[0; 4]);
            out.extend_from_slice(&(offset as u32).to_be_bytes());
            out.extend_from_slice(&(data.len() as u32).to_be_bytes());
            body.extend_from_slice(data);
            body.resize(pad4(body.len()), 0);
            offset = 12 + 16 * tables.len() + body.len();
        }
        out.extend_from_slice(&body);
        out
    }

    #[test]
    fn base128_matches_the_spec_examples() {
        let mut out = Vec::new();
        base128(63, &mut out);
        base128(128, &mut out);
        base128(u32::MAX, &mut out);
        assert_eq!(out, vec![63, 0x81, 0x00, 0x8f, 0xff, 0xff, 0xff, 0x7f]);
    }

    #[test]
    fn tables_come_back_byte_for_byte_after_decompression() {
        let tables: Vec<(&[u8; 4], Vec<u8>)> = vec![
            (b"name", b"name data".to_vec()),
            (b"head", vec![1; 54]),
            (b"glyf", (0..200u8).collect()),
            (b"loca", vec![0, 0, 0, 100, 0, 200]),
            (b"Zzzz", vec![9, 8, 7]),
        ];
        let font = sfnt(&tables);
        let woff = encode(&font).unwrap();
        assert_eq!(&woff[0..4], b"wOF2");
        assert_eq!(woff.len() % 4, 0);
        assert_eq!(be32(&woff, 8).unwrap() as usize, woff.len());
        assert_eq!(be16(&woff, 12).unwrap() as usize, tables.len());
        let compressed_size = be32(&woff, 20).unwrap() as usize;
        let mut at = HEADER_SIZE;
        let mut dir = Vec::new();
        for _ in 0..tables.len() {
            let flags = woff[at];
            at += 1;
            let tag: [u8; 4] = if flags & 63 == 63 {
                at += 4;
                woff[at - 4..at].try_into().unwrap()
            } else {
                *KNOWN_TAGS[(flags & 63) as usize]
            };
            let transform = flags >> 6;
            assert_eq!(transform, if &tag == b"glyf" || &tag == b"loca" { 3 } else { 0 });
            dir.push((tag, read_base128(&woff, &mut at) as usize));
        }
        let mut stream = Vec::new();
        brotli::BrotliDecompress(&mut &woff[at..at + compressed_size], &mut stream).unwrap();
        let mut offset = 0;
        let mut sorted = tables.clone();
        sorted.sort_by(|a, b| a.0.cmp(b.0));
        for ((tag, len), (want_tag, want)) in dir.iter().zip(&sorted) {
            assert_eq!(tag, *want_tag);
            assert_eq!(&stream[offset..offset + len], want.as_slice());
            offset += len;
        }
        assert_eq!(offset, stream.len());
        let expected_sfnt: usize = 12 + 16 * tables.len() + tables.iter().map(|t| pad4(t.1.len())).sum::<usize>();
        assert_eq!(be32(&woff, 16).unwrap() as usize, expected_sfnt);
    }

    #[test]
    fn collections_and_garbage_are_refused() {
        assert_eq!(encode(b"ttcf\0\0\0\0\0\0\0\0"), Err(Woff2Error::Collection));
        assert_eq!(encode(b"abcd"), Err(Woff2Error::NotSfnt));
        let mut bad = sfnt(&[(b"head", vec![1; 8])]);
        bad[12 + 12..12 + 16].copy_from_slice(&1000u32.to_be_bytes());
        assert_eq!(encode(&bad), Err(Woff2Error::Truncated));
    }
}
