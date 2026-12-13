const WORD_BANK: readonly string[] =
  "the be to of and in that have it for not on with he as you do at this but his by from they we say her she or an will my one all would there their what so up out if about who get which go me when make can like time no just him know take people into year your good some could them see other than then now look only come its over think also back after use two how our work first well way even new want because any these give day most us".split(" ");

const MARKS: readonly string[] = [
  ".", ",", ";", ":", "!", "?", "'", "\"", "(", ")", "[", "]", "{", "}", "\\", "-", "–", "—", "…", "*", "&", "@", "#", "%", "+", "=", "<", ">", "~", "^", "`", "|", "$", "£", "€", "¥", "¢", "§", "¶", "†", "‡", "©", "®", "™", "°", "µ", "×", "÷", "±",
];

const PANGRAMS: readonly string[] = ["The quick brown fox jumps over the lazy dog", "Sphinx of black quartz, judge my vow"];

const CLASSICS: readonly string[] = ["HAMBURGEFONSTIV", "hamburgefonstiv", ...PANGRAMS, "AV AT AY LT LY To Tr Ty Va Vo We Yo", "“Quotes” ‘single’ «guillemets» (parens) [brackets]"];

const SENTENCE_LIMIT = 64;
const EXTENDED_LIMIT = 32;

export function proofTexts(chars: ReadonlySet<number>): string[] {
  const has = (c: string) => [...c].every((ch) => chars.has(ch.codePointAt(0)!));
  const run = (from: number, to: number) => {
    let s = "";
    for (let c = from; c <= to; c++) if (chars.has(c)) s += String.fromCodePoint(c);
    return s;
  };
  const texts = CLASSICS.filter((line) => has(line.replaceAll(" ", "")));

  let sentence = "";
  for (const w of WORD_BANK) {
    if (!has(w)) continue;
    const next = sentence ? `${sentence} ${w}` : w;
    if (next.length > SENTENCE_LIMIT) break;
    sentence = next;
  }
  if (sentence && !PANGRAMS.some((line) => texts.includes(line))) texts.push(sentence);

  const upper = run(65, 90);
  if (upper) texts.push(upper);
  const lower = run(97, 122);
  if (lower) texts.push(lower);
  const digits = run(48, 57);
  if (digits) texts.push(digits);

  const marks = MARKS.filter(has).join("");
  if (marks) texts.push(marks);

  let extended = "";
  for (const c of [...chars].sort((a, b) => a - b)) {
    if (extended.length >= EXTENDED_LIMIT) break;
    if (c < 0xc0) continue;
    const ch = String.fromCodePoint(c);
    if (/\p{L}/u.test(ch)) extended += ch;
  }
  if (extended) texts.push(extended);

  return texts;
}

export interface SampleGlyph {
  readonly name: string;
  readonly unicode: number | null;
}

type Kind = "upper" | "lower" | "figure" | "other";

function kindOf(g: SampleGlyph): Kind {
  if (g.unicode === null) return "other";
  const c = String.fromCodePoint(g.unicode);
  if (/\p{Lu}|\p{Lt}/u.test(c)) return "upper";
  if (/\p{Ll}/u.test(c)) return "lower";
  if (/\p{Nd}/u.test(c)) return "figure";
  return "other";
}

const CONTROLS: Readonly<Record<Kind, readonly (readonly [string, string])[]>> = {
  upper: [["H", "O"]],
  lower: [
    ["n", "o"],
    ["H", "O"],
  ],
  figure: [
    ["0", "1"],
    ["H", "O"],
  ],
  other: [
    ["H", "O"],
    ["n", "o"],
  ],
};

function token(g: SampleGlyph): string {
  if (g.unicode !== null) {
    const c = String.fromCodePoint(g.unicode);
    if (!/[\p{M}\p{C}\s/]/u.test(c)) return c;
  }
  return `/${g.name} `;
}

export function spacingTexts(glyph: SampleGlyph, has: (char: string) => boolean): string[] {
  const g = token(glyph);
  const pair = CONTROLS[kindOf(glyph)].find(([a, b]) => has(a) && has(b));
  if (!pair) return [`${g}${g}${g}`];
  const [a, b] = pair;
  return [`${a}${a}${g}${a}${b}${a}${g}${b}${b}`, `${a}${g}${a} ${b}${g}${b}`, `${g}${g}${g}`].map((s) => s.trimEnd());
}

export function parseSaved(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.trim().length > 0) : [];
  } catch {
    return [];
  }
}

export function withSaved(saved: readonly string[], text: string): string[] {
  const t = text.trim();
  if (!t || saved.includes(t)) return [...saved];
  return [t, ...saved].slice(0, 30);
}

export function parseLocal(raw: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  try {
    const value: unknown = JSON.parse(raw);
    if (value === null || typeof value !== "object" || Array.isArray(value)) return out;
    for (const [path, list] of Object.entries(value)) {
      if (Array.isArray(list)) out[path] = list.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
    }
  } catch {
  }
  return out;
}
