use crate::charstring::{number_len, Token, CALLGSUBR, CALLSUBR, ENDCHAR, RETURN};
use std::collections::HashMap;

pub struct Subroutinized {
    pub charstrings: Vec<Vec<u8>>,
    pub global: Vec<Vec<u8>>,
    pub local: Vec<Vec<u8>>,
}

pub const MAX_DEPTH: u32 = 10;
const ROUNDS: usize = 8;
const SETTLE: usize = 6;
const SMOOTH_K: f64 = 0.1;
const SMOOTH_ALPHA: f64 = 0.5;
const OFFSET_BYTES: f64 = 2.0;
const MAX_PER_INDEX: usize = 65_535;

pub fn bias(count: usize) -> i64 {
    if count < 1240 {
        107
    } else if count < 33_900 {
        1131
    } else {
        32_768
    }
}

struct Candidate {
    start: u32,
    len: u32,
    count: u32,
    ends: bool,
}

struct Matches {
    offsets: Vec<u32>,
    cands: Vec<u32>,
}

impl Matches {
    fn at(&self, i: usize) -> &[u32] {
        &self.cands[self.offsets[i] as usize..self.offsets[i + 1] as usize]
    }

    fn retain(&mut self, alive: &[bool]) {
        let mut write = 0usize;
        let mut read = 0usize;
        for i in 0..self.offsets.len() - 1 {
            let end = self.offsets[i + 1] as usize;
            self.offsets[i] = write as u32;
            while read < end {
                let c = self.cands[read];
                if alive[c as usize] {
                    self.cands[write] = c;
                    write += 1;
                }
                read += 1;
            }
        }
        let last = self.offsets.len() - 1;
        self.offsets[last] = write as u32;
        self.cands.truncate(write);
    }
}

fn suffix_array(t: &[u32]) -> Vec<u32> {
    let n = t.len();
    if n == 0 {
        return Vec::new();
    }
    let mut alphabet: Vec<u32> = t.to_vec();
    alphabet.sort_unstable();
    alphabet.dedup();
    let mut rank: Vec<u32> = t.iter().map(|v| alphabet.binary_search(v).unwrap_or(0) as u32).collect();
    let mut classes = alphabet.len();
    let mut sa: Vec<u32> = (0..n as u32).collect();
    sa.sort_unstable_by_key(|&i| rank[i as usize]);
    let mut tmp = vec![0u32; n];
    let mut next = vec![0u32; n];
    let mut count = vec![0usize; n + 1];
    let mut k = 1usize;
    while classes < n {
        let mut p = 0;
        for i in n.saturating_sub(k)..n {
            tmp[p] = i as u32;
            p += 1;
        }
        for &s in &sa {
            if s as usize >= k {
                tmp[p] = s - k as u32;
                p += 1;
            }
        }
        count[..=classes].iter_mut().for_each(|c| *c = 0);
        for &r in &rank {
            count[r as usize + 1] += 1;
        }
        for i in 1..=classes {
            count[i] += count[i - 1];
        }
        for &i in &tmp[..n] {
            let r = rank[i as usize] as usize;
            sa[count[r]] = i;
            count[r] += 1;
        }
        let second = |i: usize, rank: &[u32]| if i + k < n { rank[i + k] as i64 } else { -1 };
        next[sa[0] as usize] = 0;
        classes = 1;
        for j in 1..n {
            let (a, b) = (sa[j - 1] as usize, sa[j] as usize);
            if rank[a] != rank[b] || second(a, &rank) != second(b, &rank) {
                classes += 1;
            }
            next[b] = (classes - 1) as u32;
        }
        std::mem::swap(&mut rank, &mut next);
        k *= 2;
    }
    sa
}

fn lcp_array(t: &[u32], sa: &[u32]) -> Vec<u32> {
    let n = t.len();
    let mut inv = vec![0usize; n];
    for (i, &s) in sa.iter().enumerate() {
        inv[s as usize] = i;
    }
    let mut lcp = vec![0u32; n];
    let mut h = 0usize;
    for i in 0..n {
        if inv[i] > 0 {
            let j = sa[inv[i] - 1] as usize;
            while i + h < n && j + h < n && t[i + h] == t[j + h] {
                h += 1;
            }
            lcp[inv[i]] = h as u32;
            h = h.saturating_sub(1);
        } else {
            h = 0;
        }
    }
    lcp
}

