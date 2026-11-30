pub mod autohint;
pub mod cff;
pub mod charstring;
pub mod export;
pub mod features;
pub mod hint;
pub mod import;
pub mod import_kerning;
pub mod otf;
mod std_strings;
pub mod subr;
pub mod webfont;
pub mod woff2;

use fontc::{generate_font, Flags, Input, Options, SourceOptions};
use std::path::Path;

#[derive(Debug, thiserror::Error)]
pub enum CompileError {
    #[error("fontc could not compile {path}: {message}")]
    Fontc { path: String, message: String },
    #[error("the compiled font could not be read back: {0}")]
    ReadBack(String),
    #[error("the UFO could not be opened: {0}")]
    Source(String),
    #[error("the outline of {glyph} is broken: {source}")]
    Outline {
        glyph: String,
        source: zfontstudio_core::outline::OutlineError,
    },
    #[error("overlaps in {glyph} could not be removed: {source}")]
    Overlap {
        glyph: String,
        source: zfontstudio_core::booleans::BooleanError,
    },
    #[error("the CFF table could not be written: {0}")]
    Cff(String),
}

pub fn compile_ttf(path: &Path, instance: Option<&str>) -> Result<Vec<u8>, CompileError> {
    let fail = |message: String| CompileError::Fontc {
        path: path.display().to_string(),
        message,
    };
    let input = Input::new(path).map_err(|e| fail(e.to_string()))?;
    let source = input
        .create_source(&SourceOptions {
            instance: instance.map(str::to_string),
            ..Default::default()
        })
        .map_err(|e| fail(e.to_string()))?;
    let options = Options {
        flags: Flags::default() | Flags::PRODUCTION_NAMES,
        ..Default::default()
    };
    generate_font(source, options).map_err(|e| fail(e.to_string()))
}
