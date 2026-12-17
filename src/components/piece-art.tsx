import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Hand-drawn product illustrations keyed by ProductDesign.imageKey.
 * Local SVG keeps the catalogue crisp offline and avoids stock-photo clutter.
 */

const TONES: Record<string, { bg: string; fg: string; accent: string }> = {
  ring: { bg: "linear-gradient(140deg,#f9eedd 0%,#eed8c3 100%)", fg: "#6c1f2c", accent: "#b38a4a" },
  necklace: { bg: "linear-gradient(140deg,#f7edd9 0%,#e8d3ae 100%)", fg: "#4c131e", accent: "#b38a4a" },
  earring: { bg: "linear-gradient(140deg,#f8f0e1 0%,#ecdcc5 100%)", fg: "#6c1f2c", accent: "#8a6832" },
  bangle: { bg: "linear-gradient(140deg,#f5ebd8 0%,#e7d0aa 100%)", fg: "#591a25", accent: "#b38a4a" },
  mangalsutra: { bg: "linear-gradient(140deg,#efe7de 0%,#dccfc3 100%)", fg: "#26161a", accent: "#b38a4a" },
  pendant: { bg: "linear-gradient(140deg,#eef0e3 0%,#d9e0cc 100%)", fg: "#2e4a3b", accent: "#b38a4a" },
  chain: { bg: "linear-gradient(140deg,#f7efe0 0%,#e9d8bc 100%)", fg: "#4a3922", accent: "#b38a4a" },
  silver: { bg: "linear-gradient(140deg,#eef1f2 0%,#d7dde1 100%)", fg: "#3a5061", accent: "#b38a4a" },
};

const WHITE = "rgba(255,251,243,0.85)";

function Sparkle({ x, y, s = 4, color }: { x: number; y: number; s?: number; color: string }) {
  return (
    <g stroke={color} strokeWidth="1.5">
      <path d={`M${x} ${y - s} V${y + s} M${x - s} ${y} H${x + s}`} />
    </g>
  );
}

