use read_fonts::types::Tag;
use std::io::Read;
use write_fonts::FontBuilder;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WebFormat {
    Woff,
    Woff2,
}

const MAX_UNPACKED: u64 = 256 * 1024 * 1024;

fn unpack(source: impl Read, expected: u64, what: &str) -> Result<Vec<u8>, String> {
    if expected > MAX_UNPACKED {
        return Err(format!("{what} claims to be larger than 256 MB"));
    }
    let mut out = Vec::new();
    source
        .take(expected + 1)
        .read_to_end(&mut out)
        .map_err(|e| format!("{what} does not unpack: {e}"))?;
    if out.len() as u64 != expected {
        return Err(format!("{what} has the wrong length after unpacking"));
    }
    Ok(out)
}

fn be16(data: &[u8], at: usize, what: &str) -> Result<usize, String> {
    let b = data.get(at..at + 2).ok_or_else(|| format!("the {what} table is too short"))?;
    Ok(usize::from(u16::from_be_bytes([b[0], b[1]])))
}

pub fn web_format(bytes: &[u8]) -> Option<WebFormat> {
    match bytes.get(0..4) {
        Some(b"wOFF") => Some(WebFormat::Woff),
        Some(b"wOF2") => Some(WebFormat::Woff2),
        _ => None,
    }
}

pub fn to_sfnt(bytes: &[u8]) -> Result<Option<Vec<u8>>, String> {
    match web_format(bytes) {
        Some(WebFormat::Woff) => woff1(bytes).map(Some),
        Some(WebFormat::Woff2) => woff2(bytes).map(Some),
        None => Ok(None),
    }
}

struct Reader<'a> {
    data: &'a [u8],
    pos: usize,
}

impl<'a> Reader<'a> {
    fn new(data: &'a [u8]) -> Self {
        Reader { data, pos: 0 }
    }

    fn take(&mut self, n: usize) -> Result<&'a [u8], String> {
        let end = self
            .pos
            .checked_add(n)
            .filter(|&e| e <= self.data.len())
            .ok_or("the file ends too early")?;
        let out = &self.data[self.pos..end];
        self.pos = end;
        Ok(out)
    }

    fn u8(&mut self) -> Result<u8, String> {
        Ok(self.take(1)?[0])
    }

    fn u16(&mut self) -> Result<u16, String> {
        let b = self.take(2)?;
        Ok(u16::from_be_bytes([b[0], b[1]]))
    }

    fn i16(&mut self) -> Result<i16, String> {
        Ok(self.u16()? as i16)
    }

    fn u32(&mut self) -> Result<u32, String> {
        let b = self.take(4)?;
        Ok(u32::from_be_bytes([b[0], b[1], b[2], b[3]]))
    }

    fn base128(&mut self) -> Result<u32, String> {
        let mut value: u32 = 0;
        for i in 0..5 {
            let b = self.u8()?;
            if i == 0 && b == 0x80 {
                return Err("a length has a leading zero".into());
            }
            if value & 0xFE00_0000 != 0 {
                return Err("a length is too large".into());
            }
            value = (value << 7) | u32::from(b & 0x7F);
            if b & 0x80 == 0 {
                return Ok(value);
            }
        }
        Err("a length is longer than five bytes".into())
    }

    fn u255(&mut self) -> Result<u16, String> {
        let code = self.u8()?;
        Ok(match code {
            253 => self.u16()?,
            254 => u16::from(self.u8()?) + 253 * 2,
            255 => u16::from(self.u8()?) + 253,
            c => u16::from(c),
        })
    }
}

fn woff1(bytes: &[u8]) -> Result<Vec<u8>, String> {
    let mut r = Reader::new(bytes);
    r.take(4)?;
    r.u32()?;
    r.u32()?;
    let num_tables = r.u16()?;
    r.take(44 - 14)?;
    let mut total: u64 = 0;
    let mut builder = FontBuilder::new();
    for _ in 0..num_tables {
        let tag = Tag::from_be_bytes(r.take(4)?.try_into().unwrap());
        let offset = r.u32()? as usize;
        let comp = r.u32()? as usize;
        let orig = r.u32()? as usize;
        r.u32()?;
        let raw = bytes
            .get(offset..offset.saturating_add(comp))
            .ok_or("a table lies outside the file")?;
        let data = if comp < orig {
            unpack(flate2::read::ZlibDecoder::new(raw), orig as u64, "a table")?
        } else {
            raw.to_vec()
        };
        total += data.len() as u64;
        if total > MAX_UNPACKED {
            return Err("the font unpacks to more than 256 MB".into());
        }
        builder.add_raw(tag, data);
    }
    Ok(builder.build())
}

