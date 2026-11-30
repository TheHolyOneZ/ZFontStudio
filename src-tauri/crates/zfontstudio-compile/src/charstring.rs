use kurbo::{BezPath, PathEl, Point};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Cat {
    R,
    H,
    V,
    Zero,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Cmd {
    Move(Cat),
    Line(Cat),
    Curve(Cat, Cat),
    LineCurve,
    CurveLine,
}

const RLINETO: Cmd = Cmd::Line(Cat::R);
const RRCURVETO: Cmd = Cmd::Curve(Cat::R, Cat::R);

pub const MAX_STACK: usize = 48;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Rounding {
    Integer,
    Fixed,
}

impl Rounding {
    fn apply(self, v: f64) -> f64 {
        match self {
            Rounding::Integer => (v + 0.5).floor(),
            Rounding::Fixed => {
                let r = v.round();
                if (v - r).abs() < 1e-9 {
                    r
                } else {
                    (v * 65536.0).round() / 65536.0
                }
            }
        }
    }

    fn point(self, p: Point) -> Point {
        Point::new(self.apply(p.x), self.apply(p.y))
    }
}

pub fn rounded(path: &BezPath, rounding: Rounding) -> BezPath {
    let mut out = BezPath::new();
    let mut cur = Point::ZERO;
    for el in path.elements() {
        match *el {
            PathEl::MoveTo(p) => {
                cur = rounding.point(p);
                out.move_to(cur);
            }
            PathEl::LineTo(p) => {
                cur = rounding.point(p);
                out.line_to(cur);
            }
            PathEl::QuadTo(c, p) => {
                let end = rounding.point(p);
                let c1 = rounding.point(cur + (c - cur) * (2.0 / 3.0));
                let c2 = rounding.point(end + (c - end) * (2.0 / 3.0));
                out.curve_to(c1, c2, end);
                cur = end;
            }
            PathEl::CurveTo(a, b, p) => {
                cur = rounding.point(p);
                out.curve_to(rounding.point(a), rounding.point(b), cur);
            }
            PathEl::ClosePath => out.close_path(),
        }
    }
    out
}

pub fn path_commands(path: &BezPath) -> Vec<(Cmd, Vec<f64>)> {
    let mut out = Vec::new();
    let mut cur = Point::ZERO;
    let mut start = Point::ZERO;
    let els = path.elements();
    let delta = |out: &mut Vec<f64>, cur: &mut Point, p: Point| {
        out.push(p.x - cur.x);
        out.push(p.y - cur.y);
        *cur = p;
    };
    for (i, el) in els.iter().enumerate() {
        match *el {
            PathEl::MoveTo(p) => {
                let mut args = Vec::with_capacity(2);
                delta(&mut args, &mut cur, p);
                start = p;
                out.push((Cmd::Move(Cat::R), args));
            }
            PathEl::LineTo(p) => {
                if p == start && matches!(els.get(i + 1), Some(PathEl::ClosePath | PathEl::MoveTo(_)) | None) {
                    continue;
                }
                let mut args = Vec::with_capacity(2);
                delta(&mut args, &mut cur, p);
                out.push((RLINETO, args));
            }
            PathEl::QuadTo(c, p) => {
                let c1 = cur + (c - cur) * (2.0 / 3.0);
                let c2 = p + (c - p) * (2.0 / 3.0);
                let mut args = Vec::with_capacity(6);
                for pt in [c1, c2, p] {
                    delta(&mut args, &mut cur, pt);
                }
                out.push((RRCURVETO, args));
            }
            PathEl::CurveTo(a, b, p) => {
                let mut args = Vec::with_capacity(6);
                for pt in [a, b, p] {
                    delta(&mut args, &mut cur, pt);
                }
                out.push((RRCURVETO, args));
            }
            PathEl::ClosePath => {}
        }
    }
    out
}

fn categorize(v: &[f64]) -> (Cat, Vec<f64>) {
    match (v[0] == 0.0, v[1] == 0.0) {
        (true, true) => (Cat::Zero, vec![0.0]),
        (true, false) => (Cat::V, vec![v[1]]),
        (false, true) => (Cat::H, vec![v[0]]),
        (false, false) => (Cat::R, v.to_vec()),
    }
}

fn merge_cat(a: Cat, b: Cat) -> Option<Cat> {
    if a == Cat::Zero {
        Some(b)
    } else if b == Cat::Zero || a == b {
        Some(a)
    } else {
        None
    }
}

fn negate(a: Cat) -> Cat {
    match a {
        Cat::H => Cat::V,
        Cat::V => Cat::H,
        other => other,
    }
}

fn merged(op1: Cmd, op2: Cmd, len2: usize) -> Option<Cmd> {
    use Cmd::*;
    match (op1, op2) {
        (a, b) if a == b && (a == RLINETO || a == RRCURVETO) => Some(a),
        (RLINETO, RRCURVETO) if len2 == 6 => Some(LineCurve),
        (RRCURVETO, RLINETO) if len2 == 2 => Some(CurveLine),
        (RLINETO, LineCurve) => Some(LineCurve),
        (RRCURVETO, CurveLine) => Some(CurveLine),
        (Line(Cat::H), Line(Cat::V)) | (Line(Cat::V), Line(Cat::H)) => Some(op1),
        (Curve(d0, d1), Curve(d2, d3)) => {
            if d1 == Cat::R || d2 == Cat::R || (d0 == Cat::R && d3 == Cat::R) {
                return None;
            }
            let d = merge_cat(d1, d2)?;
            if d0 == Cat::R {
                Some(Curve(Cat::R, merge_cat(d, d3)?))
            } else if d3 == Cat::R {
                Some(Curve(merge_cat(d0, negate(d))?, Cat::R))
            } else {
                Some(Curve(merge_cat(d0, d3)?, d))
            }
        }
        _ => None,
    }
}

pub fn specialize(mut commands: Vec<(Cmd, Vec<f64>)>) -> Vec<(Cmd, Vec<f64>)> {
    let mut i = commands.len();
    while i > 1 {
        i -= 1;
        if matches!(commands[i].0, Cmd::Move(_)) && matches!(commands[i - 1].0, Cmd::Move(_)) {
            let (a, b) = (commands[i - 1].1.clone(), commands[i].1.clone());
            commands[i - 1].1 = vec![a[0] + b[0], a[1] + b[1]];
            commands.remove(i);
        }
    }

    for (op, args) in commands.iter_mut() {
        match *op {
            Cmd::Move(_) | Cmd::Line(_) => {
                let (c, a) = categorize(args);
                *op = if matches!(op, Cmd::Move(_)) { Cmd::Move(c) } else { Cmd::Line(c) };
                *args = a;
            }
            Cmd::Curve(..) => {
                let (c1, a1) = categorize(&args[0..2]);
                let (c2, a2) = categorize(&args[4..6]);
                let mut a = a1;
                a.extend_from_slice(&args[2..4]);
                a.extend(a2);
                *op = Cmd::Curve(c1, c2);
                *args = a;
            }
            _ => {}
        }
    }

    let mut i = commands.len();
    while i > 0 {
        i -= 1;
        if commands[i].0 == Cmd::Curve(Cat::Zero, Cat::Zero) {
            let (c, a) = categorize(&commands[i].1[1..3]);
            commands[i] = (Cmd::Line(c), a);
        }
        let op = commands[i].0;
        if op == Cmd::Line(Cat::Zero) {
            commands.remove(i);
            continue;
        }
        if i > 0 && matches!(op, Cmd::Line(Cat::H) | Cmd::Line(Cat::V)) && commands[i - 1].0 == op {
            let sum = commands[i - 1].1[0] + commands[i].1[0];
            commands[i - 1].1 = vec![sum];
            commands.remove(i);
        }
    }

    for i in 1..commands.len().saturating_sub(1) {
        let (prv, nxt) = (commands[i - 1].0, commands[i + 1].0);
        let (op, args) = (&commands[i].0, &commands[i].1);
        if matches!(op, Cmd::Line(Cat::H) | Cmd::Line(Cat::V) | Cmd::Line(Cat::Zero)) && prv == RLINETO && nxt == RLINETO {
            let a = args[0];
            let new = if *op == Cmd::Line(Cat::V) { vec![0.0, a] } else { vec![a, 0.0] };
            commands[i] = (RLINETO, new);
            continue;
        }
        if let Cmd::Curve(c0, c1) = *op {
            if args.len() == 5 && prv == RRCURVETO && nxt == RRCURVETO {
                let pos = if c0 == Cat::V {
                    0
                } else if c0 != Cat::R {
                    1
                } else if c1 == Cat::V {
                    4
                } else {
                    5
                };
                let mut new = args.clone();
                new.insert(pos, 0.0);
                commands[i] = (RRCURVETO, new);
            }
        }
    }

    let mut stack_use = commands.last().map(|c| c.1.len()).unwrap_or(0);
    let mut i = commands.len();
    while i > 1 {
        i -= 1;
        let (op1, len1) = (commands[i - 1].0, commands[i - 1].1.len());
        let (op2, len2) = (commands[i].0, commands[i].1.len());
        let new_op = merged(op1, op2, len2);
        let combined = len1.max(len1 + stack_use);
        match new_op {
            Some(op) if combined < MAX_STACK => {
                let tail = commands.remove(i).1;
                commands[i - 1].0 = op;
                commands[i - 1].1.extend(tail);
                stack_use = combined;
            }
            _ => stack_use = len1,
        }
    }

    for (op, args) in commands.iter_mut() {
        match *op {
            Cmd::Move(Cat::Zero) => *op = Cmd::Move(Cat::H),
            Cmd::Line(Cat::Zero) => *op = Cmd::Line(Cat::H),
            Cmd::Curve(a, b)
                if !matches!(
                    (a, b),
                    (Cat::R, Cat::R) | (Cat::H, Cat::H) | (Cat::V, Cat::V) | (Cat::V, Cat::H) | (Cat::H, Cat::V)
                ) =>
            {
                let l = args.len();
                let mut op0 = if a == Cat::Zero { Cat::H } else { a };
                let mut op1 = if b == Cat::Zero { Cat::H } else { b };
                if op0 == Cat::R {
                    op0 = op1;
                }
                if op1 == Cat::R {
                    op1 = negate(op0);
                }
                if l % 2 == 1 {
                    if op0 != op1 {
                        if (op0 == Cat::H) ^ (l % 8 == 1) {
                            args.swap(l - 2, l - 1);
                        }
                    } else if op0 == Cat::H {
                        args.swap(0, 1);
                    }
                }
                *op = Cmd::Curve(op0, op1);
            }
            _ => {}
        }
    }
    commands
}

pub fn operator(cmd: Cmd) -> &'static [u8] {
    match cmd {
        Cmd::Move(Cat::R) => &[21],
        Cmd::Move(Cat::H) | Cmd::Move(Cat::Zero) => &[22],
        Cmd::Move(Cat::V) => &[4],
        Cmd::Line(Cat::R) => &[5],
        Cmd::Line(Cat::H) | Cmd::Line(Cat::Zero) => &[6],
        Cmd::Line(Cat::V) => &[7],
        Cmd::Curve(Cat::R, Cat::R) => &[8],
        Cmd::Curve(Cat::H, Cat::H) => &[27],
        Cmd::Curve(Cat::V, Cat::V) => &[26],
        Cmd::Curve(Cat::H, Cat::V) => &[31],
        Cmd::Curve(Cat::V, Cat::H) => &[30],
        Cmd::Curve(..) => &[8],
        Cmd::LineCurve => &[25],
        Cmd::CurveLine => &[24],
    }
}

