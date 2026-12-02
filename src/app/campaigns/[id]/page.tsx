"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import {
  CampaignStatusBadge,
  FitPill,
  LeadStatusBadge,
} from "@/components/StatusBadge";
import { Campaign, LeadRow, ParseErrorRow } from "@/lib/types";

type TabId = "overview" | "prompts" | "files" | "leads";

const STEPS = [
  { id: "import", label: "Import" },
  { id: "clean", label: "Clean" },
  { id: "company_fit", label: "Company Fit" },
  { id: "title_fit", label: "Title Fit" },
  { id: "finalize", label: "Finalize" },
] as const;

function computeProgress(c: Campaign): { pct: number; stepIndex: number; label: string } {
  if (c.status === "completed" || c.current_stage === "done") {
    return { pct: 100, stepIndex: 5, label: "Qualification complete" };
  }
  if (c.current_stage === "import") {
    return { pct: 10, stepIndex: 0, label: "Importing leads..." };
  }
  if (c.current_stage === "clean") {
    return { pct: 20, stepIndex: 1, label: "Preprocessing & deduplicating emails..." };
  }
  if (c.current_stage === "company_fit") {
    const ratio = c.companies_total > 0 ? c.companies_scored / c.companies_total : 0;
    const pct = Math.min(60, Math.round(25 + ratio * 35));
    return {
      pct,
      stepIndex: 2,
      label: `Evaluating company fit (${c.companies_scored.toLocaleString()} / ${c.companies_total.toLocaleString()} companies)...`,
    };
  }
  if (c.current_stage === "title_fit") {
    const ratio = c.titles_total > 0 ? c.titles_scored / c.titles_total : 0;
    const pct = Math.min(88, Math.round(62 + ratio * 26));
    return {
      pct,
      stepIndex: 3,
      label: `Evaluating title fit (${c.titles_scored.toLocaleString()} / ${c.titles_total.toLocaleString()} unique titles)...`,
    };
  }
  return { pct: 94, stepIndex: 4, label: "Running post-fit email, domain & name checks..." };
}

export default function CampaignDetailPage() {
  return (
    <Suspense
      fallback={
        <AppShell>
          <div className="p-16 text-center text-sm text-slate-500">
            Loading campaign...
          </div>
        </AppShell>
      }
    >
      <CampaignDetailInner />
    </Suspense>
  );
}