const KNOWN_TAGS: [&[u8; 4]; 63] = [
    b"cmap", b"head", b"hhea", b"hmtx", b"maxp", b"name", b"OS/2", b"post", b"cvt ", b"fpgm", b"glyf", b"loca", b"prep", b"CFF ", b"VORG",
    b"EBDT", b"EBLC", b"gasp", b"hdmx", b"kern", b"LTSH", b"PCLT", b"VDMX", b"vhea", b"vmtx", b"BASE", b"GDEF", b"GPOS", b"GSUB", b"EBSC",
    b"JSTF", b"MATH", b"CBDT", b"CBLC", b"COLR", b"CPAL", b"SVG ", b"sbix", b"acnt", b"avar", b"bdat", b"bloc", b"bsln", b"cvar", b"fdsc",
    b"feat", b"fmtx", b"fvar", b"gvar", b"hsty", b"just", b"lcar", b"mort", b"morx", b"opbd", b"prop", b"trak", b"Zapf", b"Silf", b"Glat",
    b"Gloc", b"Feat", b"Sill",
];

struct Entry {
    tag: Tag,
    transformed: bool,
    length: usize,
}

fn woff2(bytes: &[u8]) -> Result<Vec<u8>, String> {
    let mut r = Reader::new(bytes);
    r.take(4)?;
    let flavor = r.u32()?;
    if flavor == u32::from_be_bytes(*b"ttcf") {
        return Err("font collections in WOFF2 are not supported".into());
    }
    r.u32()?;
    let num_tables = r.u16()?;
    r.u16()?;
    r.u32()?;
    let compressed_size = r.u32()? as usize;
    r.take(48 - 24)?;
    let mut entries = Vec::with_capacity(num_tables as usize);
    for _ in 0..num_tables {
        let flags = r.u8()?;
        let tag = match flags & 0x3F {
            63 => Tag::from_be_bytes(r.take(4)?.try_into().unwrap()),
            i => Tag::new(KNOWN_TAGS[i as usize]),
        };
        let version = flags >> 6;
        let orig = r.base128()? as usize;
        let is_glyf = tag == Tag::new(b"glyf") || tag == Tag::new(b"loca");
        let transformed = if is_glyf { version != 3 } else { version != 0 };
        let length = if transformed { r.base128()? as usize } else { orig };
        entries.push(Entry { tag, transformed, length });
    }
    let packed = r.take(compressed_size)?;
    let expected: u64 = entries.iter().map(|e| e.length as u64).sum();
    let data = unpack(brotli::Decompressor::new(packed, 4096), expected, "the font data")?;
    let mut tables: Vec<(Tag, bool, &[u8])> = Vec::with_capacity(entries.len());
    let mut at = 0usize;
    for e in &entries {
        let end = at
            .checked_add(e.length)
            .filter(|&x| x <= data.len())
            .ok_or("a table lies outside the unpacked data")?;
        tables.push((e.tag, e.transformed, &data[at..end]));
        at = end;
    }
    let find = |tag: &[u8; 4]| tables.iter().find(|t| t.0 == Tag::new(tag));
    let mut builder = FontBuilder::new();
    let mut x_mins: Option<Vec<i16>> = None;
    let mut head = find(b"head").map(|t| t.2.to_vec()).ok_or("the head table is missing")?;
    if find(b"glyf").map(|t| t.1) != find(b"loca").map(|t| t.1) {
        return Err("the glyf and loca tables do not belong together".into());
    }
    if let Some(&(_, true, glyf_data)) = find(b"glyf") {
        let rebuilt = rebuild_glyf(glyf_data)?;
        if head.len() >= 52 {
            head[50..52].copy_from_slice(&rebuilt.loca_format.to_be_bytes());
        }
        builder.add_raw(Tag::new(b"glyf"), rebuilt.glyf);
        builder.add_raw(Tag::new(b"loca"), rebuilt.loca);
        x_mins = Some(rebuilt.x_mins);
    }
    for &(tag, transformed, raw) in &tables {
        if tag == Tag::new(b"head") {
            continue;
        }
        if transformed && (tag == Tag::new(b"glyf") || tag == Tag::new(b"loca")) {
            continue;
        }
        if transformed && tag == Tag::new(b"hmtx") {
            let hhea = find(b"hhea").ok_or("the hhea table is missing")?.2;
            let maxp = find(b"maxp").ok_or("the maxp table is missing")?.2;
            let metrics = be16(hhea, 34, "hhea")?;
            let glyphs = be16(maxp, 4, "maxp")?;
            let mins = x_mins.as_deref().ok_or("hmtx is transformed but glyf is not")?;
            builder.add_raw(tag, rebuild_hmtx(raw, metrics, glyphs, mins)?);
            continue;
        }
        if transformed {
            return Err(format!("the {tag} table uses a transform this reader does not know"));
        }
        builder.add_raw(tag, raw.to_vec());
    }
    builder.add_raw(Tag::new(b"head"), head);
    Ok(builder.build())
}

