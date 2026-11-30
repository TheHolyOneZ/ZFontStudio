import { suggestVertical, USE_TYPO_METRICS, VERTICAL_KEYS, verticalProblems, type InfoRecord, type PlistDict, type PlistValue, type StudioApi, type VerticalExtents } from "../../core/api.ts";
import { Button } from "../../ui/Button.tsx";
import { NumberField } from "../../ui/Field.tsx";
import { readNumber, withNumber } from "./fields.ts";

const bitsOf = (fields: PlistDict | undefined) => {
  const v = fields?.openTypeOS2Selection;
  return v?.t === "array" ? v.v.flatMap((b) => (b.t === "integer" ? [b.v] : [])) : [];
};

function withTypoFlag(fields: PlistDict, on: boolean): PlistDict {
  const bits = bitsOf(fields).filter((b) => b !== USE_TYPO_METRICS);
  const next = on ? [...bits, USE_TYPO_METRICS] : bits;
  const { openTypeOS2Selection: _, ...rest } = fields;
  return next.length === 0 ? rest : { ...fields, openTypeOS2Selection: { t: "array", v: next.map((v): PlistValue => ({ t: "integer", v })) } };
}

interface Extents {
  readonly all: VerticalExtents;
  readonly letters: VerticalExtents;
  readonly top: string;
  readonly bottom: string;
}

function measure(api: StudioApi, sources: readonly string[]): Extents {
  let all = { yMin: 0, yMax: 0 };
  let letters = { yMin: 0, yMax: 0 };
  let top = "";
  let bottom = "";
  for (const s of sources) {
    const layer = api.glyphs.defaultLayer(s);
    if (!layer) continue;
    for (const row of api.glyphs.ordered(s, layer)) {
      const b = api.glyphs.bounds(s, layer, row.name);
      if (!b) continue;
      if (b.yMax > all.yMax) top = row.name;
      if (b.yMin < all.yMin) bottom = row.name;
      all = { yMin: Math.min(all.yMin, b.yMin), yMax: Math.max(all.yMax, b.yMax) };
      if (row.unicode !== null && row.unicode < 0x250 && /\p{L}/u.test(String.fromCodePoint(row.unicode))) {
        const plain = String.fromCodePoint(row.unicode).normalize("NFD").length === 1;
        if (plain) letters = { yMin: Math.min(letters.yMin, b.yMin), yMax: Math.max(letters.yMax, b.yMax) };
      }
    }
  }
  return { all, letters, top, bottom };
}

export function VerticalMetricsInfo({ api, sources }: { api: StudioApi; sources: readonly string[] }) {
  const infos = sources.map((s) => api.document.get<InfoRecord>(api.keys.info(s))?.fields ?? {});
  const fields = infos[0] ?? {};
  const label = (key: string) => api.t(`fontinfo.${key}` as Parameters<StudioApi["t"]>[0]);
  const useTypo = bitsOf(fields).includes(USE_TYPO_METRICS);
  const extents = measure(api, sources);
  const values = Object.fromEntries(VERTICAL_KEYS.map((k) => [k, readNumber(fields, k)])) as { [K in (typeof VERTICAL_KEYS)[number]]: number | null };
  const problems = verticalProblems(values, useTypo, extents.all);
  const unset = VERTICAL_KEYS.every((k) => values[k] === null);
  const writeAll = (name: string, change: (f: PlistDict) => PlistDict) =>
    api.transact({ key: "edit.fontInfo", vars: { field: name } }, (tx) => {
      for (const s of sources) {
        const key = api.keys.info(s);
        tx.set(key, { kind: "info", fields: change(tx.get<InfoRecord>(key)?.fields ?? {}) });
      }
    });
  const fill = () => {
    const metrics = sources.map((s) => api.glyphs.metrics(s));
    const upm = metrics[0]?.unitsPerEm ?? 1000;
    const m = suggestVertical(upm, Math.max(...metrics.map((x) => x.ascender)), Math.min(...metrics.map((x) => x.descender)), extents.all, extents.letters);
    writeAll(api.t("fontinfo.vertical"), (f) => withTypoFlag(VERTICAL_KEYS.reduce((acc, key) => withNumber(acc, { key, kind: "integer" }, m[key]), f), true));
  };
  const field = (key: (typeof VERTICAL_KEYS)[number]) => (
    <NumberField key={key} label={label(key)} value={values[key]} onCommit={(n) => writeAll(label(key), (f) => withNumber(f, { key, kind: "integer" }, Math.round(n)))} onClear={() => writeAll(label(key), (f) => withNumber(f, { key, kind: "integer" }, null))} />
  );
  return (
    <section className="fi-section" aria-labelledby="fi-vertical">
      <div className="fi-heading-row">
        <h2 id="fi-vertical" className="fi-heading">
          {api.t("fontinfo.vertical")}
        </h2>
        <Button onClick={fill}>{api.t("fontinfo.verticalFill")}</Button>
      </div>
      <p className="fi-note">{api.t("fontinfo.verticalNote")}</p>
      <div className="fi-vertical">
        {VERTICAL_KEYS.slice(0, 3).map(field)}
        {VERTICAL_KEYS.slice(3, 6).map(field)}
        {VERTICAL_KEYS.slice(6).map(field)}
      </div>
      <label className="fi-check fi-check-start">
        <input type="checkbox" checked={useTypo} onChange={(e) => writeAll(api.t("fontinfo.useTypo"), (f) => withTypoFlag(f, e.target.checked))} />
        {api.t("fontinfo.useTypo")}
      </label>
      <p className="fi-note">{api.t("fontinfo.extents", { max: Math.ceil(extents.all.yMax), top: extents.top || "–", min: Math.floor(extents.all.yMin), bottom: extents.bottom || "–" })}</p>
      {unset && <p className="fi-note">{api.t("fontinfo.verticalUnset")}</p>}
      {problems.map((p) => (
        <p key={p} className="fi-warning">
          {api.t(`fontinfo.verticalProblem.${p}`, { top: extents.top, bottom: extents.bottom })}
        </p>
      ))}
    </section>
  );
}
