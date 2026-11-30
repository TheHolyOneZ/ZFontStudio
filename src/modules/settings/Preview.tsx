import { useId } from "react";
import { deriveTokens, type Preset, type PresetCustom } from "../../core/api.ts";

export function AppPreview({ preset, custom, split }: { preset: Preset; custom?: PresetCustom; split?: { preset: Preset; custom?: PresetCustom } }) {
  const clip = useId();
  return (
    <svg className="st-preview" viewBox="0 0 132 84" aria-hidden="true">
      <defs>
        <clipPath id={clip}>
          <polygon points="0,0 132,0 0,84" />
        </clipPath>
      </defs>
      {split && <Mock preset={split.preset} custom={split.custom} />}
      <g clipPath={split ? `url(#${clip})` : undefined}>
        <Mock preset={preset} custom={custom} />
      </g>
    </svg>
  );
}

function Mock({ preset, custom }: { preset: Preset; custom?: PresetCustom }) {
  const t = deriveTokens(preset, custom);
  return (
    <g>
      <rect width={132} height={84} fill={t.canvas} />
      <rect width={132} height={9} fill={t.panel} />
      <rect y={9} width={12} height={75} fill={t.panel} />
      <rect x={104} y={9} width={28} height={75} fill={t.panel} />
      <line x1={0} x2={132} y1={9.5} y2={9.5} stroke={t.line} />
      <line x1={12.5} x2={12.5} y1={9} y2={84} stroke={t.line} />
      <line x1={103.5} x2={103.5} y1={9} y2={84} stroke={t.line} />
      <rect x={3} y={13} width={6} height={6} rx={1.5} fill={t.accent} opacity={0.35} />
      <rect x={3} y={22} width={6} height={1.2} fill={t.text} opacity={0.4} />
      <rect x={108} y={14} width={18} height={1.6} rx={0.8} fill={t.text} opacity={0.55} />
      <rect x={108} y={19} width={14} height={1.2} rx={0.6} fill={t.text} opacity={0.3} />
      <rect x={108} y={23} width={16} height={1.2} rx={0.6} fill={t.text} opacity={0.3} />
      <line x1={18} x2={98} y1={66.5} y2={66.5} stroke={t.line} />
      <path d="M44 66 C44 40 52 30 62 30 C72 30 78 40 78 50 L78 66 M50 66 L50 52 C50 44 56 40 62 40 C68 40 72 44 72 50 L72 66" fill="none" stroke={t.text} strokeWidth={1.1} />
      <rect x={60.5} y={28.5} width={3} height={3} fill={t.accent} />
      <rect x={42.5} y={64.5} width={3} height={3} fill={t.canvas} stroke={t.text} strokeWidth={0.6} />
      <rect x={76.5} y={64.5} width={3} height={3} fill={t.canvas} stroke={t.text} strokeWidth={0.6} />
    </g>
  );
}
