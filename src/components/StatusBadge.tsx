import { CampaignStatus, LeadStatus } from "@/lib/types";

export function CampaignStatusBadge({ status }: { status: CampaignStatus }) {
  const styles: Record<CampaignStatus, string> = {
    uploading: "bg-slate-100 text-slate-700 border-slate-200",
    prompts_ready: "bg-indigo-50 text-indigo-700 border-indigo-200",
    processing: "bg-blue-50 text-blue-700 border-blue-200",
    paused: "bg-amber-50 text-amber-700 border-amber-200",
    completed: "bg-emerald-50 text-emerald-700 border-emerald-200",
    failed: "bg-rose-50 text-rose-700 border-rose-200",
  };

  const labels: Record<CampaignStatus, string> = {
    uploading: "Uploading",
    prompts_ready: "Ready to Process",
    processing: "Processing",
    paused: "Paused",
    completed: "Completed",
    failed: "Failed",
  };

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${
        styles[status] ?? styles.uploading
      }`}
    >
      {labels[status] ?? status}
    </span>
  );
}

export function FitPill({ value }: { value: string | null | undefined }) {
  if (value === "fit") {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
        Fit
      </span>
    );
  }
  if (value === "no_fit") {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200">
        No Fit
      </span>
    );
  }
  if (value === "pending") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-500">
        Pending
      </span>
    );
  }
  return <span className="text-slate-400 text-sm">—</span>;
}

export function LeadStatusBadge({ status }: { status: LeadStatus }) {
  const map: Record<LeadStatus, { label: string; cls: string }> = {
    pending: { label: "Pending", cls: "bg-slate-100 text-slate-600" },
    qualified: {
      label: "Qualified",
      cls: "bg-emerald-50 text-emerald-700 border border-emerald-200",
    },
    dropped_blank_email: {
      label: "Blank Email",
      cls: "bg-slate-100 text-slate-600",
    },
    dropped_malformed_email: {
      label: "Malformed Email",
      cls: "bg-orange-50 text-orange-700",
    },
    dropped_duplicate_email: {
      label: "Duplicate Email",
      cls: "bg-amber-50 text-amber-700",
    },
    company_no_fit: {
      label: "Company No Fit",
      cls: "bg-rose-50 text-rose-700",
    },
    title_no_fit: {
      label: "Title No Fit",
      cls: "bg-rose-50 text-rose-700",
    },
    dropped_personal_email: {
      label: "Personal Email",
      cls: "bg-amber-50 text-amber-700",
    },
    dropped_domain_mismatch: {
      label: "Domain Mismatch",
      cls: "bg-orange-50 text-orange-700",
    },
  };

  const entry = map[status] ?? {
    label: status,
    cls: "bg-slate-100 text-slate-600",
  };
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium ${entry.cls}`}
    >
      {entry.label}
    </span>
  );
}
