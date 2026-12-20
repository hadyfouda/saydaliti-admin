// صيدليتي — برنامج المطوّر: «المهتمين» — pure parts (statuses, row shape, CSV). No Supabase import: tested under Node.
export const LEAD_STATUSES = ["new", "contacted", "trial", "customer", "not_interested"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  new: "جديد",
  contacted: "اتكلمت معاه",
  trial: "بيجرّب",
  customer: "اشترى",
  not_interested: "مش مهتم",
};
export interface LeadRow {
  id: string;
  created_at: string;
  pharmacy_name: string;
  contact_name: string | null;
  phone: string;
  governorate: string | null;
  branches: string | null;
  note: string | null;
  /** «site» (saydaliti.site trial form) or «dawa_rx» (دليل الدواء: prescription-reading subscription) */
  source?: string | null;
  status: LeadStatus;
  admin_note: string | null;
  contacted_at: string | null;
}

/** CSV for Excel (UTF-8 BOM so Arabic opens right). Pure — tested. */
export function leadsCsv(rows: LeadRow[]): string {
  const esc = (v: unknown) => {
    const s = String(v ?? "");
    return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : "") + s.replace(/"/g, '""')}"` : s;
  };
  const head = ["التاريخ", "الصيدلية", "الاسم", "الموبايل", "المحافظة", "الفروع", "الحالة", "ملاحظة العميل", "ملاحظتي"];
  const lines = rows.map((r) => [r.created_at, r.pharmacy_name, r.contact_name, r.phone, r.governorate, r.branches, LEAD_STATUS_LABELS[r.status] ?? r.status, r.note, r.admin_note].map(esc).join(","));
  return "\ufeff" + [head.join(","), ...lines].join("\r\n");
}

