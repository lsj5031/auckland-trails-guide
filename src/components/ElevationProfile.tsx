import React, { useState, useMemo, useCallback, useId } from 'react';
import type { ElevationPoint } from '../types';

interface ElevationProfileProps {
  data: ElevationPoint[];
}

interface Point {
  x: number;
  y: number;
  distance: number;
  elevation: number;
}

const WIDTH = 360;
const HEIGHT = 188;
const PAD = { top: 16, right: 10, bottom: 28, left: 38 };
const PLOT_W = WIDTH - PAD.left - PAD.right;
const PLOT_H = HEIGHT - PAD.top - PAD.bottom;

/**
 * Round an elevation range up to readable increments (e.g. 94–128 m becomes
 * 90–130 m with 10 m ticks) while keeping the data itself unaltered. Whole
 * metres are the minimum step: the chart labels metres, not fractions.
 */
function niceScale(min: number, max: number) {
  const range = max - min || 1;
  const rough = range / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const residual = rough / magnitude;
  const step = Math.max(1, magnitude * (residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 5 ? 5 : 10));
  const niceMin = Math.floor(min / step) * step;
  const niceMax = Math.ceil(max / step) * step;
  return {
    min: niceMin,
    max: niceMax,
    step,
    ticks: Math.max(1, Math.round((niceMax - niceMin) / step)),
  };
}

