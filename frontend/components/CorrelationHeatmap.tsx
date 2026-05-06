"use client";

import { useQuery } from "@tanstack/react-query";
import { analyticsApi } from "@/lib/api";
import { Loader2 } from "lucide-react";

interface CorrelationResponse {
  columns: string[];
  matrix: (number | null)[][];
}

function corrColor(r: number | null): string {
  if (r === null) return "hsl(220 15% 12%)";
  const v = Math.max(-1, Math.min(1, r));
  if (v >= 0) {
    const intensity = Math.round(v * 220);
    return `rgb(${255 - intensity}, ${80 + Math.round(v * 40)}, ${80 + Math.round(v * 40)})`;
  } else {
    const intensity = Math.round(-v * 220);
    return `rgb(${80 + Math.round(-v * 40)}, ${80 + Math.round(-v * 40)}, ${255 - intensity})`;
  }
}

function corrLabel(r: number | null): string {
  if (r === null) return "—";
  const abs = Math.abs(r);
  if (abs >= 0.8) return r > 0 ? "Strong +" : "Strong −";
  if (abs >= 0.5) return r > 0 ? "Mod +" : "Mod −";
  if (abs >= 0.2) return r > 0 ? "Weak +" : "Weak −";
  return "None";
}

export default function CorrelationHeatmap({
  logicalDatasetId,
}: {
  logicalDatasetId: string;
}) {
  const { data, isLoading, isError } = useQuery<CorrelationResponse>({
    queryKey: ["correlations", logicalDatasetId],
    queryFn: () => analyticsApi.getCorrelations(logicalDatasetId),
    staleTime: 5 * 60 * 1000,
  });

  if (isLoading) {
    return (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          color: "hsl(220 10% 50%)",
          fontSize: 13,
          padding: "14px 0",
        }}
      >
        <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} />
        Computing correlations…
      </div>
    );
  }

  if (isError || !data || data.columns.length < 2) {
    return (
      <p style={{ fontSize: 12, color: "hsl(220 10% 40%)", padding: "10px 0" }}>
        {isError
          ? "Could not compute correlations. Ensure the dataset has numeric columns."
          : "Need at least 2 numeric columns for correlation analysis."}
      </p>
    );
  }

  const { columns, matrix } = data;
  const cellSize = Math.max(48, Math.min(72, Math.floor(480 / columns.length)));

  return (
    <div>
      <p style={{ fontSize: 11, color: "hsl(220 10% 40%)", marginBottom: 14 }}>
        Pearson correlation between numeric columns. Red = positive, Blue = negative, darker = stronger.
      </p>
      <div style={{ overflowX: "auto" }}>
        <div
          style={{
            display: "inline-grid",
            gridTemplateColumns: `80px repeat(${columns.length}, ${cellSize}px)`,
            gap: 2,
          }}
        >
          {/* Header row */}
          <div />
          {columns.map((col) => (
            <div
              key={col}
              style={{
                fontSize: 10,
                fontWeight: 600,
                color: "hsl(220 10% 55%)",
                textAlign: "center",
                padding: "4px 2px",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                maxWidth: cellSize,
              }}
              title={col}
            >
              {col.length > 9 ? col.slice(0, 8) + "…" : col}
            </div>
          ))}

          {/* Data rows */}
          {columns.map((rowCol, i) => (
            <>
              <div
                key={`label-${rowCol}`}
                style={{
                  fontSize: 10,
                  fontWeight: 600,
                  color: "hsl(220 10% 55%)",
                  display: "flex",
                  alignItems: "center",
                  paddingRight: 8,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
                title={rowCol}
              >
                {rowCol.length > 11 ? rowCol.slice(0, 10) + "…" : rowCol}
              </div>
              {columns.map((colCol, j) => {
                const r = matrix[i]?.[j] ?? null;
                const isDiag = i === j;
                return (
                  <div
                    key={`${i}-${j}`}
                    title={`${rowCol} vs ${colCol}: r = ${r !== null ? r.toFixed(3) : "N/A"} (${corrLabel(r)})`}
                    style={{
                      width: cellSize,
                      height: cellSize,
                      background: isDiag ? "hsl(220 15% 16%)" : corrColor(r),
                      borderRadius: 4,
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      cursor: "default",
                      border: isDiag
                        ? "1px solid hsl(220 15% 22%)"
                        : "1px solid transparent",
                      transition: "filter 0.1s",
                    }}
                    onMouseEnter={(e) =>
                      ((e.currentTarget as HTMLElement).style.filter =
                        "brightness(1.25)")
                    }
                    onMouseLeave={(e) =>
                      ((e.currentTarget as HTMLElement).style.filter =
                        "brightness(1)")
                    }
                  >
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        color: isDiag
                          ? "hsl(220 10% 45%)"
                          : r !== null && Math.abs(r) > 0.4
                          ? "white"
                          : "hsl(220 20% 85%)",
                      }}
                    >
                      {isDiag ? "—" : r !== null ? r.toFixed(2) : "N/A"}
                    </span>
                  </div>
                );
              })}
            </>
          ))}
        </div>
      </div>

      {/* Legend */}
      <div
        style={{
          marginTop: 14,
          display: "flex",
          alignItems: "center",
          gap: 6,
          fontSize: 10,
          color: "hsl(220 10% 45%)",
        }}
      >
        <span>−1 (blue)</span>
        <div
          style={{
            height: 8,
            width: 120,
            background:
              "linear-gradient(to right, rgb(80,80,255), hsl(220 15% 18%), rgb(255,80,80))",
            borderRadius: 4,
          }}
        />
        <span>+1 (red)</span>
      </div>
    </div>
  );
}
