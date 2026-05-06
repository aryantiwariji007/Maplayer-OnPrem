"use client";

import type { ColumnProfile } from "@/types";

interface BoxPlotProps {
  col: ColumnProfile;
  color?: string;
}

export default function BoxPlot({ col, color = "#a78bfa" }: BoxPlotProps) {
  const min = parseFloat(col.min_value ?? "0");
  const max = parseFloat(col.max_value ?? "1");
  const mean = col.mean_value ?? (min + max) / 2;
  const median = col.median_value ?? mean;
  const std = col.std_dev ?? 0;

  if (isNaN(min) || isNaN(max) || min === max) return null;

  const q1 = Math.max(min, mean - 0.675 * std);
  const q3 = Math.min(max, mean + 0.675 * std);

  const SVG_W = 280;
  const SVG_H = 64;
  const PAD_L = 40;
  const PAD_R = 40;
  const plotW = SVG_W - PAD_L - PAD_R;
  const midY = SVG_H / 2;
  const boxH = 20;

  const toX = (val: number) =>
    PAD_L + ((val - min) / (max - min)) * plotW;

  const minX = toX(min);
  const q1X = toX(q1);
  const medX = toX(median);
  const q3X = toX(q3);
  const maxX = toX(max);
  const meanX = toX(mean);

  const fmt = (v: number) =>
    Math.abs(v) >= 1000
      ? `${(v / 1000).toFixed(1)}k`
      : Math.abs(v) < 0.01
      ? v.toExponential(1)
      : v.toFixed(2);

  return (
    <svg
      width="100%"
      viewBox={`0 0 ${SVG_W} ${SVG_H}`}
      style={{ overflow: "visible", display: "block" }}
    >
      {/* Whisker lines */}
      <line
        x1={minX}
        y1={midY}
        x2={q1X}
        y2={midY}
        stroke="hsl(220 10% 45%)"
        strokeWidth={1.5}
        strokeDasharray="3 2"
      />
      <line
        x1={q3X}
        y1={midY}
        x2={maxX}
        y2={midY}
        stroke="hsl(220 10% 45%)"
        strokeWidth={1.5}
        strokeDasharray="3 2"
      />

      {/* Min / Max caps */}
      <line
        x1={minX}
        y1={midY - 8}
        x2={minX}
        y2={midY + 8}
        stroke="hsl(220 10% 45%)"
        strokeWidth={1.5}
      />
      <line
        x1={maxX}
        y1={midY - 8}
        x2={maxX}
        y2={midY + 8}
        stroke="hsl(220 10% 45%)"
        strokeWidth={1.5}
      />

      {/* IQR box */}
      <rect
        x={q1X}
        y={midY - boxH / 2}
        width={Math.max(q3X - q1X, 2)}
        height={boxH}
        rx={4}
        fill={`${color}22`}
        stroke={color}
        strokeWidth={1.5}
      />

      {/* Median line */}
      <line
        x1={medX}
        y1={midY - boxH / 2}
        x2={medX}
        y2={midY + boxH / 2}
        stroke={color}
        strokeWidth={2}
      />

      {/* Mean dot */}
      <circle
        cx={meanX}
        cy={midY}
        r={4}
        fill="white"
        stroke={color}
        strokeWidth={1.5}
      />

      {/* Min label */}
      <text
        x={minX}
        y={SVG_H - 2}
        textAnchor="middle"
        fontSize={9}
        fill="hsl(220 10% 42%)"
      >
        {fmt(min)}
      </text>

      {/* Max label */}
      <text
        x={maxX}
        y={SVG_H - 2}
        textAnchor="middle"
        fontSize={9}
        fill="hsl(220 10% 42%)"
      >
        {fmt(max)}
      </text>

      {/* Median label */}
      <text
        x={medX}
        y={midY - boxH / 2 - 4}
        textAnchor="middle"
        fontSize={9}
        fill={color}
        fontWeight="600"
      >
        {fmt(median)}
      </text>
    </svg>
  );
}