struct Encoder<'a> {
    t: &'a [u32],
    cost: &'a [u32],
    cands: &'a [Candidate],
    best: Vec<f64>,
    choice: Vec<u32>,
}

const NONE: u32 = u32::MAX;

impl Encoder<'_> {
    fn run(&mut self, matches: &Matches, a: usize, b: usize, max_len: u32, price: &[f64]) -> (f64, Vec<(u32, u32)>) {
        let span = b - a;
        self.best.clear();
        self.best.resize(span + 1, 0.0);
        self.choice.clear();
        self.choice.resize(span, NONE);
        for i in (a..b).rev() {
            let local = i - a;
            let mut best = self.best[local + 1] + f64::from(self.cost[self.t[i] as usize]);
            let mut choice = NONE;
            for &c in matches.at(i) {
                let cand = &self.cands[c as usize];
                let p = price[c as usize];
                if cand.len >= max_len || !p.is_finite() || i + cand.len as usize > b {
                    continue;
                }
                let v = self.best[local + cand.len as usize] + p;
                if v < best {
                    best = v;
                    choice = c;
                }
            }
            self.best[local] = best;
            self.choice[local] = choice;
        }
        let mut calls = Vec::new();
        let mut i = a;
        while i < b {
            let c = self.choice[i - a];
            if c == NONE {
                i += 1;
            } else {
                calls.push((i as u32, c));
                i += self.cands[c as usize].len as usize;
            }
        }
        (self.best[0], calls)
    }
}

struct Slot {
    global: bool,
    index: usize,
    bias: i64,
    call_cost: f64,
}

fn assign_slots(order: &[u32]) -> HashMap<u32, Slot> {
    let mut lists: [Vec<u32>; 2] = [Vec::new(), Vec::new()];
    for (rank, &c) in order.iter().enumerate() {
        lists[rank % 2].push(c);
    }
    let mut out = HashMap::with_capacity(order.len());
    for (which, list) in lists.iter().enumerate() {
        let b = bias(list.len());
        let mut slots: Vec<usize> = (0..list.len()).collect();
        slots.sort_by_key(|&i| (number_len(i as i64 - b), i));
        for (&c, &index) in list.iter().zip(&slots) {
            out.insert(
                c,
                Slot {
                    global: which == 0,
                    index,
                    bias: b,
                    call_cost: (number_len(index as i64 - b) + 1) as f64,
                },
            );
        }
    }
    out
}

fn by_usage(usage: &[u32], live: impl Fn(usize) -> bool) -> Vec<u32> {
    let mut order: Vec<u32> = (0..usage.len()).filter(|&c| live(c)).map(|c| c as u32).collect();
    order.sort_by(|a, b| usage[*b as usize].cmp(&usage[*a as usize]).then(a.cmp(b)));
    order.truncate(MAX_PER_INDEX * 2);
    order
}

