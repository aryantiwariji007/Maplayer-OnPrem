"use client";

import { useState } from "react";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  ScatterChart,
  Scatter,
  PieChart,
  Pie,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
  Legend,
} from "recharts";
import { BarChart2, TrendingUp, Crosshair, PieChart as PieIcon } from "lucide-react";
import type { QueryResult } from "@/types";

type ChartType = "bar" | "line" | "scatter" | "pie";

const COLORS = [
  "#a78bfa", "#60a5fa", "#4ade80", "#fb923c",
  "#f472b6", "#34d399", "#fbbf24", "#38bdf8",
];

const TOOLTIP_STYLE = {
  contentStyle: {
    background: "hsl(220 15% 8%)",
    border: "1px solid hsl(220 15% 18%)",
    borderRadius: 8,
    color: "hsl(220 20% 90%)",
    fontSize: 12,
  },
};

const AXIS_PROPS = {
  tick: { fill: "hsl(220 10% 50%)", fontSize: 11 },
  axisLine: false as const,
  tickLine: false as const,
};

function isNumericCol(col: string, rows: Record<string, unknown>[]): boolean {
  return rows
    .slice(0, 15)
    .filter((r) => r[col] !== null && r[col] !== "")
    .some((r) => !isNaN(Number(r[col])));
}

function isDateCol(col: string, rows: Record<string, unknown>[]): boolean {
  const s = String(rows[0]?.[col] ?? "");
  return /\d{4}-\d{2}|\d{2}\/\d{2}\/\d{4}|\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/i.test(s);
}

function detectChartType(
  columns: string[],
  rows: Record<string, unknown>[]
): ChartType {
  if (!columns.length || !rows.length) return "bar";

  const numericCols = columns.filter((c) => isNumericCol(c, rows));
  const dateCols = columns.filter((c) => isDateCol(c, rows));

  if (dateCols.length >= 1 && numericCols.length >= 1) return "line";
  if (numericCols.length >= 2 && columns.length === 2) return "scatter";

  const labelCol = columns.find((c) => !numericCols.includes(c)) ?? columns[0];
  const uniqueCount = new Set(rows.map((r) => r[labelCol])).size;
  if (uniqueCount <= 6 && numericCols.length >= 1) return "pie";

  return "bar";
}

export default function SmartChart({ result }: { result: QueryResult }) {
  const { columns, rows } = result;

  const [chartType, setChartType] = useState<ChartType>(() =>
    detectChartType(columns, rows)
  );

  if (!rows?.length || columns.length < 2) return null;

  const numericCols = columns.filter((c) => isNumericCol(c, rows));
  const labelCol = columns.find((c) => !numericCols.includes(c)) ?? columns[0];
  const valueCol = numericCols[0] ?? columns[1];
  const value2Col = numericCols[1];

  const data = rows.slice(0, 30).map((row) => ({
    name: String(row[labelCol] ?? ""),
    value: Number(row[valueCol]),
    ...(value2Col ? { value2: Number(row[value2Col]) } : {}),
  }));

  const CHART_BUTTONS: { type: ChartType; icon: React.ReactNode; label: string }[] = [
    { type: "bar", icon: <BarChart2 size={12} />, label: "Bar" },
    { type: "line", icon: <TrendingUp size={12} />, label: "Line" },
    { type: "scatter", icon: <Crosshair size={12} />, label: "Scatter" },
    { type: "pie", icon: <PieIcon size={12} />, label: "Pie" },
  ];

  const renderChart = () => {
    switch (chartType) {
      case "line":
        return (
          <LineChart data={data}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(220 15% 16%)" vertical={false} />
            <XAxis dataKey="name" {...AXIS_PROPS} interval="preserveStartEnd" />
            <YAxis {...AXIS_PROPS} />
            <Tooltip {...TOOLTIP_STYLE} />
            <Line
              type="monotone"
              dataKey="value"
              name={valueCol}
              stroke="#a78bfa"
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 0 }}
            />
            {value2Col && (
              <Line
                type="monotone"
                dataKey="value2"
                name={value2Col}
                stroke="#60a5fa"
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 0 }}
              />
            )}
          </LineChart>
        );

      case "scatter":
        return (
          <ScatterChart margin={{ top: 5, right: 5, bottom: 5, left: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(220 15% 16%)" />
            <XAxis
              dataKey="value"
              name={valueCol}
              type="number"
              {...AXIS_PROPS}
            />
            <YAxis
              dataKey="value2"
              name={value2Col ?? "y"}
              type="number"
              {...AXIS_PROPS}
            />
            <Tooltip
              {...TOOLTIP_STYLE}
              cursor={{ strokeDasharray: "3 3", stroke: "hsl(220 15% 28%)" }}
            />
            <Scatter
              data={data.map((d) => ({ value: d.value, value2: d.value2 }))}
              fill="#a78bfa"
              fillOpacity={0.75}
            />
          </ScatterChart>
        );

      case "pie":
        return (
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              outerRadius={90}
              innerRadius={40}
              paddingAngle={2}
            >
              {data.map((_, i) => (
                <Cell key={i} fill={COLORS[i % COLORS.length]} />
              ))}
            </Pie>
            <Tooltip {...TOOLTIP_STYLE} />
            <Legend
              iconType="circle"
              iconSize={8}
              wrapperStyle={{ fontSize: 11, color: "hsl(220 10% 55%)" }}
            />
          </PieChart>
        );

      default:
        return (
          <BarChart data={data} barSize={20}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(220 15% 16%)" vertical={false} />
            <XAxis dataKey="name" {...AXIS_PROPS} />
            <YAxis {...AXIS_PROPS} />
            <Tooltip {...TOOLTIP_STYLE} />
            <Bar dataKey="value" radius={[6, 6, 0, 0]}>
              {data.map((_, i) => (
                <Cell key={i} fill={COLORS[i % COLORS.length]} />
              ))}
            </Bar>
          </BarChart>
        );
    }
  };

  return (
    <div style={{ marginTop: 20 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 12,
        }}
      >
        <p
          style={{
            fontSize: 12,
            fontWeight: 600,
            color: "hsl(220 10% 55%)",
            textTransform: "uppercase",
            letterSpacing: "0.5px",
          }}
        >
          Data Visualization
        </p>
        <div style={{ display: "flex", gap: 4 }}>
          {CHART_BUTTONS.map(({ type, icon, label }) => (
            <button
              key={type}
              onClick={() => setChartType(type)}
              title={`Switch to ${label} chart`}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 5,
                padding: "4px 10px",
                borderRadius: 6,
                border:
                  chartType === type
                    ? "1px solid rgba(167,139,250,0.4)"
                    : "1px solid hsl(220 15% 20%)",
                background:
                  chartType === type
                    ? "rgba(167,139,250,0.12)"
                    : "hsl(220 15% 10%)",
                color:
                  chartType === type ? "#a78bfa" : "hsl(220 10% 50%)",
                cursor: "pointer",
                fontSize: 11,
                fontWeight: 600,
                transition: "all 0.1s",
              }}
            >
              {icon}
              {label}
            </button>
          ))}
        </div>
      </div>
      <ResponsiveContainer width="100%" height={250}>
        {renderChart()}
      </ResponsiveContainer>
    </div>
  );
}
