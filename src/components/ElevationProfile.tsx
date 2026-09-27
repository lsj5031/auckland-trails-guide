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

const WIDTH = 280;
const HEIGHT = 110;
const PAD = { top: 10, right: 10, bottom: 30, left: 40 };
const PLOT_W = WIDTH - PAD.left - PAD.right;
const PLOT_H = HEIGHT - PAD.top - PAD.bottom;

export default function ElevationProfile({ data }: ElevationProfileProps) {
  const [hovered, setHovered] = useState<Point | null>(null);
  const gradientId = useId();

  const { points, pathD, areaD, yMin, yMax, xMin, xMax } = useMemo(() => {
    if (!data || data.length === 0) {
      return { points: [], pathD: '', areaD: '', yMin: 0, yMax: 0, xMin: 0, xMax: 0 };
    }
    const dataMin = Math.min(...data.map((d) => d.elevation));
    const dataMax = Math.max(...data.map((d) => d.elevation));
    // A trail with no elevation change has no natural range: the line would
    // land on the top edge of a 1m band while the axis counted up from the
    // data value, advertising a rise that does not exist. Give flat data a 4m
    // band around it (clamped at sea level) so the line sits on its own axis
    // value and the ticks stay whole metres.
    const flat = dataMax === dataMin;
    const yMin = flat ? Math.max(0, Math.round(dataMin) - 2) : dataMin;
    const yMax = flat ? yMin + 4 : dataMax;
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

    return { points, pathD, areaD, yMin, yMax, xMin, xMax };
  }, [data]);

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      if (points.length === 0) return;
      const svg = e.currentTarget;
      const rect = svg.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;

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

  // Y-axis ticks
  const yTicks = 4;
  const yTickStep = (yMax - yMin) / yTicks || 1;

  // X-axis ticks
  const xTickCount = Math.min(points.length, 5);
  const xTickDenom = Math.max(xTickCount - 1, 1);
  const xTickStep = (xMax - xMin) / xTickDenom || 1;

  return (
    <div className="h-40 w-full mt-4 bg-clean-canvas rounded-[4px] p-4 border border-subtle-ash">
      <div className="flex justify-between items-end mb-2">
        <p className="text-[12px] font-bold text-midnight-ink uppercase tracking-wider opacity-80">
          Elevation Profile (m)
        </p>
      </div>
      <div className="relative" style={{ width: WIDTH, height: HEIGHT }}>
        <svg
          width={WIDTH}
          height={HEIGHT}
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
          className="select-none"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#e2e2e7" stopOpacity={0.6} />
              <stop offset="95%" stopColor="#e2e2e7" stopOpacity={0.1} />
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
                  stroke="#e2e2e7"
                  strokeWidth={1}
                />
                <text
                  x={PAD.left - 6}
                  y={y + 3}
                  textAnchor="end"
                  fontSize={10}
                  fill="#27262b"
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
                y={HEIGHT - 6}
                textAnchor="middle"
                fontSize={10}
                fill="#27262b"
              >
                {val.toFixed(1)}km
              </text>
            );
          })}

          {/* Area fill */}
          <path d={areaD} fill={`url(#${gradientId})`} />

          {/* Line */}
          <path d={pathD} fill="none" stroke="#000000" strokeWidth={2} strokeLinejoin="round" />

          {/* Hovered point */
          hovered && (
            <>
              <circle cx={hovered.x} cy={hovered.y} r={4} fill="#000000" />
              <circle
                cx={hovered.x}
                cy={hovered.y}
                r={6}
                fill="none"
                stroke="#000000"
                strokeWidth={1}
                opacity={0.3}
              />
            </>
          )}

          {/* Data point dots — only on hover on nearest, but show all subtly */
          points.map((p, i) => (
            <circle
              key={`dot-${i}`}
              cx={p.x}
              cy={p.y}
              r={2}
              fill="#000000"
              opacity={hovered && Math.abs(p.x - hovered.x) < 2 ? 1 : 0.2}
            />
          ))}
        </svg>

        {/* Tooltip */}{
          hovered && (
            <div
              className="absolute pointer-events-none bg-clean-canvas border border-charcoal-accent rounded-[4px] px-2 py-1 text-[12px] text-midnight-ink font-bold shadow-none z-10"
              style={{
                left: Math.min(hovered.x - 30, WIDTH - 80),
                top: Math.max(hovered.y - 36, 0),
              }}
            >
              {hovered.elevation}m
              <span className="font-normal opacity-80 ml-1">
                @ {hovered.distance}km
              </span>
            </div>
          )
        }
      </div>
    </div>
  );
}
