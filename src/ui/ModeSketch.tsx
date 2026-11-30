import "./modeSketch.css";

export function ModeSketch({ kind }: { kind: "designer" | "beginner" }) {
  return (
    <svg className="zs-sketch" viewBox="0 0 160 92" aria-hidden="true">
      <rect x={0.5} y={0.5} width={159} height={91} rx={6} className="zs-sketch-frame" />
      {kind === "beginner" ? (
        <>
          <line x1={30} x2={30} y1={1} y2={91} className="zs-sketch-line" />
          {[12, 32, 52].map((y) => (
            <g key={y}>
              <rect x={9} y={y} width={12} height={10} rx={2.5} className="zs-sketch-soft" />
              <rect x={8} y={y + 13} width={14} height={1.6} rx={0.8} className="zs-sketch-ink" />
            </g>
          ))}
          <line x1={112} x2={112} y1={1} y2={91} className="zs-sketch-line" />
          {[14, 28, 42, 56].map((y, i) => (
            <g key={y}>
              <circle cx={122} cy={y + 2} r={3.2} className={i < 2 ? "zs-sketch-accent" : "zs-sketch-ring"} />
              <rect x={129} y={y + 1} width={22} height={2} rx={1} className="zs-sketch-ink" />
            </g>
          ))}
          <path d="M56 70 C56 44 64 34 71 34 C78 34 84 44 84 56 L84 70" className="zs-sketch-glyph" />
        </>
      ) : (
        <>
          <line x1={14} x2={14} y1={1} y2={91} className="zs-sketch-line" />
          {[8, 18, 28, 38, 48].map((y) => (
            <rect key={y} x={4} y={y} width={6} height={6} rx={1.5} className="zs-sketch-soft" />
          ))}
          <line x1={46} x2={46} y1={1} y2={91} className="zs-sketch-line" />
          {[8, 14, 20, 26, 32, 38, 44, 50, 56, 62].map((y) => (
            <rect key={y} x={19} y={y} width={22} height={1.6} rx={0.8} className="zs-sketch-ink" />
          ))}
          <line x1={122} x2={122} y1={1} y2={91} className="zs-sketch-line" />
          {[8, 14, 22, 28, 36, 42, 50].map((y) => (
            <rect key={y} x={127} y={y} width={26} height={1.6} rx={0.8} className="zs-sketch-ink" />
          ))}
          <line x1={52} x2={116} y1={72} y2={72} className="zs-sketch-line" />
          <path d="M66 72 C66 42 76 30 84 30 C92 30 100 42 100 56 L100 72" className="zs-sketch-glyph" />
          <rect x={82} y={28} width={4} height={4} className="zs-sketch-node-accent" />
          <rect x={64} y={70} width={4} height={4} className="zs-sketch-node" />
          <rect x={98} y={70} width={4} height={4} className="zs-sketch-node" />
          <line x1={72} x2={96} y1={30} y2={30} className="zs-sketch-handle" />
        </>
      )}
    </svg>
  );
}
