import { placeOn } from "./values.ts";

interface Stop {
  readonly value: number;
  readonly name: string;
}

export function AxisLine({ stops, next, ends, labels }: { stops: readonly Stop[]; next: Stop | null; ends: readonly number[]; labels?: boolean }) {
  const values = [...ends, ...stops.map((s) => s.value), ...(next ? [next.value] : [])];
  if (values.length === 0) return null;
  const style = (value: number) => ({ transform: `translateX(${placeOn(value, values) * 100}%)` });
  return (
    <div className={labels ? "ms-line ms-line-labels" : "ms-line"} aria-hidden="true">
      {stops.map((s, i) => (
        <span key={i} className="ms-stop" style={style(s.value)}>
          <i title={s.name} />
          {labels && <b data-side={next && s.value > next.value ? "end" : "start"}>{s.name}</b>}
        </span>
      ))}
      {next && (
        <span className="ms-stop ms-stop-next" style={style(next.value)}>
          <i title={next.name} />
          {labels && <b data-side={stops.some((s) => s.value > next.value) ? "start" : "end"}>{next.name}</b>}
        </span>
      )}
    </div>
  );
}