struct Rebuilt {
    glyf: Vec<u8>,
    loca: Vec<u8>,
    loca_format: i16,
    x_mins: Vec<i16>,
}

fn with_sign(flag: u8, v: i32) -> i32 {
    if flag & 1 != 0 {
        v
    } else {
        -v
    }
}

fn triplet(flag: u8, r: &mut Reader) -> Result<(i32, i32), String> {
    let f = flag & 0x7F;
    Ok(if f < 10 {
        let b0 = i32::from(r.u8()?);
        (0, with_sign(f, (i32::from(f & 14) << 7) + b0))
    } else if f < 20 {
        let b0 = i32::from(r.u8()?);
        (with_sign(f, (i32::from((f - 10) & 14) << 7) + b0), 0)
    } else if f < 84 {
        let b0 = i32::from(f - 20);
        let b1 = i32::from(r.u8()?);
        (
            with_sign(f, 1 + (b0 & 0x30) + (b1 >> 4)),
            with_sign(f >> 1, 1 + ((b0 & 0x0C) << 2) + (b1 & 0x0F)),
        )
    } else if f < 120 {
        let b0 = i32::from(f - 84);
        let b1 = i32::from(r.u8()?);
        let b2 = i32::from(r.u8()?);
        (
            with_sign(f, 1 + ((b0 / 12) << 8) + b1),
            with_sign(f >> 1, 1 + (((b0 % 12) >> 2) << 8) + b2),
        )
    } else if f < 124 {
        let b1 = i32::from(r.u8()?);
        let b2 = i32::from(r.u8()?);
        let b3 = i32::from(r.u8()?);
        (with_sign(f, (b1 << 4) + (b2 >> 4)), with_sign(f >> 1, ((b2 & 0x0F) << 8) + b3))
    } else {
        let b1 = i32::from(r.u8()?);
        let b2 = i32::from(r.u8()?);
        let b3 = i32::from(r.u8()?);
        let b4 = i32::from(r.u8()?);
        (with_sign(f, (b1 << 8) + b2), with_sign(f >> 1, (b3 << 8) + b4))
    })
}

fn sub<'a>(data: &'a [u8], at: &mut usize, len: u32) -> Result<Reader<'a>, String> {
    let end = at
        .checked_add(len as usize)
        .filter(|&e| e <= data.len())
        .ok_or("a glyf stream lies outside the table")?;
    let out = Reader::new(&data[*at..end]);
    *at = end;
    Ok(out)
}

fn push16(out: &mut Vec<u8>, v: i32) {
    out.extend_from_slice(&(v as i16).to_be_bytes());
}