pub fn subroutinize(glyphs: &[Vec<Token>]) -> Subroutinized {
    let mut ids: HashMap<Token, u32> = HashMap::new();
    let mut tokens: Vec<Token> = Vec::new();
    let mut t: Vec<u32> = Vec::with_capacity(glyphs.iter().map(|g| g.len() + 1).sum());
    let mut ranges = Vec::with_capacity(glyphs.len());
    for (g, seq) in glyphs.iter().enumerate() {
        let a = t.len();
        for tok in seq {
            let id = *ids.entry(*tok).or_insert_with(|| {
                tokens.push(*tok);
                (tokens.len() - 1) as u32
            });
            t.push(id);
        }
        ranges.push((a, t.len()));
        t.push(u32::MAX - g as u32);
    }
    let real = tokens.len() as u32;
    let cost: Vec<u32> = tokens.iter().map(|tok| tok.bytes().len() as u32).collect();
    let endchar = ids.get(&Token::from_slice(&[ENDCHAR])).copied();
    drop(ids);
    let n = t.len();

    let (cands, mut matches) = {
        let sa = suffix_array(&t);
        let mut prefix = vec![0u64; n + 1];
        for (i, &tok) in t.iter().enumerate() {
            prefix[i + 1] = prefix[i] + if tok < real { u64::from(cost[tok as usize]) } else { 0 };
        }
        let mut raw: Vec<(u32, u32, usize, usize)> = Vec::new();
        {
            let lcp = lcp_array(&t, &sa);
            let mut stack: Vec<(u32, usize)> = vec![(0, 0)];
            let boundaries = lcp.iter().copied().skip(1).chain(std::iter::once(0));
            for (i, cur) in (1..=n).zip(boundaries) {
                let mut left = i - 1;
                while stack.last().is_some_and(|&(l, _)| l > cur) {
                    let (l, lb) = stack.pop().unwrap_or((0, 0));
                    let occurrences = i - lb;
                    let start = sa[lb] as usize;
                    let bytes = (prefix[start + l as usize] - prefix[start]) as f64;
                    let estimate = occurrences as f64 * (bytes - 2.0) - (bytes + 1.0 + OFFSET_BYTES);
                    if l >= 2 && estimate > 0.0 {
                        raw.push((l, sa[lb], lb, i - 1));
                    }
                    left = lb;
                }
                if stack.last().is_none_or(|&(l, _)| l < cur) {
                    stack.push((cur, left));
                }
            }
        }
        raw.sort_by_key(|&(l, start, _, _)| (l, start));
        let cands: Vec<Candidate> = raw
            .iter()
            .map(|&(l, start, lb, rb)| Candidate {
                start,
                len: l,
                count: (rb - lb + 1) as u32,
                ends: endchar.is_some_and(|e| t[(start + l - 1) as usize] == e),
            })
            .collect();
        let mut offsets = vec![0u32; n + 1];
        for &(_, _, lb, rb) in &raw {
            for &p in &sa[lb..=rb] {
                offsets[p as usize + 1] += 1;
            }
        }
        for i in 1..=n {
            offsets[i] += offsets[i - 1];
        }
        let mut fill = offsets.clone();
        let mut slots = vec![0u32; offsets[n] as usize];
        for (c, &(_, _, lb, rb)) in raw.iter().enumerate() {
            for &p in &sa[lb..=rb] {
                slots[fill[p as usize] as usize] = c as u32;
                fill[p as usize] += 1;
            }
        }
        (cands, Matches { offsets, cands: slots })
    };

    let nc = cands.len();
    let overhead = |c: usize| if cands[c].ends { OFFSET_BYTES } else { 1.0 + OFFSET_BYTES };
    let mut enc = Encoder {
        t: &t,
        cost: &cost,
        cands: &cands,
        best: Vec::new(),
        choice: Vec::new(),
    };

    let mut usage: Vec<u32> = cands.iter().map(|c| c.count).collect();
    let mut call_cost = vec![2.0f64; nc];
    let mut price = vec![f64::INFINITY; nc];
    let mut body_calls: Vec<Vec<(u32, u32)>> = vec![Vec::new(); nc];
    let mut alive = vec![true; nc];
    for round in 0..ROUNDS {
        for c in 0..nc {
            if !alive[c] {
                continue;
            }
            let cand = &cands[c];
            let (body, calls) = enc.run(&matches, cand.start as usize, (cand.start + cand.len) as usize, cand.len, &price);
            body_calls[c] = calls;
            let target = call_cost[c] + (body + overhead(c)) / (f64::from(usage[c]) + SMOOTH_K);
            price[c] = if round == 0 {
                target
            } else {
                SMOOTH_ALPHA * target + (1.0 - SMOOTH_ALPHA) * price[c]
            };
        }
        let mut next = vec![0u32; nc];
        for &(a, b) in &ranges {
            for (_, c) in enc.run(&matches, a, b, u32::MAX, &price).1 {
                next[c as usize] += 1;
            }
        }
        for c in (0..nc).rev() {
            if alive[c] && next[c] >= 2 {
                for &(_, k) in &body_calls[c] {
                    next[k as usize] += 1;
                }
            }
        }
        usage = next;
        let order = by_usage(&usage, |c| alive[c] && usage[c] >= 2);
        let slots = assign_slots(&order);
        for (c, cc) in call_cost.iter_mut().enumerate() {
            *cc = slots.get(&(c as u32)).map(|s| s.call_cost).unwrap_or(2.0);
        }
        if round + 1 < ROUNDS {
            let mut died = false;
            for c in 0..nc {
                if alive[c] && usage[c] == 0 {
                    alive[c] = false;
                    price[c] = f64::INFINITY;
                    died = true;
                }
            }
            if died {
                matches.retain(&alive);
            }
        }
    }

    let mut live: Vec<bool> = (0..nc).map(|c| alive[c] && usage[c] >= 2).collect();
    let mut glyph_calls: Vec<Vec<(u32, u32)>> = Vec::new();
    let mut slots = HashMap::new();
    for _ in 0..SETTLE {
        let order = by_usage(&usage, |c| live[c]);
        live.iter_mut().for_each(|l| *l = false);
        for &c in &order {
            live[c as usize] = true;
        }
        slots = assign_slots(&order);
        let mut depth = vec![0u32; nc];
        let mut nested = vec![f64::INFINITY; nc];
        let mut top = vec![f64::INFINITY; nc];
        for c in 0..nc {
            if !live[c] {
                continue;
            }
            let cand = &cands[c];
            let (body, calls) = enc.run(&matches, cand.start as usize, (cand.start + cand.len) as usize, cand.len, &nested);
            depth[c] = 1 + calls.iter().map(|&(_, k)| depth[k as usize]).max().unwrap_or(0);
            body_calls[c] = calls;
            top[c] = slots[&(c as u32)].call_cost + (body + overhead(c)) / f64::from(usage[c].max(2));
            if depth[c] < MAX_DEPTH {
                nested[c] = top[c];
            }
        }
        glyph_calls = ranges.iter().map(|&(a, b)| enc.run(&matches, a, b, u32::MAX, &top).1).collect();
        let mut next = vec![0u32; nc];
        for calls in &glyph_calls {
            for &(_, c) in calls {
                next[c as usize] += 1;
            }
        }
        for c in (0..nc).rev() {
            if live[c] && next[c] >= 2 {
                for &(_, k) in &body_calls[c] {
                    next[k as usize] += 1;
                }
            }
        }
        let settled = (0..nc).all(|c| !live[c] || next[c] >= 2);
        for c in 0..nc {
            if live[c] && next[c] < 2 {
                live[c] = false;
            }
        }
        usage = next;
        if settled {
            break;
        }
    }

    let emit = |a: usize, b: usize, calls: &[(u32, u32)], out: &mut Vec<u8>| {
        let mut i = a;
        let mut next = calls.iter().peekable();
        while i < b {
            match next.peek() {
                Some(&&(p, c)) if p as usize == i => {
                    let slot = &slots[&c];
                    out.extend_from_slice(Token::number((slot.index as i64 - slot.bias) as f64).bytes());
                    out.push(if slot.global { CALLGSUBR } else { CALLSUBR });
                    i += cands[c as usize].len as usize;
                    next.next();
                }
                _ => {
                    out.extend_from_slice(tokens[t[i] as usize].bytes());
                    i += 1;
                }
            }
        }
    };

    let global_count = slots.values().filter(|s| s.global).count();
    let mut global = vec![Vec::new(); global_count];
    let mut local = vec![Vec::new(); slots.len() - global_count];
    for (&c, slot) in &slots {
        let cand = &cands[c as usize];
        let mut body = Vec::new();
        emit(
            cand.start as usize,
            (cand.start + cand.len) as usize,
            &body_calls[c as usize],
            &mut body,
        );
        if !cand.ends {
            body.push(RETURN);
        }
        if slot.global {
            global[slot.index] = body;
        } else {
            local[slot.index] = body;
        }
    }
    let charstrings = ranges
        .iter()
        .zip(&glyph_calls)
        .map(|(&(a, b), calls)| {
            let mut out = Vec::new();
            emit(a, b, calls, &mut out);
            out
        })
        .collect();
    Subroutinized {
        charstrings,
        global,
        local,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn suffix_array_and_lcp_match_a_naive_sort() {
        let t = vec![3, 1, 2, 1, 2, 1, 0];
        let sa = suffix_array(&t);
        let mut naive: Vec<u32> = (0..t.len() as u32).collect();
        naive.sort_by(|&a, &b| t[a as usize..].cmp(&t[b as usize..]));
        assert_eq!(sa, naive);
        let lcp = lcp_array(&t, &sa);
        assert_eq!(lcp, vec![0, 0, 1, 3, 0, 2, 0]);
    }

    fn token_len(b: u8) -> usize {
        match b {
            28 => 3,
            32..=246 => 1,
            247..=254 => 2,
            255 => 5,
            12 => 2,
            _ => 1,
        }
    }

    fn value(bytes: &[u8]) -> i64 {
        match bytes[0] {
            32..=246 => i64::from(bytes[0]) - 139,
            247..=250 => (i64::from(bytes[0]) - 247) * 256 + i64::from(bytes[1]) + 108,
            251..=254 => -(i64::from(bytes[0]) - 251) * 256 - i64::from(bytes[1]) - 108,
            28 => i64::from(i16::from_be_bytes([bytes[1], bytes[2]])),
            _ => panic!("not a number"),
        }
    }

    fn inline(program: &[u8], subrs: &Subroutinized, depth: u32, deepest: &mut u32, out: &mut Vec<u8>) -> bool {
        *deepest = (*deepest).max(depth);
        let mut i = 0;
        let mut last_number: Option<usize> = None;
        while i < program.len() {
            let len = token_len(program[i]);
            let tok = &program[i..i + len];
            i += len;
            match tok[0] {
                CALLSUBR | CALLGSUBR => {
                    let at = last_number.expect("a call needs an index");
                    let index = value(&out[at..]);
                    out.truncate(at);
                    let list = if tok[0] == CALLGSUBR { &subrs.global } else { &subrs.local };
                    let body = &list[(index + bias(list.len())) as usize];
                    if inline(body, subrs, depth + 1, deepest, out) {
                        return true;
                    }
                    last_number = None;
                }
                RETURN => return false,
                ENDCHAR => {
                    out.push(ENDCHAR);
                    return true;
                }
                b if b == 28 || b >= 32 => {
                    last_number = Some(out.len());
                    out.extend_from_slice(tok);
                }
                _ => {
                    last_number = None;
                    out.extend_from_slice(tok);
                }
            }
        }
        false
    }

    #[test]
    fn subroutinized_programs_expand_back_to_the_originals() {
        let mut seed = 7u64;
        let mut next = move |m: u64| {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (seed >> 33) % m
        };
        let words: Vec<Vec<Token>> = (0..40)
            .map(|_| {
                let mut w = Vec::new();
                for _ in 0..(2 + next(5)) {
                    for _ in 0..2 {
                        w.push(Token::number(next(1500) as f64 - 750.0));
                    }
                    w.push(Token::from_slice(&[if next(2) == 0 { 5 } else { 8 }]));
                }
                w
            })
            .collect();
        let glyphs: Vec<Vec<Token>> = (0..400)
            .map(|_| {
                let mut g = vec![Token::number(next(900) as f64), Token::from_slice(&[21])];
                for _ in 0..(1 + next(12)) {
                    g.extend_from_slice(&words[next(words.len() as u64) as usize]);
                }
                g.push(Token::from_slice(&[ENDCHAR]));
                g
            })
            .collect();
        let flat: usize = glyphs.iter().flatten().map(|t| t.bytes().len()).sum();
        let out = subroutinize(&glyphs);
        assert!(!out.global.is_empty() && !out.local.is_empty());
        let packed: usize = out
            .charstrings
            .iter()
            .chain(&out.global)
            .chain(&out.local)
            .map(|c| c.len() + 2)
            .sum();
        assert!(packed * 2 < flat, "{packed} bytes with subroutines against {flat} without");
        let mut deepest = 0;
        for (g, program) in glyphs.iter().zip(&out.charstrings) {
            let mut expanded = Vec::new();
            assert!(inline(program, &out, 0, &mut deepest, &mut expanded));
            let original: Vec<u8> = g.iter().flat_map(|t| t.bytes().to_vec()).collect();
            assert_eq!(expanded, original);
        }
        assert!(deepest <= MAX_DEPTH);
    }

    #[test]
    fn biases_follow_the_type2_rules() {
        assert_eq!(bias(0), 107);
        assert_eq!(bias(1239), 107);
        assert_eq!(bias(1240), 1131);
        assert_eq!(bias(33_900), 32_768);
    }
}
