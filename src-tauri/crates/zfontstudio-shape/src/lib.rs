use harfrust::font::Variation;
use harfrust::{shape, Buffer, Feature, Font, ShapeOptions, ShaperFont, Tag};
use std::str::FromStr;

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum ShapeError {
    #[error("the font data could not be read")]
    BadFont,
    #[error("\"{0}\" is not a valid feature setting")]
    BadFeature(String),
    #[error("\"{0}\" is not a valid axis tag")]
    BadAxis(String),
    #[error("shaping failed: {0}")]
    Shaping(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ShapedGlyph {
    pub glyph_id: u32,
    pub byte_cluster: u32,
    pub x_advance: i32,
    pub y_advance: i32,
    pub x_offset: i32,
    pub y_offset: i32,
}

pub struct Shaper {
    font: Font,
}

impl Shaper {
    pub fn new(data: Vec<u8>) -> Result<Self, ShapeError> {
        Font::new(data, 0).map(|font| Shaper { font }).ok_or(ShapeError::BadFont)
    }

    pub fn at(&self, axes: &[(&str, f32)]) -> Result<Shaper, ShapeError> {
        let variations = axes
            .iter()
            .map(|(tag, value)| {
                Tag::new_checked(tag.as_bytes())
                    .map(|t| Variation::new(t, *value))
                    .map_err(|_| ShapeError::BadAxis(tag.to_string()))
            })
            .collect::<Result<Vec<_>, _>>()?;
        Ok(Shaper {
            font: self.font.instance_builder().variations(variations).build(),
        })
    }

    pub fn shape(&self, text: &str, features: &[&str]) -> Result<Vec<ShapedGlyph>, ShapeError> {
        let features = features
            .iter()
            .map(|f| Feature::from_str(f).map_err(|_| ShapeError::BadFeature(f.to_string())))
            .collect::<Result<Vec<_>, _>>()?;
        let shaper = ShaperFont::new(&self.font);
        let mut buffer = Buffer::new();
        buffer.push_str(text);
        buffer.guess_segment_properties();
        shape(&shaper, &mut buffer, ShapeOptions::new().features(&features)).map_err(|e| ShapeError::Shaping(format!("{e:?}")))?;
        Ok(buffer
            .glyph_infos()
            .iter()
            .zip(buffer.glyph_positions())
            .map(|(info, pos)| ShapedGlyph {
                glyph_id: info.glyph_id,
                byte_cluster: info.cluster,
                x_advance: pos.x_advance,
                y_advance: pos.y_advance,
                x_offset: pos.x_offset,
                y_offset: pos.y_offset,
            })
            .collect())
    }
}
