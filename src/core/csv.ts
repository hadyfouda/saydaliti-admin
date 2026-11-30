// صيدليتي — برنامج المطوّر: CSV export that Excel opens in Arabic (UTF-8 BOM) and that can never run a formula.

export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // =HYPERLINK(...) & co. stay plain text
  if (/[",\n\r;]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(columns: { key: string; title: string }[], rows: Record<string, unknown>[]): string {
  const head = columns.map((c) => csvCell(c.title)).join(",");
  const body = (Array.isArray(rows) ? rows : []).map((r) => columns.map((c) => csvCell(r?.[c.key])).join(","));
  return "﻿" + [head, ...body].join("\r\n") + "\r\n";
}