export default function ElevationProfile({ data }: ElevationProfileProps) {
  const [hovered, setHovered] = useState<Point | null>(null);
  const gradientId = useId();

  const { points, pathD, areaD, yMin, yTickStep, yTicks, xMin, xMax, dataMin, dataMax } = useMemo(() => {
    if (!data || data.length === 0) {
      return { points: [], pathD: '', areaD: '', yMin: 0, yTickStep: 1, yTicks: 4, xMin: 0, xMax: 0, dataMin: 0, dataMax: 0 };
    }
    const dataMin = Math.min(...data.map((d) => d.elevation));
    const dataMax = Math.max(...data.map((d) => d.elevation));
    // A trail with no elevation change has no natural range: the line would
    // land on the top edge of a 1m band while the axis counted up from the
    // data value, advertising a rise that does not exist. Give flat data a 4m
    // band around it (clamped at sea level) so the line sits on its own axis
    // value and the ticks stay whole metres.
    const flat = dataMax === dataMin;
    const scale = flat
      ? { min: Math.max(0, Math.round(dataMin) - 2), max: Math.max(0, Math.round(dataMin) - 2) + 4, step: 1, ticks: 4 }
      : niceScale(dataMin, dataMax);
    const yMin = scale.min;
    const yMax = scale.max;
    const yTickStep = scale.step;
    const yTicks = scale.ticks;
    const xMin = data[0].distance;
    const xMax = data[data.length - 1].distance;
    const yRange = yMax - yMin || 1;

    const points: Point[] = data.map((d) => ({
      x: PAD.left + ((d.distance - xMin) / (xMax - xMin || 1)) * PLOT_W,
      y: PAD.top + ((yMax - d.elevation) / yRange) * PLOT_H,
      distance: d.distance,
      elevation: d.elevation,
    }));

    const line = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join('');

    const pathD = line;
    const areaD = `${line}L${points[points.length - 1].x.toFixed(1)},${(PAD.top + PLOT_H).toFixed(1)}L${points[0].x.toFixed(1)},${(PAD.top + PLOT_H).toFixed(1)}Z`;

    return { points, pathD, areaD, yMin, yTickStep, yTicks, xMin, xMax, dataMin, dataMax };
  }, [data]);

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      if (points.length === 0) return;
      const svg = e.currentTarget;
      const rect = svg.getBoundingClientRect();
      // Convert the rendered pointer position back into viewBox units so the
      // chart stays accurate at every responsive width.
      const mouseX = ((e.clientX - rect.left) / (rect.width || 1)) * WIDTH;

      // Find closest point
      let closest = points[0];
      let minDist = Infinity;
      for (const p of points) {
        const d = Math.abs(p.x - mouseX);
        if (d < minDist) {
          minDist = d;
          closest = p;
        }
      }
      setHovered(closest);
    },
    [points],
  );

  const handleMouseLeave = useCallback(() => setHovered(null), []);

  if (!data || data.length === 0) return null;

  // X-axis ticks
  const xTickCount = Math.min(points.length, 5);
  const xTickDenom = Math.max(xTickCount - 1, 1);
  const xTickStep = (xMax - xMin) / xTickDenom || 1;

  return (
    <div className="mt-4 rounded-xl border border-subtle-ash bg-clean-canvas p-4 md:p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-mono text-[8px] uppercase tracking-[0.18em] text-charcoal-accent/80">
            Elevation Profile (m)
          </p>
          <p className="mt-1 font-display text-[22px] leading-none tracking-[-0.02em] text-midnight-ink">
            {xMax.toFixed(1)} <span className="font-sans text-[10px] font-medium tracking-normal text-charcoal-accent">km end to end</span>
          </p>
        </div>
        <div className="flex gap-1.5">
          <span className="rounded-full border border-subtle-ash bg-parchment-base/70 px-2 py-1 font-mono text-[7px] uppercase tracking-[0.1em] text-charcoal-accent/80">
            High {Math.round(dataMax)} m
          </span>
          <span className="rounded-full border border-subtle-ash bg-parchment-base/70 px-2 py-1 font-mono text-[7px] uppercase tracking-[0.1em] text-charcoal-accent/80">
            Low {Math.round(dataMin)} m
          </span>
        </div>
      </div>

      <div className="relative">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="block h-auto w-full select-none"
          role="img"
          aria-label="Elevation profile chart"
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#d95c2b" stopOpacity={0.24} />
              <stop offset="100%" stopColor="#d95c2b" stopOpacity={0.02} />
            </linearGradient>
          </defs>

          {/* Y-axis grid lines + labels */}
          {Array.from({ length: yTicks + 1 }, (_, i) => {
            const y = PAD.top + PLOT_H - (i / yTicks) * PLOT_H;
            const val = Math.round(yMin + i * yTickStep);
            return (
              <g key={`y-${i}`}>
                <line
                  x1={PAD.left}
                  y1={y}
                  x2={WIDTH - PAD.right}
                  y2={y}
                  stroke="#e3dccb"
                  strokeWidth={1}
                />
                <text
                  x={PAD.left - 8}
                  y={y + 3}
                  textAnchor="end"
                  fontSize={8}
                  fontFamily="'IBM Plex Mono', monospace"
                  fill="#6d7565"
                >
                  {val}
                </text>
              </g>
            );
          })}

          {/* X-axis labels */}
          {Array.from({ length: xTickCount }, (_, i) => {
            const val = xMin + i * xTickStep;
            const x = PAD.left + (i / xTickDenom) * PLOT_W;
            return (
              <text
                key={`x-${i}`}
                x={x}
                y={HEIGHT - 7}
                textAnchor="middle"
                fontSize={8}
                fontFamily="'IBM Plex Mono', monospace"
                fill="#6d7565"
              >
                {val.toFixed(1)}km
              </text>
            );
          })}

          {/* Area fill */}
          <path d={areaD} fill={`url(#${gradientId})`} />

          {/* Line */}
          <path d={pathD} fill="none" stroke="#000000" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />

          {/* Data point dots */}
          {points.map((p, i) => (
            <circle
              key={`dot-${i}`}
              cx={p.x}
              cy={p.y}
              r={2}
              fill={hovered && Math.abs(p.x - hovered.x) < 2 ? '#d95c2b' : '#17201a'}
              opacity={hovered && Math.abs(p.x - hovered.x) < 2 ? 1 : 0.22}
            />
          ))}

          {/* Hover crosshair + point */}
          {hovered && (
            <g pointerEvents="none">
              <line
                x1={hovered.x}
                y1={PAD.top}
                x2={hovered.x}
                y2={PAD.top + PLOT_H}
                stroke="#d95c2b"
                strokeWidth={1}
                strokeDasharray="2 4"
                opacity={0.55}
              />
              <circle cx={hovered.x} cy={hovered.y} r={4.5} fill="#fbf9f3" stroke="#d95c2b" strokeWidth={2} />
            </g>
          )}
        </svg>

        {hovered && (
          <div
            className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-[130%] whitespace-nowrap rounded-md border border-charcoal-accent/15 bg-clean-canvas px-2.5 py-1.5 font-mono text-[9px] text-midnight-ink shadow-[0_10px_25px_-16px_rgba(23,32,26,0.6)]"
            style={{
              left: `${(hovered.x / WIDTH) * 100}%`,
              top: `${(hovered.y / HEIGHT) * 100}%`,
            }}
          >
            <span className="font-semibold">{hovered.elevation}m</span>
            <span className="ml-1.5 text-charcoal-accent/70">@ {hovered.distance}km</span>
          </div>
        )}
      </div>
    </div>
  );
}
