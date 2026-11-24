import { cx } from "../cx";

/*
 * Christmas decor. Every piece carries .xmas, so turning festive touches off removes it with one CSS
 * rule (src/ui/season.css). The geometry is computed once at module load, not per render.
 */

const SPRIG = (() => {
  const P = [
    [6, 36],
    [26, 30],
    [56, 6],
  ] as const;
  const at = (t: number) =>
    [0, 1].map((i) => (1 - t) ** 2 * P[0][i] + 2 * (1 - t) * t * P[1][i] + t * t * P[2][i]);
  const needles: [string[], string[]] = [[], []];
  for (let i = 0; i <= 13; i++) {
    const t = 0.12 + i * 0.066;
    const [x, y] = at(t);
    const [x2, y2] = at(t + 0.01);
    const len = Math.hypot(x2 - x, y2 - y);
    const dx = (x2 - x) / len;
    const dy = (y2 - y) / len;
    const L = 10.5 - t * 5;
    for (const side of [1, -1]) {
      const a = 0.95;
      const ex = x + L * (Math.cos(a) * dx - side * Math.sin(a) * dy);
      const ey = y + L * (Math.cos(a) * dy + side * Math.sin(a) * dx);
      needles[(i + (side > 0 ? 0 : 1)) % 2].push(
        `M${x.toFixed(1)} ${y.toFixed(1)}L${ex.toFixed(1)} ${ey.toFixed(1)}`,
      );
    }
  }
  return {
    stem: `M${P[0].join(",")}Q${P[1].join(",")} ${P[2].join(",")}`,
    a: needles[0].join(""),
    b: needles[1].join(""),
  };
})();

/** A fir sprig with three white berries. */
export function Sprig({ className }: { className?: string }) {
  return (
    <svg
      className={cx("sprig xmas", className)}
      viewBox="0 0 64 44"
      aria-hidden="true"
      focusable="false"
    >
      <path className="stem" d={SPRIG.stem} />
      <path className="needles" d={SPRIG.a} />
      <path className="needles-2" d={SPRIG.b} />
      <circle className="berry" cx="11" cy="38" r="3" />
      <circle className="berry" cx="17" cy="39.5" r="2.6" />
      <circle className="berry" cx="13" cy="33" r="2.3" />
    </svg>
  );
}

const GARLAND = (() => {
  const n = 26;
  const w = 1440;
  const bulbs = Array.from({ length: n }, (_, i) => {
    const x = (i + 0.5) * (w / n);
    const seg = (x % 240) / 240;
    return { x: x.toFixed(1), y: (8 + Math.sin(seg * Math.PI) * 22).toFixed(1), hue: i % 4 };
  });
  const wire = Array.from(
    { length: 7 },
    (_, k) => `M${k * 240} 6Q${k * 240 + 120} 52 ${k * 240 + 240} 6`,
  ).join("");
  return { bulbs, wire };
})();

/** Pastel string lights draped under the header. They twinkle, and hold still under reduced motion. */
export function Garland() {
  return (
    <div className="garland xmas" aria-hidden="true">
      <svg viewBox="0 0 1440 48" preserveAspectRatio="xMidYMin slice" focusable="false">
        <path className="wire" d={GARLAND.wire} />
        {GARLAND.bulbs.map((b, i) => (
          <g key={i} className={`bulb bulb-${b.hue}`} transform={`translate(${b.x} ${b.y})`}>
            <rect x="-2.5" y="-2" width="5" height="5" rx="1" />
            <ellipse cy="9" rx="4.6" ry="6.6" />
          </g>
        ))}
      </svg>
    </div>
  );
}