pub const ENDCHAR: u8 = 14;
pub const CALLSUBR: u8 = 10;
pub const CALLGSUBR: u8 = 29;
pub const RETURN: u8 = 11;

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub struct Token {
    len: u8,
    data: [u8; 5],
}

impl Token {
    pub fn from_slice(bytes: &[u8]) -> Token {
        let mut data = [0u8; 5];
        data[..bytes.len()].copy_from_slice(bytes);
        Token {
            len: bytes.len() as u8,
            data,
        }
    }

    pub fn bytes(&self) -> &[u8] {
        &self.data[..self.len as usize]
    }

    pub fn number(v: f64) -> Token {
        if v.fract() == 0.0 && (-32768.0..=32767.0).contains(&v) {
            let i = v as i32;
            match i {
                -107..=107 => Token::from_slice(&[(i + 139) as u8]),
                108..=1131 => {
                    let w = i - 108;
                    Token::from_slice(&[((w >> 8) + 247) as u8, (w & 0xff) as u8])
                }
                -1131..=-108 => {
                    let w = -i - 108;
                    Token::from_slice(&[((w >> 8) + 251) as u8, (w & 0xff) as u8])
                }
                _ => {
                    let b = (i as i16).to_be_bytes();
                    Token::from_slice(&[28, b[0], b[1]])
                }
            }
        } else {
            let b = ((v * 65536.0).round() as i32).to_be_bytes();
            Token::from_slice(&[255, b[0], b[1], b[2], b[3]])
        }
    }
}

