export function exportToCSV(
  columns: string[],
  rows: Record<string, unknown>[],
  filename = "export"
) {
  const escape = (val: unknown) => {
    const s = String(val ?? "");
    return s.includes(",") || s.includes('"') || s.includes("\n")
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  const csv =
    columns.map(escape).join(",") +
    "\n" +
    rows.map((row) => columns.map((c) => escape(row[c])).join(",")).join("\n");

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function exportToExcel(
  columns: string[],
  rows: Record<string, unknown>[],
  filename = "export"
) {
  const XLSX = await import("xlsx");
  const data = rows.map((row) =>
    Object.fromEntries(columns.map((c) => [c, row[c] ?? ""]))
  );
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Data");
  XLSX.writeFile(wb, `${filename}.xlsx`);
}