function CampaignDetailInner() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const campaignId = params.id;

  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [parseErrors, setParseErrors] = useState<ParseErrorRow[]>([]);
  const [llmConfigured, setLlmConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const initialTabSet = useRef(false);

  // Prompts editor state
  const [companyPrompt, setCompanyPrompt] = useState("");
  const [titlePrompt, setTitlePrompt] = useState("");
  const [savingPrompts, setSavingPrompts] = useState(false);
  const [regeneratingPrompts, setRegeneratingPrompts] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState<"company" | "title" | null>(null);
  const [promptToast, setPromptToast] = useState<string | null>(null);

  // Processing state
  const [isLoopRunning, setIsLoopRunning] = useState(false);
  const loopStopRef = useRef(false);
  const autostartTriggeredRef = useRef(false);

  // Leads table state
  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [leadsTotal, setLeadsTotal] = useState(0);
  const [leadsPage, setLeadsPage] = useState(1);
  const [leadsLoading, setLeadsLoading] = useState(false);
  const [companyFitFilter, setCompanyFitFilter] = useState("all");
  const [titleFitFilter, setTitleFitFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedLeadId, setSelectedLeadId] = useState<number | null>(null);

  const loadCampaign = useCallback(async () => {
    try {
      const res = await fetch(`/api/campaigns/${campaignId}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to load campaign");
      }
      const c: Campaign = data.campaign;
      setCampaign(c);
      setParseErrors(data.parseErrors ?? []);
      setLlmConfigured(Boolean(data.llmConfigured));
      setCompanyPrompt(c.company_fit_prompt ?? "");
      setTitlePrompt(c.title_fit_prompt ?? "");

      if (!initialTabSet.current) {
        initialTabSet.current = true;
        if (c.status === "prompts_ready") {
          setActiveTab("prompts");
        } else {
          setActiveTab("overview");
        }
      }
      return c;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load campaign");
      return null;
    } finally {
      setLoading(false);
    }
  }, [campaignId]);

  const loadLeads = useCallback(async () => {
    setLeadsLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(leadsPage),
        pageSize: "50",
        companyFit: companyFitFilter,
        titleFit: titleFitFilter,
        status: statusFilter,
        search: searchQuery,
      });
      const res = await fetch(`/api/campaigns/${campaignId}/leads?${qs.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (res.ok) {
        setLeads(data.leads ?? []);
        setLeadsTotal(data.total ?? 0);
      }
    } finally {
      setLeadsLoading(false);
    }
  }, [campaignId, leadsPage, companyFitFilter, titleFitFilter, statusFilter, searchQuery]);

  useEffect(() => {
    let active = true;
    fetch(`/api/campaigns/${campaignId}`, { cache: "no-store" })
      .then(async (res) => ({ ok: res.ok, data: await res.json() }))
      .then(({ ok, data }) => {
        if (!active) return;
        if (!ok) {
          throw new Error(data.error || "Failed to load campaign");
        }
        const c: Campaign = data.campaign;
        setCampaign(c);
        setParseErrors(data.parseErrors ?? []);
        setLlmConfigured(Boolean(data.llmConfigured));
        setCompanyPrompt(c.company_fit_prompt ?? "");
        setTitlePrompt(c.title_fit_prompt ?? "");
        if (!initialTabSet.current) {
          initialTabSet.current = true;
          setActiveTab(c.status === "prompts_ready" ? "prompts" : "overview");
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load campaign");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      loopStopRef.current = true;
    };
  }, [campaignId]);

  useEffect(() => {
    if (activeTab !== "leads") return;
    let active = true;
    const qs = new URLSearchParams({
      page: String(leadsPage),
      pageSize: "50",
      companyFit: companyFitFilter,
      titleFit: titleFitFilter,
      status: statusFilter,
      search: searchQuery,
    });
    fetch(`/api/campaigns/${campaignId}/leads?${qs.toString()}`, {
      cache: "no-store",
    })
      .then(async (res) => ({ ok: res.ok, data: await res.json() }))
      .then(({ ok, data }) => {
        if (active && ok) {
          setLeads(data.leads ?? []);
          setLeadsTotal(data.total ?? 0);
        }
      })
      .finally(() => {
        if (active) setLeadsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    activeTab,
    campaignId,
    leadsPage,
    companyFitFilter,
    titleFitFilter,
    statusFilter,
    searchQuery,
  ]);

  const runBatchLoop = useCallback(
    async (isStartOrResume: boolean) => {
      if (isLoopRunning) return;
      setIsLoopRunning(true);
      loopStopRef.current = false;
      setError(null);

      let firstCall = isStartOrResume;
      try {
        while (!loopStopRef.current) {
          const res = await fetch(`/api/campaigns/${campaignId}/process-batch`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(firstCall ? { resume: true, start: true } : {}),
          });
          firstCall = false;

          const data = await res.json();
          if (!res.ok) {
            throw new Error(data.error || "Batch processing failed");
          }

          setCampaign(data.campaign);

          if (data.done || data.paused) {
            break;
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Processing interrupted");
        await loadCampaign();
      } finally {
        setIsLoopRunning(false);
        await loadCampaign();
        if (activeTab === "leads") {
          await loadLeads();
        }
      }
    },
    [campaignId, isLoopRunning, loadCampaign, loadLeads, activeTab]
  );

  useEffect(() => {
    if (
      campaign &&
      !autostartTriggeredRef.current &&
      searchParams.get("autostart") === "1" &&
      campaign.status === "prompts_ready"
    ) {
      autostartTriggeredRef.current = true;
      runBatchLoop(true);
    }
  }, [campaign, searchParams, runBatchLoop]);

  async function handlePause() {
    loopStopRef.current = true;
    try {
      const res = await fetch(`/api/campaigns/${campaignId}/pause`, {
        method: "POST",
      });
      const data = await res.json();
      if (res.ok && data.campaign) {
        setCampaign(data.campaign);
      }
    } catch {
      // ignore
    }
  }

  async function handleSavePrompts(andRerun?: "all" | "title_only") {
    setSavingPrompts(true);
    setPromptToast(null);
    setError(null);
    try {
      const patchRes = await fetch(`/api/campaigns/${campaignId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company_fit_prompt: companyPrompt,
          title_fit_prompt: titlePrompt,
        }),
      });
      const patchData = await patchRes.json();
      if (!patchRes.ok) {
        throw new Error(patchData.error || "Failed to save prompts");
      }
      setCampaign(patchData.campaign);

      if (andRerun) {
        const rerunRes = await fetch(`/api/campaigns/${campaignId}/rerun`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scope: andRerun }),
        });
        const rerunData = await rerunRes.json();
        if (!rerunRes.ok) {
          throw new Error(rerunData.error || "Failed to reset campaign for re-run");
        }
        setCampaign(rerunData.campaign);
        await runBatchLoop(true);
      } else {
        setPromptToast("Prompts saved.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save prompts");
    } finally {
      setSavingPrompts(false);
    }
  }

  async function handleRegeneratePrompts() {
    setRegeneratingPrompts(true);
    setPromptToast(null);
    setError(null);
    try {
      const res = await fetch(`/api/campaigns/${campaignId}/icp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ regenerate: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to regenerate prompts");
      }
      setCampaign(data.campaign);
      setCompanyPrompt(data.campaign.company_fit_prompt ?? "");
      setTitlePrompt(data.campaign.title_fit_prompt ?? "");
      setPromptToast(
        data.usedFallback
          ? "Template prompts regenerated (configure LLM API key in Settings for AI-tailored prompts)."
          : "Prompts regenerated from ICP using LLM."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to regenerate prompts");
    } finally {
      setRegeneratingPrompts(false);
    }
  }

  function copyText(text: string, which: "company" | "title") {
    navigator.clipboard.writeText(text);
    setCopiedPrompt(which);
    setTimeout(() => setCopiedPrompt(null), 1500);
  }

  const progress = useMemo(
    () => (campaign ? computeProgress(campaign) : { pct: 0, stepIndex: 0, label: "" }),
    [campaign]
  );

  if (loading) {
    return (
      <AppShell>
        <div className="p-16 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading campaign...</span>
        </div>
      </AppShell>
    );
  }

  if (!campaign) {
    return (
      <AppShell>
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center">
          <p className="text-slate-800 font-medium">Campaign not found</p>
          <Link
            href="/"
            className="mt-4 inline-flex items-center gap-1.5 text-sm text-blue-600 hover:underline"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Campaigns
          </Link>
        </div>
      </AppShell>
    );
  }

  const isRunning = isLoopRunning || campaign.status === "processing";
  const canStart = campaign.status === "prompts_ready";
  const canResume = campaign.status === "paused" || (campaign.status === "processing" && !isLoopRunning);
  const totalPages = Math.max(1, Math.ceil(leadsTotal / 50));

  return (
    <AppShell>
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="p-2 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition-colors"
            title="Back to Campaigns"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                {campaign.name}
              </h1>
              <CampaignStatusBadge status={campaign.status} />
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {campaign.total_imported.toLocaleString()} leads imported
              {campaign.icp_filename ? ` • ICP: ${campaign.icp_filename}` : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {canStart && (
            <button
              onClick={() => runBatchLoop(true)}
              disabled={isLoopRunning}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 shadow-xs transition-colors disabled:opacity-60"
            >
              <Play className="w-4 h-4" />
              <span>Start Qualification</span>
            </button>
          )}

          {isLoopRunning && (
            <button
              onClick={handlePause}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 text-white text-sm font-medium hover:bg-amber-600 shadow-xs transition-colors"
            >
              <Pause className="w-4 h-4" />
              <span>Pause / Stop</span>
            </button>
          )}

          {!isLoopRunning && canResume && (
            <button
              onClick={() => runBatchLoop(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 shadow-xs transition-colors"
            >
              <Play className="w-4 h-4" />
              <span>Resume from Last Batch</span>
            </button>
          )}

          {campaign.status === "completed" && (
            <>
              <a
                href={`/api/campaigns/${campaignId}/export?scope=qualified`}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 shadow-xs transition-colors"
              >
                <Download className="w-4 h-4" />
                <span>Export Qualified CSV</span>
              </a>
              <button
                onClick={() => handleSavePrompts("all")}
                disabled={savingPrompts || isLoopRunning}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 transition-colors"
                title="Re-run qualification with current prompts"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Re-run</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Warnings / Errors */}
      {!llmConfigured && campaign.status !== "completed" && (
        <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start justify-between gap-4 text-sm text-amber-900">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 shrink-0 text-amber-600 mt-0.5" />
            <div>
              <p className="font-medium">LLM API key not configured</p>
              <p className="text-amber-800 mt-0.5">
                Configure an OpenAI, Gemini, Groq, or OpenRouter key in{" "}
                <Link href="/settings" className="underline font-medium">
                  Settings
                </Link>{" "}
                or in <code>.env</code> before starting qualification.
              </p>
            </div>
          </div>
        </div>
      )}

      {(error || campaign.error_message) && (
        <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50 p-4 flex items-start gap-2.5 text-sm text-rose-800">
          <AlertCircle className="w-5 h-5 shrink-0 text-rose-600 mt-0.5" />
          <div>
            <p className="font-medium">Processing Alert</p>
            <p className="mt-0.5">{error || campaign.error_message}</p>
            <p className="text-xs text-rose-600 mt-1">
              Progress is saved up to the last completed batch. You can fix the issue and click &ldquo;Resume from Last Batch&rdquo;.
            </p>
          </div>
        </div>
      )}

      {/* Progress Stepper Card (Screen 3 from Wireframe) */}
      {(isRunning || campaign.status === "paused" || campaign.status === "prompts_ready") && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-6 mb-6">
          <div className="flex items-center justify-between mb-6">
            {STEPS.map((step, idx) => {
              const isDone = progress.stepIndex > idx;
              const isCurrent = progress.stepIndex === idx;
              return (
                <div key={step.id} className="flex-1 flex items-center">
                  <div className="flex flex-col items-center relative z-10">
                    <div
                      className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold border-2 transition-colors ${
                        isDone
                          ? "bg-blue-600 border-blue-600 text-white"
                          : isCurrent
                            ? "bg-white border-blue-600 text-blue-600"
                            : "bg-white border-slate-200 text-slate-400"
                      }`}
                    >
                      {isDone ? <Check className="w-4 h-4" /> : idx + 1}
                    </div>
                    <span
                      className={`text-xs mt-2 font-medium ${
                        isDone || isCurrent ? "text-slate-900" : "text-slate-400"
                      }`}
                    >
                      {step.label}
                    </span>
                  </div>
                  {idx < STEPS.length - 1 && (
                    <div
                      className={`flex-1 h-0.5 mx-2 -mt-5 ${
                        isDone ? "bg-blue-600" : "bg-slate-200"
                      }`}
                    />
                  )}
                </div>
              );
            })}
          </div>

          <div className="space-y-2 mb-5">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-slate-700 flex items-center gap-2">
                {isLoopRunning && <Loader2 className="w-4 h-4 animate-spin text-blue-600" />}
                {campaign.status === "prompts_ready"
                  ? "Preprocessing complete. Review prompts below and click Start Qualification."
                  : campaign.status === "paused" && !isLoopRunning
                    ? `Paused at ${progress.pct}% — ready to resume from last completed batch.`
                    : progress.label}
              </span>
              <span className="font-semibold tabular-nums text-slate-900">
                {progress.pct}%
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full bg-blue-600 transition-all duration-300"
                style={{ width: `${progress.pct}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-4 border-t border-slate-100">
            <div>
              <div className="text-xs text-slate-500">Leads Imported</div>
              <div className="text-xl font-semibold tabular-nums text-slate-900 mt-0.5">
                {campaign.total_imported.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">After Cleaning</div>
              <div className="text-xl font-semibold tabular-nums text-slate-900 mt-0.5">
                {campaign.after_cleaning.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Companies Scored</div>
              <div className="text-xl font-semibold tabular-nums text-slate-900 mt-0.5">
                {campaign.companies_scored.toLocaleString()}
                <span className="text-xs font-normal text-slate-400">
                  {" "}
                  / {campaign.companies_total.toLocaleString()}
                </span>
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Titles Scored</div>
              <div className="text-xl font-semibold tabular-nums text-slate-900 mt-0.5">
                {campaign.titles_scored.toLocaleString()}
                <span className="text-xs font-normal text-slate-400">
                  {" "}
                  / {campaign.titles_total.toLocaleString()}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tabs Navigation */}
      <div className="border-b border-slate-200 mb-6 flex items-center gap-6">
        {(
          [
            { id: "overview", label: "Overview" },
            { id: "prompts", label: "Prompts" },
            { id: "files", label: "Files" },
            { id: "leads", label: `Leads (${campaign.total_imported.toLocaleString()})` },
          ] as Array<{ id: TabId; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`pb-3 text-sm font-medium border-b-2 transition-colors ${
              activeTab === tab.id
                ? "border-blue-600 text-blue-600"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Overview / Summary (Wireframe 6) */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            <MetricCard label="Total Imported" value={campaign.total_imported} />
            <MetricCard label="After Cleaning" value={campaign.after_cleaning} />
            <MetricCard label="Company Fit" value={campaign.company_fit_count} />
            <MetricCard label="Title Fit" value={campaign.title_fit_count} />
            <MetricCard
              label="Dropped – Personal"
              value={campaign.dropped_personal_email}
            />
            <MetricCard
              label="Dropped – Domain"
              value={campaign.dropped_domain_mismatch}
            />
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <div className="text-xs font-medium text-emerald-700">
                Final Qualified Leads
              </div>
              <div className="text-2xl font-bold tabular-nums text-emerald-900 mt-1">
                {campaign.final_qualified_count.toLocaleString()}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Processing Breakdown
              </h2>
              <span className="text-xs text-slate-400">
                Pipeline funnel summary
              </span>
            </div>
            <div className="divide-y divide-slate-100 text-sm">
              <BreakdownRow
                label="Total imported leads"
                value={campaign.total_imported}
              />
              <BreakdownRow
                label="Blank emails (dropped)"
                value={campaign.dropped_blank_email}
              />
              <BreakdownRow
                label="Malformed emails (dropped)"
                value={campaign.dropped_malformed_email}
              />
              <BreakdownRow
                label="Duplicate emails (dropped)"
                value={campaign.dropped_duplicate_email}
              />
              <BreakdownRow
                label="Leads remaining after preprocessing"
                value={campaign.after_cleaning}
                bold
              />
              <BreakdownRow
                label="Company fit"
                value={campaign.company_fit_count}
              />
              <BreakdownRow
                label="Company no fit"
                value={campaign.company_no_fit_count}
              />
              <BreakdownRow
                label="Title fit"
                value={campaign.title_fit_count}
              />
              <BreakdownRow
                label="Title no fit"
                value={campaign.title_no_fit_count}
              />
              <BreakdownRow
                label="Personal email addresses (dropped)"
                value={campaign.dropped_personal_email}
              />
              <BreakdownRow
                label="Domain mismatches (dropped)"
                value={campaign.dropped_domain_mismatch}
              />
              <BreakdownRow
                label="Final qualified leads"
                value={campaign.final_qualified_count}
                highlight
              />
              {campaign.parse_errors_count > 0 && (
                <BreakdownRow
                  label="CSV row parse errors recorded"
                  value={campaign.parse_errors_count}
                />
              )}
            </div>
          </div>

          {/* Show prompts used for this campaign right alongside results */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-slate-900">
                Qualification Prompts Used
              </h2>
              <button
                onClick={() => setActiveTab("prompts")}
                className="text-xs font-medium text-blue-600 hover:underline"
              >
                Edit Prompts
              </button>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                  Company-Fit Prompt
                </div>
                <pre className="text-xs text-slate-700 whitespace-pre-wrap font-sans leading-relaxed max-h-48 overflow-y-auto">
                  {campaign.used_company_fit_prompt ||
                    campaign.company_fit_prompt ||
                    "—"}
                </pre>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                  Title-Fit Prompt
                </div>
                <pre className="text-xs text-slate-700 whitespace-pre-wrap font-sans leading-relaxed max-h-48 overflow-y-auto">
                  {campaign.used_title_fit_prompt ||
                    campaign.title_fit_prompt ||
                    "—"}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Prompts (Wireframe 4) */}
      {activeTab === "prompts" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-sm text-slate-600">
              Auto-generated from your ICP PDF. Edit either prompt before running or re-running qualification.
            </div>
            <div className="flex items-center gap-2.5">
              <button
                onClick={handleRegeneratePrompts}
                disabled={regeneratingPrompts || isLoopRunning}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {regeneratingPrompts ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                )}
                <span>Regenerate from ICP</span>
              </button>
              <button
                onClick={() => handleSavePrompts()}
                disabled={savingPrompts || isLoopRunning}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Prompts</span>
              </button>
              {(campaign.status === "completed" || campaign.status === "paused") && (
                <>
                  <button
                    onClick={() => handleSavePrompts("title_only")}
                    disabled={savingPrompts || isLoopRunning}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 text-xs font-medium hover:bg-blue-100 disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Save &amp; Re-run Title Fit</span>
                  </button>
                  <button
                    onClick={() => handleSavePrompts("all")}
                    disabled={savingPrompts || isLoopRunning}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Save &amp; Re-run All</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {promptToast && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
              {promptToast}
            </div>
          )}

          <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Company-Fit Prompt
                </h3>
                <p className="text-xs text-slate-500">
                  Instructions used to score each unique company against the ICP.
                </p>
              </div>
              <button
                onClick={() => copyText(companyPrompt, "company")}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 text-xs text-slate-600 hover:bg-slate-50"
              >
                {copiedPrompt === "company" ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
            <textarea
              value={companyPrompt}
              onChange={(e) => setCompanyPrompt(e.target.value)}
              rows={9}
              className="w-full rounded-lg border border-slate-200 bg-slate-50/50 p-3.5 text-sm text-slate-800 font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
            />
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Title-Fit Prompt
                </h3>
                <p className="text-xs text-slate-500">
                  Instructions used to score job titles for leads whose company passed Company Fit.
                </p>
              </div>
              <button
                onClick={() => copyText(titlePrompt, "title")}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 text-xs text-slate-600 hover:bg-slate-50"
              >
                {copiedPrompt === "title" ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
            <textarea
              value={titlePrompt}
              onChange={(e) => setTitlePrompt(e.target.value)}
              rows={9}
              className="w-full rounded-lg border border-slate-200 bg-slate-50/50 p-3.5 text-sm text-slate-800 font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
            />
          </div>
        </div>
      )}

      {/* Tab 3: Files & Parse Errors */}
      {activeTab === "files" && (
        <div className="space-y-6">
          <div className="grid md:grid-cols-2 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-5 flex items-start gap-3">
              <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-600">
                <FileSpreadsheet className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs font-medium text-slate-500">Leads CSV</div>
                <div className="text-sm font-semibold text-slate-900 mt-0.5">
                  {campaign.csv_filename || "Uploaded CSV"}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  {campaign.total_imported.toLocaleString()} rows imported •{" "}
                  {campaign.parse_errors_count} parse errors
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 flex items-start gap-3">
              <div className="p-2.5 rounded-lg bg-blue-50 text-blue-600">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs font-medium text-slate-500">ICP Document</div>
                <div className="text-sm font-semibold text-slate-900 mt-0.5">
                  {campaign.icp_filename || "Uploaded PDF"}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  {(campaign.icp_text?.length ?? 0).toLocaleString()} characters extracted
                </div>
              </div>
            </div>
          </div>

          {parseErrors.length > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100">
                <h3 className="text-sm font-semibold text-slate-900">
                  CSV Parse Errors ({campaign.parse_errors_count})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-4">Row #</th>
                      <th className="py-2.5 px-4">Error</th>
                      <th className="py-2.5 px-4">Snippet</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parseErrors.map((pe) => (
                      <tr key={pe.id}>
                        <td className="py-2.5 px-4 font-mono">{pe.row_number}</td>
                        <td className="py-2.5 px-4 text-rose-700">{pe.error_message}</td>
                        <td className="py-2.5 px-4 font-mono text-slate-500 max-w-md truncate">
                          {pe.raw_snippet}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <h3 className="text-sm font-semibold text-slate-900 mb-3">
              Extracted ICP Text
            </h3>
            <pre className="text-xs text-slate-700 whitespace-pre-wrap font-sans leading-relaxed bg-slate-50 rounded-lg border border-slate-200 p-4 max-h-96 overflow-y-auto">
              {campaign.icp_text || "No ICP text available."}
            </pre>
          </div>
        </div>
      )}

      {/* Tab 4: Leads Results Table (Wireframe 5) */}
      {activeTab === "leads" && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setLeadsPage(1);
                  }}
                  placeholder="Search email, name, company..."
                  className="pl-9 pr-3 py-1.5 rounded-lg border border-slate-200 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 w-56"
                />
              </div>

              <select
                value={companyFitFilter}
                onChange={(e) => {
                  setCompanyFitFilter(e.target.value);
                  setLeadsPage(1);
                }}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="all">Company Fit: All</option>
                <option value="fit">Company Fit: Fit</option>
                <option value="no_fit">Company Fit: No Fit</option>
                <option value="skipped">Company Fit: Skipped</option>
              </select>

              <select
                value={titleFitFilter}
                onChange={(e) => {
                  setTitleFitFilter(e.target.value);
                  setLeadsPage(1);
                }}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="all">Title Fit: All</option>
                <option value="fit">Title Fit: Fit</option>
                <option value="no_fit">Title Fit: No Fit</option>
                <option value="skipped">Title Fit: Skipped</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setLeadsPage(1);
                }}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="all">Status: All</option>
                <option value="qualified">Qualified</option>
                <option value="dropped_blank_email">Blank Email</option>
                <option value="dropped_malformed_email">Malformed Email</option>
                <option value="dropped_duplicate_email">Duplicate Email</option>
                <option value="company_no_fit">Company No Fit</option>
                <option value="title_no_fit">Title No Fit</option>
                <option value="dropped_personal_email">Personal Email</option>
                <option value="dropped_domain_mismatch">Domain Mismatch</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <a
                href={`/api/campaigns/${campaignId}/export?scope=qualified`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <Download className="w-4 h-4" />
                <span>Export CSV</span>
              </a>
              <a
                href={`/api/campaigns/${campaignId}/export?scope=all`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-600 hover:bg-slate-100 transition-colors"
              >
                <span>Export All</span>
              </a>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 uppercase tracking-wider">
                  <th className="py-3 px-4">Email</th>
                  <th className="py-3 px-4">First Name</th>
                  <th className="py-3 px-4">Title</th>
                  <th className="py-3 px-4">Company</th>
                  <th className="py-3 px-4">Company Fit</th>
                  <th className="py-3 px-4">Title Fit</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {leadsLoading ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-500">
                      Loading leads...
                    </td>
                  </tr>
                ) : leads.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-500">
                      No leads match the selected filters.
                    </td>
                  </tr>
                ) : (
                  leads.map((lead) => {
                    const isSelected = selectedLeadId === lead.id;
                    const displayFirst = lead.clean_first_name || lead.raw_first_name || "—";
                    const displayCompany =
                      lead.clean_company_name || lead.raw_company_name || "—";
                    return (
                      <FragmentRow
                        key={lead.id}
                        lead={lead}
                        displayFirst={displayFirst}
                        displayCompany={displayCompany}
                        isSelected={isSelected}
                        onToggle={() =>
                          setSelectedLeadId(isSelected ? null : lead.id)
                        }
                      />
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
            <div>
              {leadsTotal === 0
                ? "0 results"
                : `${((leadsPage - 1) * 50 + 1).toLocaleString()}–${Math.min(
                    leadsPage * 50,
                    leadsTotal
                  ).toLocaleString()} of ${leadsTotal.toLocaleString()}`}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setLeadsPage((p) => Math.max(1, p - 1))}
                disabled={leadsPage <= 1}
                className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2.5 font-medium text-slate-700">
                Page {leadsPage} of {totalPages}
              </span>
              <button
                onClick={() => setLeadsPage((p) => Math.min(totalPages, p + 1))}
                disabled={leadsPage >= totalPages}
                className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

function FragmentRow({
  lead,
  displayFirst,
  displayCompany,
  isSelected,
  onToggle,
}: {
  lead: LeadRow;
  displayFirst: string;
  displayCompany: string;
  isSelected: boolean;
  onToggle: () => void;
}) {
  return (
    <>
      <tr
        onClick={onToggle}
        className="hover:bg-slate-50 cursor-pointer transition-colors"
      >
        <td className="py-3 px-4 font-mono text-xs text-slate-700">
          {lead.normalized_email || lead.raw_email || (
            <span className="text-slate-400 italic">(blank)</span>
          )}
        </td>
        <td className="py-3 px-4 text-slate-900">
          <span>{displayFirst}</span>
          {lead.clean_first_name &&
            lead.raw_first_name &&
            lead.clean_first_name !== lead.raw_first_name && (
              <span className="block text-[11px] text-slate-400">
                raw: {lead.raw_first_name}
              </span>
            )}
        </td>
        <td className="py-3 px-4 text-slate-600 max-w-[200px] truncate">
          {lead.title || "—"}
        </td>
        <td className="py-3 px-4 text-slate-900">
          <span>{displayCompany}</span>
          {lead.clean_company_name &&
            lead.raw_company_name &&
            lead.clean_company_name !== lead.raw_company_name && (
              <span className="block text-[11px] text-slate-400">
                raw: {lead.raw_company_name}
              </span>
            )}
        </td>
        <td className="py-3 px-4">
          <FitPill value={lead.company_fit} />
        </td>
        <td className="py-3 px-4">
          <FitPill value={lead.title_fit} />
        </td>
        <td className="py-3 px-4">
          <LeadStatusBadge status={lead.status} />
        </td>
      </tr>
      {isSelected && (
        <tr className="bg-slate-50/80">
          <td colSpan={7} className="px-6 py-4 text-xs text-slate-700">
            <div className="grid md:grid-cols-3 gap-4">
              <div>
                <div className="font-semibold text-slate-900 mb-1">Contact</div>
                <div>
                  Name: {lead.raw_full_name || `${lead.raw_first_name ?? ""} ${lead.raw_last_name ?? ""}`.trim() || "—"}
                </div>
                <div>Seniority: {lead.seniority || "—"}</div>
                <div>Department: {lead.department || "—"}</div>
                <div>Website: {lead.company_website || "—"}</div>
              </div>
              <div>
                <div className="font-semibold text-slate-900 mb-1">Company</div>
                <div>Industry: {lead.company_industry || "—"}</div>
                <div>Employees: {lead.company_employee_count || "—"}</div>
                <div>Location: {lead.company_location || "—"}</div>
              </div>
              <div>
                <div className="font-semibold text-slate-900 mb-1">
                  Qualification Decisions
                </div>
                <div>
                  Company Fit: {lead.company_fit_reason || "—"}
                </div>
                <div className="mt-1">
                  Title Fit: {lead.title_fit_reason || "—"}
                </div>
                {lead.drop_reason && (
                  <div className="mt-1 text-rose-700">
                    Drop Reason: {lead.drop_reason}
                  </div>
                )}
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function MetricCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className="text-2xl font-semibold tabular-nums text-slate-900 mt-1">
        {value.toLocaleString()}
      </div>
    </div>
  );
}

function BreakdownRow({
  label,
  value,
  bold,
  highlight,
}: {
  label: string;
  value: number;
  bold?: boolean;
  highlight?: boolean;
}) {
  return (
    <div
      className={`px-6 py-3 flex items-center justify-between ${
        highlight ? "bg-emerald-50/60" : ""
      }`}
    >
      <span
        className={
          highlight
            ? "font-semibold text-emerald-900"
            : bold
              ? "font-semibold text-slate-900"
              : "text-slate-600"
        }
      >
        {label}
      </span>
      <span
        className={`tabular-nums ${
          highlight
            ? "font-bold text-emerald-800"
            : bold
              ? "font-semibold text-slate-900"
              : "font-medium text-slate-900"
        }`}
      >
        {value.toLocaleString()}
      </span>
    </div>
  );
}
