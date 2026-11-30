use kurbo::{Affine, BezPath, Point};
use norad::{ContourPoint, Font, Glyph, PointType};

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum OutlineError {
    #[error("a line point follows off-curve points")]
    LineAfterOffCurve,
    #[error("a curve has more than two off-curve points")]
    TooManyOffCurves,
    #[error("components nest deeper than 32 levels")]
    TooDeep,
    #[error("the component base glyph {0} does not exist")]
    MissingBase(String),
}

pub fn contour_path(points: &[ContourPoint], affine: Affine, out: &mut BezPath) -> Result<(), OutlineError> {
    if points.is_empty() {
        return Ok(());
    }
    let p = |i: usize| affine * Point::new(points[i].x, points[i].y);
    let n = points.len();
    let open = points[0].typ == PointType::Move;
    let Some(start) = (0..n).find(|&i| points[i].typ != PointType::OffCurve) else {
        let mids: Vec<Point> = (0..n).map(|i| p(i).midpoint(p((i + 1) % n))).collect();
        out.move_to(mids[n - 1]);
        for (i, mid) in mids.iter().enumerate() {
            out.quad_to(p(i), *mid);
        }
        out.close_path();
        return Ok(());
    };
    out.move_to(p(start));
    let mut pending: Vec<Point> = Vec::new();
    let steps = if open { n - 1 } else { n };
    for k in 1..=steps {
        let i = (start + k) % n;
        match points[i].typ {
            PointType::OffCurve => pending.push(p(i)),
            PointType::Line | PointType::Move => {
                if !pending.is_empty() {
                    return Err(OutlineError::LineAfterOffCurve);
                }
                out.line_to(p(i));
            }
            PointType::Curve => {
                match pending.len() {
                    0 => out.line_to(p(i)),
                    1 => out.quad_to(pending[0], p(i)),
                    2 => out.curve_to(pending[0], pending[1], p(i)),
                    _ => return Err(OutlineError::TooManyOffCurves),
                }
                pending.clear();
            }
            PointType::QCurve => {
                if pending.is_empty() {
                    out.line_to(p(i));
                } else {
                    for w in 0..pending.len() {
                        let end = if w + 1 < pending.len() {
                            pending[w].midpoint(pending[w + 1])
                        } else {
                            p(i)
                        };
                        out.quad_to(pending[w], end);
                    }
                }
                pending.clear();
            }
        }
    }
    if !open {
        out.close_path();
    }
    Ok(())
}

pub fn glyph_path(font: &Font, glyph: &Glyph) -> Result<BezPath, OutlineError> {
    let mut out = BezPath::new();
    append_glyph(font, glyph, Affine::IDENTITY, 0, &mut out)?;
    Ok(out)
}