const ART: Record<string, (accent: string) => ReactNode> = {
  ring: (accent) => (
    <>
      <ellipse cx="60" cy="75" rx="23" ry="21" strokeWidth="4.4" />
      <ellipse cx="60" cy="75" rx="17.5" ry="15.5" strokeWidth="1.4" opacity="0.5" />
      <path d="M45 62 Q52 54 60 62 Q68 54 75 62" strokeWidth="2" />
      <path d="M60 20 L75 38 L60 60 L45 38 Z" fill={accent} fillOpacity="0.9" strokeWidth="1.8" />
      <path d={`M45 38 H75 M60 20 V60 M51 29 L45 38 M69 29 L75 38 M52 38 L60 60 L68 38`} stroke={WHITE} strokeWidth="1.2" />
      <Sparkle x={98} y={28} s={4} color={accent} />
      <Sparkle x={22} y={42} s={3} color={accent} />
    </>
  ),
  necklace: (accent) => (
    <>
      <path d="M29 22 C31 52, 43 69, 60 72 C77 69, 89 52, 91 22" strokeWidth="4.2" />
      <path d="M36 24 C39 47, 48 60, 60 63 C72 60, 81 47, 84 24" strokeWidth="1.4" opacity="0.5" />
      {[
        [30.5, 32],
        [33, 43],
        [38, 54],
        [46, 63],
        [53.5, 69],
        [89.5, 32],
        [87, 43],
        [82, 54],
        [74, 63],
        [66.5, 69],
      ].map(([cx, cy], i) => (
        <circle key={i} cx={cx} cy={cy} r="2.3" fill={accent} stroke="none" />
      ))}
      <path d="M60 72 V82" strokeWidth="1.6" />
      <circle cx="60" cy="93" r="9.5" fill={accent} fillOpacity="0.9" strokeWidth="1.7" />
      <path d={`M60 86 V100 M54 93 H66`} stroke={WHITE} strokeWidth="1.1" />
      <circle cx="60" cy="107" r="2.6" fill={accent} stroke="none" />
      <Sparkle x={98} y={46} s={3.5} color={accent} />
      <Sparkle x={20} y={60} s={3} color={accent} />
    </>
  ),
  earring: (accent) => {
    const Single = ({ tx }: { tx: number }) => (
      <g transform={`translate(${tx} 0)`}>
        <circle cx="40" cy="30" r="5.5" fill={accent} fillOpacity="0.9" strokeWidth="1.6" />
        <path d="M36 40 V46 M44 40 V46" strokeWidth="1.6" />
        <path d="M27 58 Q30 46 40 46 Q50 46 53 58 Z" fill="rgba(255,255,255,0.3)" strokeWidth="2.2" />
        <path d="M25 58 Q40 66 55 58" strokeWidth="3" />
        <path d="M40 47 V57 M33 50 Q32 55 31 58 M47 50 Q48 55 49 58" strokeWidth="1.1" opacity="0.6" />
        {[27, 32, 37, 42, 47, 52].map((x, i) => (
          <g key={i}>
            <path d={`M${x} ${59 + Math.abs(3 - i) * -0.8 + 3} v4.5`} strokeWidth="1.3" />
            <circle cx={x} cy={72 - Math.abs(3 - i) * 1.4 + 3} r="1.9" fill={accent} stroke="none" />
          </g>
        ))}
      </g>
    );
    return (
      <>
        <Single tx={-4} />
        <Single tx={48} />
        <Sparkle x={60} y={24} s={4} color={accent} />
      </>
    );
  },
  bangle: (accent) => (
    <>
      <circle cx="60" cy="60" r="33" strokeWidth="7.5" />
      <circle cx="60" cy="60" r="26.5" strokeWidth="1.3" opacity="0.45" />
      <circle cx="60" cy="60" r="39.5" strokeWidth="1.3" opacity="0.45" />
      {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => (
        <g key={deg} transform={`rotate(${deg} 60 60)`}>
          <path d="M60 23 l3.4 4.6 l-3.4 4.6 l-3.4 -4.6 z" fill={accent} stroke="none" />
        </g>
      ))}
      <Sparkle x={99} y={24} s={4} color={accent} />
      <Sparkle x={20} y={92} s={3} color={accent} />
    </>
  ),
  mangalsutra: (accent) => (
    <>
      <path d="M27 20 C33 48, 45 65, 60 71 C75 65, 87 48, 93 20" strokeWidth="1.4" opacity="0.5" />
      <path
        d="M27 20 C33 48, 45 65, 60 71 C75 65, 87 48, 93 20"
        strokeWidth="4.6"
        strokeLinecap="round"
        strokeDasharray="0.1 7.6"
      />
      <path d="M60 71 V79" strokeWidth="1.8" />
      {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
        <g key={deg} transform={`rotate(${deg} 60 92)`}>
          <path d="M60 76.5 V80" stroke={accent} strokeWidth="1.8" />
        </g>
      ))}
      <circle cx="60" cy="92" r="11" strokeWidth="2.1" fill="rgba(255,255,255,0.4)" />
      <path d="M60 85 L67 92 L60 99 L53 92 Z" fill={accent} fillOpacity="0.95" strokeWidth="1.2" />
      <path d={`M60 85 V99 M53 92 H67`} stroke={WHITE} strokeWidth="1" />
      <Sparkle x={96} y={40} s={3.5} color={accent} />
      <Sparkle x={22} y={54} s={3} color={accent} />
    </>
  ),
  pendant: (accent) => (
    <>
      <path d="M31 17 C35 40, 47 53, 60 58 C73 53, 85 40, 89 17" strokeWidth="3.4" />
      <path d="M36 18 C40 36, 49 46, 60 50.5 C71 46, 80 36, 84 18" strokeWidth="1.2" opacity="0.5" />
      <path d="M60 58 L60 63" strokeWidth="1.8" />
      <path d="M47 64 H73 L77 72 V88 L72 96 H48 L43 88 V72 Z" strokeWidth="2.4" fill="rgba(255,255,255,0.35)" />
      <path d="M52 72 H68 L72 78 V86 L68 91 H52 L48 86 V78 Z" fill={accent} fillOpacity="0.92" stroke="none" />
      <path d={`M52 72 L48 78 M68 72 L72 78 M48 86 L52 91 M72 86 L68 91`} stroke={WHITE} strokeWidth="1.1" />
      <Sparkle x={96} y={36} s={3.8} color={accent} />
      <Sparkle x={22} y={58} s={3} color={accent} />
    </>
  ),
  chain: (accent) => (
    <>
      <path d="M17 38 C36 18, 48 58, 66 38 C80 24, 90 32, 101 27" strokeWidth="4.4" />
      <path d="M17 54 C36 34, 48 74, 66 54 C80 40, 90 48, 101 43" strokeWidth="4.4" opacity="0.72" />
      <path d="M17 70 C36 50, 48 90, 66 70 C80 56, 90 64, 101 59" strokeWidth="4.4" opacity="0.48" />
      <path
        d="M17 38 C36 18, 48 58, 66 38 C80 24, 90 32, 101 27"
        stroke={WHITE}
        strokeWidth="1"
        opacity="0.7"
        transform="translate(0 1.2)"
      />
      <rect x="99" y="24" width="11" height="42" rx="5.5" fill="none" stroke={accent} strokeWidth="2.4" />
      <circle cx="14" cy="54" r="6" strokeWidth="2.4" />
      <circle cx="14" cy="54" r="2" fill={accent} stroke="none" />
      <Sparkle x={78} y={92} s={3.6} color={accent} />
      <Sparkle x={32} y={92} s={2.8} color={accent} />
    </>
  ),
  silver: (accent) => (
    <>
      <path d="M60 24 C69 37 71 45 63 56 C58 50 53 42 60 24 Z" fill={accent} fillOpacity="0.9" strokeWidth="1.6" />
      <path d="M60 34 C64 41 64 46 62 51" stroke={WHITE} strokeWidth="1.2" />
      <path d="M22 63 Q60 82 98 63 Q92 86 60 89 Q28 86 22 63 Z" fill="rgba(255,255,255,0.35)" strokeWidth="2.4" />
      <path d="M22 63 Q60 53 98 63" strokeWidth="2.6" />
      <path d="M34 72 Q60 84 86 72" strokeWidth="1.2" opacity="0.55" />
      <path d="M50 63 Q60 68 70 63" strokeWidth="1.4" />
      <path d="M44 93 H76 M48 98 H72" strokeWidth="2.4" />
      <circle cx="36" cy="56" r="2" fill={accent} stroke="none" />
      <circle cx="84" cy="56" r="2" fill={accent} stroke="none" />
      <Sparkle x={96} y={32} s={3.6} color={accent} />
      <Sparkle x={24} y={40} s={3} color={accent} />
    </>
  ),
};

export function pieceTone(imageKey?: string | null) {
  return TONES[imageKey ?? "ring"] ?? TONES.ring!;
}

export function PieceArt({
  imageKey,
  className,
  rounded = "rounded-xl",
}: {
  imageKey?: string | null;
  className?: string;
  rounded?: string;
}) {
  const key = imageKey && ART[imageKey] ? imageKey : "ring";
  const tone = pieceTone(key);
  const draw = ART[key]!;
  return (
    <div
      className={cn("relative grid shrink-0 place-items-center overflow-hidden", rounded, className)}
      style={{ background: tone.bg, color: tone.fg }}
      aria-hidden="true"
    >
      <div
        className="pointer-events-none absolute inset-0"
        style={{ background: "radial-gradient(circle at 28% 18%, rgba(255,255,255,0.55), transparent 58%)" }}
      />
      <div
        className="pointer-events-none absolute inset-0 opacity-40"
        style={{ background: "radial-gradient(circle at 80% 95%, rgba(90,40,20,0.16), transparent 55%)" }}
      />
      <svg
        viewBox="0 0 120 120"
        className="relative h-[86%] w-[86%]"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {draw(tone.accent)}
      </svg>
    </div>
  );
}