pub fn number_len(v: i64) -> usize {
    match v {
        -107..=107 => 1,
        -1131..=1131 => 2,
        _ => 3,
    }
}

pub const HSTEM: u8 = 1;
pub const VSTEM: u8 = 3;

fn stem_args(out: &mut Vec<Token>, stems: &[(f64, f64)]) {
    let mut edge = 0.0;
    for (start, width) in stems {
        out.push(Token::number(start - edge));
        out.push(Token::number(*width));
        edge = start + width;
    }
}

pub fn hinted_tokens(path: &BezPath, width: Option<f64>, h: &[(f64, f64)], v: &[(f64, f64)]) -> Vec<Token> {
    let mut out = Vec::new();
    let mut width = width;
    if !h.is_empty() {
        if let Some(w) = width.take() {
            out.push(Token::number(w));
        }
        stem_args(&mut out, h);
        out.push(Token::from_slice(&[HSTEM]));
    }
    if !v.is_empty() {
        if let Some(w) = width.take() {
            out.push(Token::number(w));
        }
        stem_args(&mut out, v);
        out.push(Token::from_slice(&[VSTEM]));
    }
    out.extend(tokens(path, width));
    out
}

pub fn tokens(path: &BezPath, width: Option<f64>) -> Vec<Token> {
    let commands = specialize(path_commands(path));
    let mut out = Vec::new();
    let mut width = width;
    for (cmd, args) in &commands {
        if let Some(w) = width.take() {
            out.push(Token::number(w));
        }
        for a in args {
            out.push(Token::number(*a));
        }
        out.push(Token::from_slice(operator(*cmd)));
    }
    if let Some(w) = width.take() {
        out.push(Token::number(w));
    }
    out.push(Token::from_slice(&[ENDCHAR]));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spec(cmds: &[(Cmd, &[f64])]) -> Vec<(Cmd, Vec<f64>)> {
        specialize(cmds.iter().map(|(c, a)| (*c, a.to_vec())).collect())
    }

    #[test]
    fn lines_become_alternating_h_and_v() {
        let out = spec(&[
            (Cmd::Move(Cat::R), &[10.0, 0.0]),
            (RLINETO, &[100.0, 0.0]),
            (RLINETO, &[0.0, 50.0]),
            (RLINETO, &[-100.0, 0.0]),
        ]);
        assert_eq!(
            out,
            vec![(Cmd::Move(Cat::H), vec![10.0]), (Cmd::Line(Cat::H), vec![100.0, 50.0, -100.0])]
        );
    }

    #[test]
    fn curves_follow_the_fonttools_specializer() {
        let out = spec(&[
            (Cmd::Move(Cat::R), &[0.0, 0.0]),
            (RRCURVETO, &[10.0, 0.0, 20.0, 20.0, 0.0, 30.0]),
            (RRCURVETO, &[0.0, 10.0, -20.0, 20.0, -30.0, 0.0]),
        ]);
        assert_eq!(out[0], (Cmd::Move(Cat::H), vec![0.0]));
        assert_eq!(
            out[1],
            (Cmd::Curve(Cat::H, Cat::V), vec![10.0, 20.0, 20.0, 30.0, 10.0, -20.0, 20.0, -30.0])
        );

        let single = spec(&[(RRCURVETO, &[10.0, 0.0, 20.0, 20.0, 5.0, 30.0])]);
        assert_eq!(single[0], (Cmd::Curve(Cat::H, Cat::V), vec![10.0, 20.0, 20.0, 30.0, 5.0]));

        let hh = spec(&[(RRCURVETO, &[10.0, 3.0, 20.0, 20.0, 30.0, 0.0])]);
        assert_eq!(hh[0], (Cmd::Curve(Cat::H, Cat::H), vec![3.0, 10.0, 20.0, 20.0, 30.0]));
    }

    #[test]
    fn mixed_lines_and_curves_merge_and_respect_the_stack() {
        let out = spec(&[(RLINETO, &[5.0, 7.0]), (RRCURVETO, &[1.0, 2.0, 3.0, 4.0, 5.0, 6.0])]);
        assert_eq!(out, vec![(Cmd::LineCurve, vec![5.0, 7.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0])]);

        let many: Vec<(Cmd, &[f64])> = (0..40).map(|_| (RLINETO, &[3.0, 4.0][..])).collect();
        let out = spec(&many);
        assert!(out.iter().all(|(_, a)| a.len() < MAX_STACK));
        assert_eq!(out.iter().map(|(_, a)| a.len()).sum::<usize>(), 80);
    }

    #[test]
    fn numbers_use_the_shortest_encoding() {
        assert_eq!(Token::number(0.0).bytes(), &[139]);
        assert_eq!(Token::number(108.0).bytes(), &[247, 0]);
        assert_eq!(Token::number(-1131.0).bytes(), &[254, 255]);
        assert_eq!(Token::number(2000.0).bytes(), &[28, 7, 208]);
        assert_eq!(Token::number(0.5).bytes(), &[255, 0, 0, 128, 0]);
        assert_eq!(number_len(-107), 1);
        assert_eq!(number_len(1132), 3);
    }
}