fn rebuild_glyf(data: &[u8]) -> Result<Rebuilt, String> {
    let mut h = Reader::new(data);
    h.u16()?;
    let options = h.u16()?;
    let num_glyphs = h.u16()? as usize;
    let index_format = h.u16()?;
    let sizes: Vec<u32> = (0..7).map(|_| h.u32()).collect::<Result<_, _>>()?;
    let mut at = h.pos;
    let mut n_contours = sub(data, &mut at, sizes[0])?;
    let mut n_points = sub(data, &mut at, sizes[1])?;
    let mut flags = sub(data, &mut at, sizes[2])?;
    let mut glyphs = sub(data, &mut at, sizes[3])?;
    let mut composites = sub(data, &mut at, sizes[4])?;
    let bbox_all = sub(data, &mut at, sizes[5])?;
    let mut instructions = sub(data, &mut at, sizes[6])?;
    let overlap = if options & 1 != 0 {
        Some(data.get(at..at + num_glyphs.div_ceil(8)).ok_or("the overlap bitmap is missing")?)
    } else {
        None
    };
    let bitmap_len = 4 * num_glyphs.div_ceil(32);
    let bitmap = bbox_all.data.get(..bitmap_len).ok_or("the bounding box bitmap is missing")?;
    let mut boxes = Reader::new(&bbox_all.data[bitmap_len..]);
    let has_box = |i: usize| bitmap[i >> 3] & (0x80 >> (i & 7)) != 0;
    let mut glyf = Vec::new();
    let mut offsets = Vec::with_capacity(num_glyphs + 1);
    let mut x_mins = Vec::with_capacity(num_glyphs);
    for i in 0..num_glyphs {
        offsets.push(glyf.len());
        let contours = n_contours.i16()?;
        if contours == 0 {
            if has_box(i) {
                return Err("an empty glyph has a bounding box".into());
            }
            x_mins.push(0);
            continue;
        }
        if contours < 0 {
            if !has_box(i) {
                return Err("a composite glyph has no bounding box".into());
            }
            let bbox: Vec<i16> = (0..4).map(|_| boxes.i16()).collect::<Result<_, _>>()?;
            let start = composites.pos;
            let mut has_instructions = false;
            loop {
                let flag = composites.u16()?;
                composites.u16()?;
                composites.take(if flag & 0x0001 != 0 { 4 } else { 2 })?;
                if flag & 0x0008 != 0 {
                    composites.take(2)?;
                } else if flag & 0x0040 != 0 {
                    composites.take(4)?;
                } else if flag & 0x0080 != 0 {
                    composites.take(8)?;
                }
                if flag & 0x0100 != 0 {
                    has_instructions = true;
                }
                if flag & 0x0020 == 0 {
                    break;
                }
            }
            push16(&mut glyf, -1);
            for v in &bbox {
                push16(&mut glyf, i32::from(*v));
            }
            glyf.extend_from_slice(&composites.data[start..composites.pos]);
            if has_instructions {
                let len = glyphs.u255()?;
                glyf.extend_from_slice(&len.to_be_bytes());
                glyf.extend_from_slice(instructions.take(len as usize)?);
            }
            x_mins.push(bbox[0]);
            while glyf.len() % 4 != 0 {
                glyf.push(0);
            }
            continue;
        }
        let mut ends = Vec::with_capacity(contours as usize);
        let mut total: usize = 0;
        for _ in 0..contours {
            total += usize::from(n_points.u255()?);
            let end = total
                .checked_sub(1)
                .and_then(|e| u16::try_from(e).ok())
                .ok_or("a contour has an impossible number of points")?;
            ends.push(end);
        }
        let mut points: Vec<(i32, i32, bool)> = Vec::with_capacity(total);
        let (mut x, mut y) = (0i32, 0i32);
        for _ in 0..total {
            let flag = flags.u8()?;
            let (dx, dy) = triplet(flag, &mut glyphs)?;
            x += dx;
            y += dy;
            points.push((x, y, flag & 0x80 == 0));
        }
        let instruction_len = glyphs.u255()?;
        let code = instructions.take(instruction_len as usize)?;
        let bbox = if has_box(i) {
            (0..4).map(|_| boxes.i16().map(i32::from)).collect::<Result<Vec<_>, _>>()?
        } else {
            let xs = points.iter().map(|p| p.0);
            let ys = points.iter().map(|p| p.1);
            vec![
                xs.clone().min().unwrap_or(0),
                ys.clone().min().unwrap_or(0),
                xs.max().unwrap_or(0),
                ys.max().unwrap_or(0),
            ]
        };
        push16(&mut glyf, i32::from(contours));
        for v in &bbox {
            push16(&mut glyf, *v);
        }
        for e in &ends {
            glyf.extend_from_slice(&e.to_be_bytes());
        }
        glyf.extend_from_slice(&instruction_len.to_be_bytes());
        glyf.extend_from_slice(code);
        let overlaps = overlap.is_some_and(|b| b[i >> 3] & (0x80 >> (i & 7)) != 0);
        let mut flag_bytes = Vec::with_capacity(total);
        let mut xs = Vec::new();
        let mut ys = Vec::new();
        let (mut px, mut py) = (0i32, 0i32);
        for (k, &(x, y, on)) in points.iter().enumerate() {
            let mut f: u8 = if on { 0x01 } else { 0 };
            if k == 0 && overlaps {
                f |= 0x40;
            }
            let dx = x - px;
            let dy = y - py;
            if dx == 0 {
                f |= 0x10;
            } else if dx.abs() < 256 {
                f |= 0x02;
                if dx > 0 {
                    f |= 0x10;
                }
                xs.push(dx.unsigned_abs() as u8);
            } else {
                xs.extend_from_slice(&(dx as i16).to_be_bytes());
            }
            if dy == 0 {
                f |= 0x20;
            } else if dy.abs() < 256 {
                f |= 0x04;
                if dy > 0 {
                    f |= 0x20;
                }
                ys.push(dy.unsigned_abs() as u8);
            } else {
                ys.extend_from_slice(&(dy as i16).to_be_bytes());
            }
            flag_bytes.push(f);
            px = x;
            py = y;
        }
        glyf.extend_from_slice(&flag_bytes);
        glyf.extend_from_slice(&xs);
        glyf.extend_from_slice(&ys);
        x_mins.push(bbox[0] as i16);
        while glyf.len() % 4 != 0 {
            glyf.push(0);
        }
    }
    offsets.push(glyf.len());
    let long = index_format != 0 || glyf.len() > 0x1FFFE;
    let mut loca = Vec::with_capacity(offsets.len() * if long { 4 } else { 2 });
    for o in &offsets {
        if long {
            loca.extend_from_slice(&(*o as u32).to_be_bytes());
        } else {
            loca.extend_from_slice(&((*o / 2) as u16).to_be_bytes());
        }
    }
    Ok(Rebuilt {
        glyf,
        loca,
        loca_format: i16::from(long),
        x_mins,
    })
}