fn append_glyph(font: &Font, glyph: &Glyph, affine: Affine, depth: usize, out: &mut BezPath) -> Result<(), OutlineError> {
    if depth > 32 {
        return Err(OutlineError::TooDeep);
    }
    for c in &glyph.contours {
        contour_path(&c.points, affine, out)?;
    }
    for comp in &glyph.components {
        let t = comp.transform;
        let a = Affine::new([t.x_scale, t.xy_scale, t.yx_scale, t.y_scale, t.x_offset, t.y_offset]);
        let base = font
            .get_glyph(&comp.base)
            .ok_or_else(|| OutlineError::MissingBase(comp.base.to_string()))?;
        append_glyph(font, base, affine * a, depth + 1, out)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use kurbo::{PathEl, Shape};

    fn pt(x: f64, y: f64, typ: PointType) -> ContourPoint {
        ContourPoint::new(x, y, typ, false, None, None)
    }

    #[test]
    fn cubic_contours_close_and_keep_their_points() {
        let pts = [
            pt(0., 0., PointType::Line),
            pt(100., 0., PointType::OffCurve),
            pt(100., 100., PointType::OffCurve),
            pt(0., 100., PointType::Curve),
        ];
        let mut path = BezPath::new();
        contour_path(&pts, Affine::IDENTITY, &mut path).unwrap();
        assert_eq!(
            path.elements(),
            &[
                PathEl::MoveTo((0., 0.).into()),
                PathEl::CurveTo((100., 0.).into(), (100., 100.).into(), (0., 100.).into()),
                PathEl::LineTo((0., 0.).into()),
                PathEl::ClosePath
            ]
        );
    }

    #[test]
    fn a_contour_starting_with_off_curves_wraps_around() {
        let pts = [
            pt(100., 0., PointType::OffCurve),
            pt(100., 100., PointType::OffCurve),
            pt(0., 100., PointType::Curve),
            pt(0., 0., PointType::Line),
        ];
        let mut path = BezPath::new();
        contour_path(&pts, Affine::IDENTITY, &mut path).unwrap();
        assert_eq!(path.elements()[0], PathEl::MoveTo((0., 100.).into()));
        assert_eq!(
            path.elements()[2],
            PathEl::CurveTo((100., 0.).into(), (100., 100.).into(), (0., 100.).into())
        );
    }

    #[test]
    fn implied_quadratic_on_curves_sit_halfway() {
        let pts = [
            pt(0., 0., PointType::QCurve),
            pt(100., 100., PointType::OffCurve),
            pt(200., 100., PointType::OffCurve),
            pt(300., 0., PointType::QCurve),
        ];
        let mut path = BezPath::new();
        contour_path(&pts, Affine::IDENTITY, &mut path).unwrap();
        assert_eq!(path.elements()[1], PathEl::QuadTo((100., 100.).into(), (150., 100.).into()));
        assert_eq!(path.elements()[2], PathEl::QuadTo((200., 100.).into(), (300., 0.).into()));
    }

    #[test]
    fn an_all_off_curve_contour_is_a_closed_quadratic_loop() {
        let pts = [
            pt(0., 0., PointType::OffCurve),
            pt(100., 0., PointType::OffCurve),
            pt(100., 100., PointType::OffCurve),
            pt(0., 100., PointType::OffCurve),
        ];
        let mut path = BezPath::new();
        contour_path(&pts, Affine::IDENTITY, &mut path).unwrap();
        assert_eq!(path.elements().iter().filter(|e| matches!(e, PathEl::QuadTo(..))).count(), 4);
        assert!(path.area().abs() > 0.0);
    }

    #[test]
    fn open_contours_stay_open() {
        let pts = [pt(0., 0., PointType::Move), pt(100., 0., PointType::Line)];
        let mut path = BezPath::new();
        contour_path(&pts, Affine::IDENTITY, &mut path).unwrap();
        assert_eq!(
            path.elements(),
            &[PathEl::MoveTo((0., 0.).into()), PathEl::LineTo((100., 0.).into())]
        );
    }

    #[test]
    fn broken_contours_are_reported() {
        let pts = [
            pt(0., 0., PointType::Line),
            pt(50., 50., PointType::OffCurve),
            pt(100., 0., PointType::Line),
        ];
        assert_eq!(
            contour_path(&pts, Affine::IDENTITY, &mut BezPath::new()),
            Err(OutlineError::LineAfterOffCurve)
        );
    }

    #[test]
    fn components_are_drawn_through_their_transform() {
        let ufo = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/mutatorsans/MutatorSansLightCondensed.ufo");
        let font = Font::load(ufo).unwrap();
        let aacute = font.get_glyph("Aacute").unwrap();
        assert!(!aacute.components.is_empty());
        let a = glyph_path(&font, font.get_glyph("A").unwrap()).unwrap();
        let composite = glyph_path(&font, aacute).unwrap();
        assert!(composite.elements().len() > a.elements().len());
        assert!(composite.bounding_box().y1 > a.bounding_box().y1);
    }
}
