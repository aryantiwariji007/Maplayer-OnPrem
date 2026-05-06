"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { analyticsApi, ingestApi, schemasApi } from "@/lib/api";
import { useAppStore } from "@/store/useAppStore";
import Header from "@/components/layout/Header";
import type {
  MetricDefinition,
  DiscoveredMetric,
  QueryResult,
} from "@/types";
import {
  Play, Loader2, Plus, Zap, Save, TrendingUp,
  CheckSquare, Square, Sparkles, ArrowLeftRight,
  Download, FileSpreadsheet, Wand2, LayoutDashboard,
  Search, BarChart2, Layers,
} from "lucide-react";
import QuoteComparison from "@/components/QuoteComparison";
import SmartChart from "@/components/SmartChart";
import OverviewDashboard from "@/components/OverviewDashboard";
import InsightsPanel from "@/components/InsightsPanel";
import { exportToCSV, exportToExcel } from "@/lib/export";

const MonacoEditor = dynamic(() => import("@monaco-editor/react"), { ssr: false });

const PURPLE = "#a78bfa";
const BLUE = "#60a5fa";

/* ── Results Table ── */
function ResultsTable({ result }: { result: QueryResult }) {
  if (!result.rows?.length) {
    return (
      <p style={{ textAlign: "center", color: "hsl(220 10% 45%)", fontSize: 13, padding: "24px 0" }}>
        No rows returned.
      </p>
    );
  }
  return (
    <div style={{ overflowX: "auto", borderRadius: 10, border: "1px solid hsl(220 15% 16%)", marginTop: 12 }}>
      <table className="data-table">
        <thead>
          <tr>{result.columns.map((c, i) => <th key={`${c}-${i}`}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {result.rows.map((row, i) => (
            <tr key={i}>
              {result.columns.map((c, j) => (
                <td
                  key={`${c}-${j}`}
                  style={{ maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                >
                  {String(row[c] ?? "")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p style={{ fontSize: 11, color: "hsl(220 10% 45%)", padding: "8px 14px" }}>
        {result.row_count} row{result.row_count !== 1 ? "s" : ""} returned
      </p>
    </div>
  );
}

/* ── Target selector (shared between tabs) ── */
function TargetSelect({
  value,
  onChange,
  logicalDatasets,
  targetSchemas,
  datasets,
  placeholder = "— Select data target —",
}: {
  value: string;
  onChange: (val: string, type: "logical" | "single" | "schema", id: string) => void;
  logicalDatasets: import("@/types").LogicalDataset[];
  targetSchemas: import("@/types").TargetSchemaResponse[];
  datasets: import("@/types").DatasetMetadata[];
  placeholder?: string;
}) {
  return (
    <select
      value={value}
      onChange={(e) => {
        const val = e.target.value;
        if (!val) { onChange("", "logical", ""); return; }
        const [type, id] = val.split(":");
        onChange(val, type as "logical" | "single" | "schema", id);
      }}
      style={{
        width: "100%", background: "hsl(220 15% 12%)", border: "1px solid hsl(220 15% 22%)",
        borderRadius: 8, padding: "8px 12px", color: "hsl(220 20% 90%)", fontSize: 13, outline: "none",
      }}
    >
      <option value="">{placeholder}</option>
      {logicalDatasets.length > 0 && (
        <optgroup label="Schema Groups (Combined)">
          {logicalDatasets.map((ld) => (
            <option key={`logical:${ld.id}`} value={`logical:${ld.id}`}>{ld.dataset_name}</option>
          ))}
        </optgroup>
      )}
      {targetSchemas.length > 0 && (
        <optgroup label="Static Schemas">
          {targetSchemas.map((s) => (
            <option key={`schema:${s.id}`} value={`schema:${s.id}`}>{s.schema_name}</option>
          ))}
        </optgroup>
      )}
      {datasets.length > 0 && (
        <optgroup label="Single Files (Raw)">
          {datasets.map((ds) => (
            <option key={`single:${ds.id}`} value={`single:${ds.id}`}>{ds.original_filename}</option>
          ))}
        </optgroup>
      )}
    </select>
  );
}

/* ── Tab bar ── */
type Tab = "overview" | "explorer" | "insights" | "metrics" | "compare";

const TABS: { key: Tab; label: string; icon: React.ReactNode }[] = [
  { key: "overview", label: "Overview", icon: <LayoutDashboard size={12} /> },
  { key: "explorer", label: "Explorer", icon: <Search size={12} /> },
  { key: "insights", label: "Insights", icon: <BarChart2 size={12} /> },
  { key: "metrics", label: "Metrics & AI", icon: <Sparkles size={12} /> },
  { key: "compare", label: "Compare", icon: <ArrowLeftRight size={12} /> },
];

/* ── Main page ── */
export default function AnalyticsPage() {
  const { productId } = useAppStore();
  const qc = useQueryClient();

  const [activeTab, setActiveTab] = useState<Tab>("overview");

  // Explorer state
  const [sql, setSql] = useState("SELECT * FROM your_table LIMIT 50;");
  const [nlQuestion, setNlQuestion] = useState("");
  const [queryResult, setQueryResult] = useState<QueryResult | null>(null);
  const [aiGeneratedSql, setAiGeneratedSql] = useState(false);

  // Insights state
  const [insightsTarget, setInsightsTarget] = useState("");
  const [insightsType, setInsightsType] = useState<"logical" | "single">("logical");
  const [insightsId, setInsightsId] = useState("");

  // Explorer target
  const [selectedTargetId, setSelectedTargetId] = useState("");
  const [selectedTargetType, setSelectedTargetType] = useState<"logical" | "single" | "schema">("logical");
  const currentTargetValue = selectedTargetId ? `${selectedTargetType}:${selectedTargetId}` : "";
  const backendTargetType = selectedTargetType === "schema" ? "logical" : selectedTargetType;

  // Metrics state
  const [metricName, setMetricName] = useState("");
  const [metricExpr, setMetricExpr] = useState("");
  const [discovered, setDiscovered] = useState<DiscoveredMetric[]>([]);
  const [selectedDiscovered, setSelectedDiscovered] = useState<Set<number>>(new Set());
  const [metricResults, setMetricResults] = useState<Record<number, unknown>>({});

  // Data queries
  const { data: logicalDatasets = [] } = useQuery({
    queryKey: ["logical-datasets", productId],
    queryFn: () => ingestApi.listLogicalDatasets(productId),
    enabled: !!productId,
  });

  const { data: targetSchemas = [] } = useQuery({
    queryKey: ["schemas", productId],
    queryFn: () => schemasApi.list(productId),
    enabled: !!productId,
  });

  const { data: datasets = [] } = useQuery({
    queryKey: ["datasets", productId],
    queryFn: () => ingestApi.listDatasets(productId),
    enabled: !!productId,
  });

  const { data: metrics, isLoading: loadingMetrics } = useQuery({
    queryKey: ["metrics", productId],
    queryFn: () => analyticsApi.listMetrics(productId),
    enabled: !!productId,
  });

  // Mutations
  const queryMutation = useMutation({
    mutationFn: (overrideSql?: string) =>
      analyticsApi.query({ product_id: productId, sql_query: overrideSql || sql }),
    onSuccess: (data) => {
      setQueryResult(data);
      toast.success(`Query returned ${data.row_count} rows`);
    },
    onError: (e: Error) => toast.error(e.message || "Query failed — check your SQL syntax"),
  });

  const nlQueryMutation = useMutation({
    mutationFn: () =>
      analyticsApi.nlQuery({
        product_id: productId,
        question: nlQuestion,
        target_id: selectedTargetId || undefined,
        target_type: backendTargetType as "logical" | "single",
      }),
    onSuccess: (data) => {
      setSql(data.sql);
      setAiGeneratedSql(true);
      toast.success("SQL generated — review and run when ready");
    },
    onError: () => toast.error("Could not generate SQL. Select a data target first."),
  });

  const createMetricMutation = useMutation({
    mutationFn: () =>
      analyticsApi.createMetric({
        product_id: productId,
        metric_name: metricName,
        target_id: selectedTargetId,
        target_type: backendTargetType,
        sql_expression: metricExpr,
      }),
    onSuccess: () => {
      toast.success("Metric created");
      qc.invalidateQueries({ queryKey: ["metrics", productId] });
      setMetricName(""); setMetricExpr("");
    },
    onError: () => toast.error("Failed to create metric"),
  });

  const runMetricMutation = useMutation({
    mutationFn: (id: number) => analyticsApi.runMetric(id),
    onSuccess: (data, id) => {
      setMetricResults((prev) => ({ ...prev, [id]: data.result }));
      toast.success(`Metric "${data.metric_name}" computed`);
    },
    onError: () => toast.error("Failed to run metric"),
  });

  const discoverMutation = useMutation({
    mutationFn: () => analyticsApi.discoverMetrics(selectedTargetId, backendTargetType),
    onSuccess: (data) => {
      setDiscovered(data);
      setSelectedDiscovered(new Set(data.map((_, i) => i)));
      toast.success(`${data.length} metrics discovered by AI`);
    },
    onError: () => toast.error("Discovery failed"),
  });

  const bulkSaveMutation = useMutation({
    mutationFn: () =>
      analyticsApi.bulkSaveMetrics({
        product_id: productId,
        target_id: selectedTargetId,
        target_type: backendTargetType,
        metrics: discovered.filter((_, i) => selectedDiscovered.has(i)),
      }),
    onSuccess: (data: any) => {
      toast.success(`${data.saved_count} metrics saved`);
      qc.invalidateQueries({ queryKey: ["metrics", productId] });
      setDiscovered([]);
    },
    onError: () => toast.error("Bulk save failed"),
  });

  const handleTargetChange = (
    val: string,
    type: "logical" | "single" | "schema",
    id: string
  ) => {
    setSelectedTargetId(id);
    setSelectedTargetType(type);
    if (!id) return;
    if (type === "logical") {
      const ld = logicalDatasets.find((d) => d.id === id);
      if (ld?.table_name) setSql(`SELECT * FROM "${ld.table_name}" LIMIT 50;`);
    } else if (type === "schema") {
      const schema = targetSchemas.find((s) => String(s.id) === id);
      if (schema) setSql(`SELECT * FROM "mapped_${String(schema.id).replace(/-/g, "_")}" LIMIT 50;`);
    } else {
      const ds = datasets.find((d) => d.id === id);
      if (ds?.table_name) setSql(`SELECT * FROM "${ds.table_name}" LIMIT 50;`);
    }
    setAiGeneratedSql(false);
  };

  // Find selected logical dataset name for Insights tab header
  const selectedInsightsName =
    insightsType === "logical"
      ? logicalDatasets.find((d) => d.id === insightsId)?.dataset_name
      : datasets.find((d) => d.id === insightsId)?.original_filename;

  return (
    <>
      <Header
        title="Analytics"
        subtitle="Explore data, discover insights, and build metrics with AI"
      />
      <div className="page-body">
        {/* Tab bar */}
        <div
          style={{
            display: "flex", gap: 4, marginBottom: 24,
            background: "hsl(220 15% 10%)", borderRadius: 10, padding: 4, width: "fit-content",
          }}
        >
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setActiveTab(t.key)}
              style={{
                padding: "7px 18px", borderRadius: 7, border: "none", cursor: "pointer",
                fontWeight: 600, fontSize: 13,
                background:
                  activeTab === t.key
                    ? "linear-gradient(135deg, rgba(167,139,250,0.2), rgba(96,165,250,0.15))"
                    : "transparent",
                color: activeTab === t.key ? PURPLE : "hsl(220 10% 50%)",
                transition: "all 0.12s",
                display: "flex", alignItems: "center", gap: 6,
              }}
            >
              {t.icon}{t.label}
            </button>
          ))}
        </div>

        {/* ── OVERVIEW TAB ── */}
        {activeTab === "overview" && (
          <div style={{ maxWidth: 1100 }}>
            <OverviewDashboard 
              logicalDatasets={logicalDatasets} 
              datasets={datasets}
              onNavigateToInsights={(id) => {
                setInsightsTarget(`logical:${id}`);
                setInsightsId(id);
                setInsightsType("logical");
                setActiveTab("insights");
              }}
            />
          </div>
        )}

        {/* ── EXPLORER TAB ── */}
        {activeTab === "explorer" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 20, maxWidth: 1100 }}>
            <div className="card-glass">
              {/* Target selector */}
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "hsl(220 10% 55%)", marginBottom: 6 }}>
                  Data Target
                </label>
                <div style={{ maxWidth: 420 }}>
                  <TargetSelect
                    value={currentTargetValue}
                    onChange={handleTargetChange}
                    logicalDatasets={logicalDatasets}
                    targetSchemas={targetSchemas}
                    datasets={datasets}
                  />
                </div>
              </div>

              {/* Natural Language Query */}
              <div
                style={{
                  marginBottom: 18, padding: "14px 16px", borderRadius: 10,
                  background: "linear-gradient(135deg, rgba(167,139,250,0.06), rgba(96,165,250,0.04))",
                  border: "1px solid rgba(167,139,250,0.2)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
                  <Wand2 size={13} color={PURPLE} />
                  <span style={{ fontSize: 12, fontWeight: 700, color: PURPLE }}>
                    Natural Language Query
                  </span>
                  <span style={{ fontSize: 10, color: "hsl(220 10% 42%)" }}>
                    — describe what you want in plain English
                  </span>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    value={nlQuestion}
                    onChange={(e) => setNlQuestion(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && nlQuestion.trim() && !nlQueryMutation.isPending) {
                        nlQueryMutation.mutate();
                      }
                    }}
                    placeholder='e.g. "Show top 10 vendors by total price" or "Count rows with missing values"'
                    style={{
                      flex: 1, background: "hsl(220 15% 12%)", border: "1px solid hsl(220 15% 22%)",
                      borderRadius: 8, padding: "8px 12px", color: "hsl(220 20% 90%)",
                      fontSize: 13, outline: "none",
                    }}
                  />
                  <button
                    onClick={() => nlQuestion.trim() && nlQueryMutation.mutate()}
                    disabled={!nlQuestion.trim() || nlQueryMutation.isPending}
                    style={{
                      padding: "8px 16px", borderRadius: 8, border: "1px solid rgba(167,139,250,0.35)",
                      background: "rgba(167,139,250,0.12)", color: PURPLE, fontSize: 12,
                      fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", gap: 6,
                      opacity: !nlQuestion.trim() || nlQueryMutation.isPending ? 0.5 : 1,
                    }}
                  >
                    {nlQueryMutation.isPending ? <Loader2 size={12} /> : <Wand2 size={12} />}
                    Generate SQL
                  </button>
                </div>
              </div>

              {/* SQL editor */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <h3 style={{ fontSize: 15, fontWeight: 600 }}>SQL Editor</h3>
                  {aiGeneratedSql && (
                    <span
                      style={{
                        fontSize: 10, padding: "2px 8px", borderRadius: 999,
                        background: "rgba(167,139,250,0.12)", color: PURPLE,
                        border: "1px solid rgba(167,139,250,0.25)", fontWeight: 600,
                      }}
                    >
                      AI Generated
                    </span>
                  )}
                </div>
                <button
                  className="btn-gradient"
                  onClick={() => {
                    setAiGeneratedSql(false);
                    queryMutation.mutate(sql);
                  }}
                  disabled={queryMutation.isPending || !sql.trim()}
                  style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 16px" }}
                >
                  {queryMutation.isPending ? <Loader2 size={13} /> : <Play size={13} />}
                  Run Query
                </button>
              </div>

              <div className="sql-editor-wrapper" style={{ height: 200 }}>
                <MonacoEditor
                  height="200px"
                  language="sql"
                  theme="vs-dark"
                  value={sql}
                  onChange={(v) => { setSql(v ?? ""); setAiGeneratedSql(false); }}
                  options={{
                    fontSize: 13, minimap: { enabled: false },
                    scrollBeyondLastLine: false, padding: { top: 12, bottom: 12 },
                    lineNumbers: "on", wordWrap: "on", automaticLayout: true,
                  }}
                />
              </div>

              {/* Quick templates */}
              <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
                {[
                  { label: "SELECT *", sql: "SELECT * FROM your_table LIMIT 50;" },
                  { label: "COUNT", sql: "SELECT COUNT(*) as total FROM your_table;" },
                  { label: "GROUP BY", sql: "SELECT column, COUNT(*) as cnt FROM your_table GROUP BY column ORDER BY cnt DESC;" },
                  { label: "DISTINCT", sql: "SELECT DISTINCT column FROM your_table ORDER BY column;" },
                  { label: "NULL CHECK", sql: "SELECT COUNT(*) as total, COUNT(column) as non_null FROM your_table;" },
                ].map((q, i) => (
                  <button
                    key={i}
                    onClick={() => { setSql(q.sql); setAiGeneratedSql(false); }}
                    style={{
                      padding: "4px 10px", borderRadius: 6, fontSize: 11,
                      background: "hsl(220 15% 12%)", border: "1px solid hsl(220 15% 20%)",
                      color: "hsl(220 10% 55%)", cursor: "pointer",
                    }}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Results */}
            {queryResult && (
              <div className="card-glass fade-in">
                {/* Export buttons */}
                <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginBottom: 4 }}>
                  <button
                    onClick={() => exportToCSV(queryResult.columns, queryResult.rows, "query-results")}
                    style={{
                      display: "flex", alignItems: "center", gap: 6, padding: "5px 12px",
                      borderRadius: 7, fontSize: 11, fontWeight: 600, cursor: "pointer",
                      background: "hsl(220 15% 12%)", border: "1px solid hsl(220 15% 22%)",
                      color: "hsl(220 10% 60%)",
                    }}
                  >
                    <Download size={11} /> CSV
                  </button>
                  <button
                    onClick={() => exportToExcel(queryResult.columns, queryResult.rows, "query-results")}
                    style={{
                      display: "flex", alignItems: "center", gap: 6, padding: "5px 12px",
                      borderRadius: 7, fontSize: 11, fontWeight: 600, cursor: "pointer",
                      background: "rgba(74,222,128,0.06)", border: "1px solid rgba(74,222,128,0.2)",
                      color: "#4ade80",
                    }}
                  >
                    <FileSpreadsheet size={11} /> Excel
                  </button>
                </div>
                <ResultsTable result={queryResult} />
                <SmartChart result={queryResult} />
              </div>
            )}
          </div>
        )}

        {/* ── INSIGHTS TAB ── */}
        {activeTab === "insights" && (
          <div style={{ maxWidth: 1100 }}>
            {/* Target picker for Insights */}
            <div className="card-glass" style={{ marginBottom: 20, padding: "16px 20px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Layers size={14} color={PURPLE} />
                <label style={{ fontSize: 13, fontWeight: 600, color: "hsl(220 20% 85%)", flex: 1 }}>
                  Select a dataset to analyze:
                </label>
                <div style={{ flex: 2, maxWidth: 420 }}>
                  <TargetSelect
                    value={insightsTarget}
                    onChange={(val, type, id) => {
                      setInsightsTarget(val);
                      setInsightsId(id);
                      setInsightsType(type === "single" ? "single" : "logical");
                    }}
                    logicalDatasets={logicalDatasets}
                    targetSchemas={[]}
                    datasets={datasets}
                    placeholder="— Pick a logical dataset or file —"
                  />
                </div>
              </div>
            </div>

            {insightsId ? (
              insightsType === "logical" ? (
                <InsightsPanel
                  logicalDatasetId={insightsId}
                  datasetName={selectedInsightsName}
                />
              ) : (
                /* For single files, find their logical dataset id from the dataset metadata */
                (() => {
                  const ds = datasets.find((d) => d.id === insightsId);
                  const ldId = ds?.logical_dataset_id;
                  if (!ldId) {
                    return (
                      <div
                        style={{
                          padding: "24px", textAlign: "center",
                          color: "hsl(220 10% 45%)", fontSize: 13,
                          background: "hsl(220 15% 10%)", borderRadius: 12,
                          border: "1px solid hsl(220 15% 18%)",
                        }}
                      >
                        This file is not mapped to a logical dataset. Map it first to view full insights.
                      </div>
                    );
                  }
                  return (
                    <InsightsPanel
                      logicalDatasetId={ldId}
                      datasetName={selectedInsightsName}
                      datasetId={insightsId}
                    />
                  );
                })()
              )
            ) : (
              <div
                style={{
                  textAlign: "center", padding: "60px 0",
                  color: "hsl(220 10% 45%)", fontSize: 13,
                }}
              >
                <BarChart2
                  size={40}
                  style={{ margin: "0 auto 16px", display: "block", opacity: 0.3 }}
                />
                <p style={{ fontSize: 15, fontWeight: 600, marginBottom: 6 }}>
                  Select a dataset above to view insights
                </p>
                <p>
                  Profiles, anomalies, correlations, trends, and AI summaries will appear here.
                </p>
              </div>
            )}
          </div>
        )}

        {/* ── METRICS TAB ── */}
        {activeTab === "metrics" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 360px", gap: 20, maxWidth: 1100 }}>
            {/* LEFT — define + saved */}
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div className="card-glass">
                <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 14 }}>
                  <Plus size={14} style={{ display: "inline", marginRight: 6 }} />Define Metric
                </h3>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    <input
                      value={metricName}
                      onChange={(e) => setMetricName(e.target.value)}
                      placeholder="Metric name (e.g. total_revenue)"
                      style={{
                        background: "hsl(220 15% 12%)", border: "1px solid hsl(220 15% 22%)",
                        borderRadius: 8, padding: "8px 12px", color: "hsl(220 20% 90%)", fontSize: 13, outline: "none",
                      }}
                    />
                    <TargetSelect
                      value={currentTargetValue}
                      onChange={(val, type, id) => { setSelectedTargetId(id); setSelectedTargetType(type); }}
                      logicalDatasets={logicalDatasets}
                      targetSchemas={targetSchemas}
                      datasets={datasets}
                    />
                  </div>
                  <input
                    value={metricExpr}
                    onChange={(e) => setMetricExpr(e.target.value)}
                    placeholder="SQL expression (e.g. SUM(revenue))"
                    style={{
                      background: "hsl(220 15% 12%)", border: "1px solid hsl(220 15% 22%)",
                      borderRadius: 8, padding: "8px 12px", color: "hsl(220 20% 90%)",
                      fontSize: 13, outline: "none", fontFamily: "monospace",
                    }}
                  />
                  <button
                    className="btn-gradient"
                    onClick={() => createMetricMutation.mutate()}
                    disabled={!metricName || !metricExpr || !selectedTargetId || createMetricMutation.isPending}
                    style={{ alignSelf: "flex-start", padding: "7px 16px", display: "flex", alignItems: "center", gap: 8 }}
                  >
                    {createMetricMutation.isPending ? <Loader2 size={13} /> : <Plus size={13} />}
                    Create Metric
                  </button>
                </div>
              </div>

              <div className="card-glass">
                <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 14 }}>
                  <TrendingUp size={14} style={{ display: "inline", marginRight: 6 }} />Saved Metrics
                </h3>
                {loadingMetrics ? (
                  <div style={{ textAlign: "center", padding: 20 }}><Loader2 size={16} /></div>
                ) : metrics && metrics.length > 0 ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    {metrics.map((m: MetricDefinition, i: number) => (
                      <div
                        key={m.id || i}
                        style={{
                          padding: "14px 16px", background: "hsl(220 15% 10%)",
                          borderRadius: 12, border: "1px solid hsl(220 15% 18%)",
                          display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12,
                        }}
                      >
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <p style={{ fontSize: 14, fontWeight: 600 }}>{m.metric_name}</p>
                          <code style={{ fontSize: 11, color: "#a78bfa", display: "block", marginTop: 3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {m.sql_expression}
                          </code>
                          {m.id !== undefined && metricResults[m.id] !== undefined && (
                            <div style={{ marginTop: 8, padding: "6px 10px", background: "rgba(74,222,128,0.1)", border: "1px solid rgba(74,222,128,0.2)", borderRadius: 6 }}>
                              <span style={{ fontSize: 13, fontWeight: 700, color: "#4ade80" }}>
                                Result: {String(metricResults[m.id!])}
                              </span>
                            </div>
                          )}
                        </div>
                        <button
                          onClick={() => {
                            if (!m.id) return;
                            let tableName = "";
                            if (m.target_type === "logical") {
                              const ld = logicalDatasets.find((d) => d.id === m.target_id);
                              tableName = ld?.table_name || "";
                            } else if (m.target_type === "schema") {
                              if (m.target_id) tableName = `mapped_${m.target_id.replace(/-/g, "_")}`;
                            } else {
                              const ds = datasets.find((d) => d.id === m.target_id);
                              tableName = ds?.table_name || "";
                            }
                            if (!tableName) {
                              toast.error("Target dataset table not found.");
                              return;
                            }
                            const fullQuery = `SELECT ${m.sql_expression}\nAS "${m.metric_name}"\nFROM "${tableName}";`;
                            setSql(fullQuery);
                            setActiveTab("explorer");
                            queryMutation.mutate(fullQuery);
                          }}
                          disabled={runMetricMutation.isPending}
                          style={{
                            display: "flex", alignItems: "center", gap: 6, padding: "6px 12px",
                            background: "rgba(167,139,250,0.1)", border: "1px solid rgba(167,139,250,0.3)",
                            borderRadius: 8, cursor: "pointer", color: PURPLE, fontSize: 12, fontWeight: 600, flexShrink: 0,
                          }}
                        >
                          <Play size={11} /> View SQL
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p style={{ textAlign: "center", color: "hsl(220 10% 45%)", fontSize: 13, padding: "24px 0" }}>
                    No metrics yet. Define one above.
                  </p>
                )}
              </div>
            </div>

            {/* RIGHT — AI Discovery */}
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div className="card-glass glow-pulse">
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 14 }}>
                  <Sparkles size={16} color={PURPLE} />
                  <h3 style={{ fontSize: 14, fontWeight: 600 }}>AI Metric Discovery</h3>
                </div>
                <p style={{ fontSize: 12, color: "hsl(220 10% 55%)", marginBottom: 14, lineHeight: 1.5 }}>
                  Use AI to automatically discover meaningful business metrics for your dataset.
                </p>
                <TargetSelect
                  value={currentTargetValue}
                  onChange={(val, type, id) => { setSelectedTargetId(id); setSelectedTargetType(type); }}
                  logicalDatasets={logicalDatasets}
                  targetSchemas={targetSchemas}
                  datasets={datasets}
                />
                <button
                  className="btn-gradient"
                  onClick={() => selectedTargetId && discoverMutation.mutate()}
                  disabled={!selectedTargetId || discoverMutation.isPending}
                  style={{ width: "100%", padding: "8px 0", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 10 }}
                >
                  {discoverMutation.isPending ? <Loader2 size={14} /> : <Zap size={14} />}
                  Discover Metrics
                </button>
              </div>

              {discovered.length > 0 && (
                <div className="card-glass fade-in">
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
                    <h3 style={{ fontSize: 13, fontWeight: 600 }}>
                      {discovered.length} Suggested Metrics
                    </h3>
                    <button
                      onClick={() => {
                        const all = new Set(discovered.map((_, i) => i));
                        setSelectedDiscovered(selectedDiscovered.size === discovered.length ? new Set() : all);
                      }}
                      style={{ fontSize: 11, color: PURPLE, background: "none", border: "none", cursor: "pointer" }}
                    >
                      {selectedDiscovered.size === discovered.length ? "Deselect all" : "Select all"}
                    </button>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 14 }}>
                    {discovered.map((m, i) => (
                      <div
                        key={i}
                        className={`metric-card ${selectedDiscovered.has(i) ? "selected" : ""}`}
                        onClick={() =>
                          setSelectedDiscovered((prev) => {
                            const next = new Set(prev);
                            next.has(i) ? next.delete(i) : next.add(i);
                            return next;
                          })
                        }
                        style={{ cursor: "pointer" }}
                      >
                        <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                          {selectedDiscovered.has(i)
                            ? <CheckSquare size={14} color={PURPLE} style={{ flexShrink: 0, marginTop: 2 }} />
                            : <Square size={14} color="hsl(220 10% 45%)" style={{ flexShrink: 0, marginTop: 2 }} />
                          }
                          <div>
                            <p style={{ fontSize: 13, fontWeight: 600, marginBottom: 3 }}>{m.metric_name}</p>
                            <code style={{ fontSize: 11, color: BLUE }}>{m.sql_expression}</code>
                            {m.description && (
                              <p style={{ fontSize: 11, color: "hsl(220 10% 50%)", marginTop: 4 }}>{m.description}</p>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <button
                    className="btn-gradient"
                    onClick={() => bulkSaveMutation.mutate()}
                    disabled={selectedDiscovered.size === 0 || !selectedTargetId || bulkSaveMutation.isPending}
                    style={{ width: "100%", padding: "8px 0", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
                  >
                    {bulkSaveMutation.isPending ? <Loader2 size={13} /> : <Save size={13} />}
                    Save {selectedDiscovered.size} Selected Metrics
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── COMPARE TAB ── */}
        {activeTab === "compare" && (
          <QuoteComparison
            productId={productId}
            logicalDatasets={logicalDatasets}
            schemas={targetSchemas}
          />
        )}
      </div>
    </>
  );
}
