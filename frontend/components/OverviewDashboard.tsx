"use client";

import { Database, FileSpreadsheet, Layers, BarChart2, Calendar } from "lucide-react";
import type { LogicalDataset, DatasetMetadata } from "@/types";

// Unused profile-based health functions removed to keep component lightweight

interface Props {
  logicalDatasets: LogicalDataset[];
  datasets: DatasetMetadata[];
  onNavigateToInsights: (id: string) => void;
}

export default function OverviewDashboard({ logicalDatasets, datasets, onNavigateToInsights }: Props) {
  const capped = logicalDatasets.slice(0, 12);

  // Aggregate stats
  const totalRows = datasets.reduce((sum, ds) => sum + (ds.row_count || 0), 0);
  const mappedDatasets = datasets.filter(ds => !!ds.logical_dataset_id).length;

  const datasetCards = capped.map((ld) => {
    const files = datasets.filter(ds => ds.logical_dataset_id === ld.id);
    const rowCount = files.reduce((sum, f) => sum + (f.row_count || 0), 0);
    const fileCount = files.length;
    
    return { ld, rowCount, fileCount };
  });

  const statCards = [
    {
      label: "Schema Groups",
      value: logicalDatasets.length,
      icon: <Layers size={16} />,
      color: "#a78bfa",
    },
    {
      label: "Total Source Files",
      value: datasets.length,
      icon: <FileSpreadsheet size={16} />,
      color: "#60a5fa",
    },
    {
      label: "Total Rows",
      value: totalRows.toLocaleString(),
      icon: <Database size={16} />,
      color: "#fbbf24",
    },
    {
      label: "Files Mapped",
      value: `${mappedDatasets} / ${datasets.length}`,
      icon: <BarChart2 size={16} />,
      color: "#4ade80",
    },
  ];

  if (logicalDatasets.length === 0) {
    return (
      <div
        style={{
          textAlign: "center",
          padding: "60px 0",
          color: "hsl(220 10% 45%)",
        }}
      >
        <Database
          size={40}
          style={{ margin: "0 auto 16px", display: "block", opacity: 0.3 }}
        />
        <p style={{ fontSize: 15, fontWeight: 600, marginBottom: 6 }}>
          No datasets yet
        </p>
        <p style={{ fontSize: 13 }}>
          Upload files and map them to logical datasets to see your health overview.
        </p>
      </div>
    );
  }

  return (
    <div className="fade-in">
      {/* Top stat cards */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))",
          gap: 14,
          marginBottom: 28,
        }}
      >
        {statCards.map((s) => (
          <div
            key={s.label}
            className="card-glass"
            style={{ padding: "16px 18px" }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                marginBottom: 10,
                color: s.color,
              }}
            >
              {s.icon}
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.5px",
                  color: "hsl(220 10% 50%)",
                }}
              >
                {s.label}
              </span>
            </div>
            <p
              style={{
                fontSize: 26,
                fontWeight: 800,
                color: "hsl(220 20% 92%)",
                lineHeight: 1,
              }}
            >
              {s.value}
            </p>
          </div>
        ))}
      </div>

      {/* Dataset health grid */}
      <h4
        style={{
          fontSize: 11,
          fontWeight: 700,
          color: "hsl(220 10% 50%)",
          textTransform: "uppercase",
          letterSpacing: "0.6px",
          marginBottom: 14,
        }}
      >
        Your Data Schema Groups
      </h4>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
          gap: 14,
        }}
      >
        {datasetCards.map(({ ld, rowCount, fileCount }) => (
          <div
            key={ld.id}
            style={{
              padding: "18px 20px",
              borderRadius: 12,
              background: "hsl(220 15% 10%)",
              border: `1px solid hsl(220 15% 18%)`,
              position: "relative",
              display: "flex",
              flexDirection: "column",
              gap: 12,
            }}
          >
            <div>
              <p
                style={{
                  fontSize: 15,
                  fontWeight: 700,
                  color: "hsl(220 20% 88%)",
                  marginBottom: 4,
                }}
              >
                {ld.dataset_name}
              </p>
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "hsl(220 10% 45%)" }}>
                <Calendar size={10} />
                {ld.created_at ? new Date(ld.created_at).toLocaleDateString() : "Just now"}
              </div>
            </div>

            <div
              style={{
                display: "flex",
                gap: 14,
                marginTop: 4,
              }}
            >
              {[
                { label: "Source Files", value: fileCount },
                { label: "Total Rows", value: rowCount.toLocaleString() },
              ].map((stat) => (
                <div key={stat.label}>
                  <p
                    style={{
                      fontSize: 10,
                      color: "hsl(220 10% 42%)",
                      textTransform: "uppercase",
                      letterSpacing: "0.5px",
                      marginBottom: 2,
                    }}
                  >
                    {stat.label}
                  </p>
                  <p
                    style={{
                      fontSize: 14,
                      fontWeight: 700,
                      color: "hsl(220 20% 80%)",
                    }}
                  >
                    {stat.value}
                  </p>
                </div>
              ))}
            </div>

            <button
              onClick={() => onNavigateToInsights(ld.id)}
              style={{
                marginTop: "auto",
                alignSelf: "flex-start",
                padding: "6px 14px",
                borderRadius: 8,
                background: "rgba(167,139,250,0.1)",
                border: "1px solid rgba(167,139,250,0.3)",
                color: "#a78bfa",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <BarChart2 size={12} /> View Insights
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