fn rebuild_hmtx(data: &[u8], metrics: usize, glyphs: usize, x_mins: &[i16]) -> Result<Vec<u8>, String> {
    let mut r = Reader::new(data);
    let flags = r.u8()?;
    let advances: Vec<u16> = (0..metrics).map(|_| r.u16()).collect::<Result<_, _>>()?;
    let lsbs: Vec<i16> = if flags & 1 == 0 {
        (0..metrics).map(|_| r.i16()).collect::<Result<_, _>>()?
    } else {
        (0..metrics).map(|i| x_mins.get(i).copied().unwrap_or(0)).collect()
    };
    let rest: Vec<i16> = if flags & 2 == 0 {
        (metrics..glyphs).map(|_| r.i16()).collect::<Result<_, _>>()?
    } else {
        (metrics..glyphs).map(|i| x_mins.get(i).copied().unwrap_or(0)).collect()
    };
    let mut out = Vec::with_capacity(metrics * 4 + rest.len() * 2);
    for (a, l) in advances.iter().zip(&lsbs) {
        out.extend_from_slice(&a.to_be_bytes());
        out.extend_from_slice(&l.to_be_bytes());
    }
    for l in &rest {
        out.extend_from_slice(&l.to_be_bytes());
    }
    Ok(out)
}
