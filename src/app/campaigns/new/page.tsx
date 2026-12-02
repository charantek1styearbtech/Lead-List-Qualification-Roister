"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Papa from "papaparse";
import {
  ArrowLeft,
  FileSpreadsheet,
  FileText,
  UploadCloud,
  AlertCircle,
  Loader2,
  CheckCircle2,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { IncomingLeadInput } from "@/lib/types";

function pickField(row: Record<string, string>, candidates: string[]): string {
  for (const key of candidates) {
    if (row[key] !== undefined && row[key] !== null && String(row[key]).trim() !== "") {
      return String(row[key]).trim();
    }
  }
  const lowerMap = new Map(
    Object.entries(row).map(([k, v]) => [k.trim().toLowerCase(), v])
  );
  for (const key of candidates) {
    const val = lowerMap.get(key.toLowerCase());
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      return String(val).trim();
    }
  }
  return "";
}

function mapCsvRow(row: Record<string, string>, rowNumber: number): IncomingLeadInput {
  return {
    rowNumber,
    firstName: pickField(row, ["First Name", "first_name", "firstName"]),
    lastName: pickField(row, ["Last Name", "last_name", "lastName"]),
    fullName: pickField(row, ["Full Name", "full_name", "fullName", "Name"]),
    title: pickField(row, ["Title", "Job Title", "job_title", "Role"]),
    organization: pickField(row, ["Organization", "Company"]),
    email: pickField(row, ["Email", "Email Address", "email_address", "Work Email"]),
    seniority: pickField(row, ["Seniority", "seniority"]),
    department: pickField(row, ["Department", "department"]),
    linkedin: pickField(row, ["LinkedIn", "linkedin", "LinkedIn URL"]),
    location: pickField(row, ["Location", "location"]),
    country: pickField(row, ["Country", "country"]),
    state: pickField(row, ["State", "state"]),
    city: pickField(row, ["City", "city"]),
    companyName: pickField(row, [
      "Company Name",
      "company_name",
      "Company",
      "Organization",
      "Company Name for Emails",
    ]),
    companyEmployeeCount: pickField(row, [
      "Company Employee Count",
      "Employee Count",
      "Employees",
      "Headcount",
    ]),
    companySize: pickField(row, ["Company Size", "company_size"]),
    companyIndustry: pickField(row, ["Company Industry", "Industry", "industry"]),
    companyIndustryTags: pickField(row, ["Company Industry Tags", "Industry Tags"]),
    companyProducts: pickField(row, ["Company Product and Services", "Products"]),
    companyDescription: pickField(row, [
      "Company Description",
      "Description",
      "company_description",
    ]),
    companySeoDescription: pickField(row, ["Company SEO Description"]),
    companyWebsite: pickField(row, [
      "Company Website",
      "Website",
      "Company Domain",
      "Domain",
      "company_website",
    ]),
    companyLocation: pickField(row, ["Company Location", "company_location"]),
    companyCountry: pickField(row, ["Company Country", "company_country"]),
    companyRevenue: pickField(row, ["Company Annual Revenue", "Annual Revenue"]),
    companyAiArkId: pickField(row, ["Company AI Ark account ID", "Company ID"]),
  };
}

export default function CreateCampaignPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [icpFile, setIcpFile] = useState<File | null>(null);
  const [autoStart, setAutoStart] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [progressLabel, setProgressLabel] = useState("");
  const [progressPct, setProgressPct] = useState(0);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Please enter a campaign name.");
      return;
    }
    if (!csvFile) {
      setError("Please upload a Leads CSV file.");
      return;
    }
    if (!icpFile) {
      setError("Please upload an ICP PDF file.");
      return;
    }

    setSubmitting(true);
    setError(null);
    setProgressLabel("Parsing CSV file...");
    setProgressPct(5);

    try {
      // 1. Parse CSV in browser (handles 30,000+ rows reliably)
      const parsed = await new Promise<{
        rows: IncomingLeadInput[];
        parseErrors: Array<{ rowNumber: number; rawSnippet?: string; errorMessage: string }>;
      }>((resolve, reject) => {
        const rows: IncomingLeadInput[] = [];
        const parseErrors: Array<{
          rowNumber: number;
          rawSnippet?: string;
          errorMessage: string;
        }> = [];
        let rowCounter = 1; // 1-based data row (CSV row 2+)

        Papa.parse<Record<string, string>>(csvFile, {
          header: true,
          skipEmptyLines: "greedy",
          complete: (result) => {
            const errorRows = new Map<number, string>();
            for (const err of result.errors ?? []) {
              const rIdx = typeof err.row === "number" ? err.row + 2 : rowCounter;
              if (!errorRows.has(rIdx)) {
                errorRows.set(rIdx, err.message || "CSV parse error");
              }
            }

            for (const rawRow of result.data ?? []) {
              const currentNum = ++rowCounter;
              const rowErr = errorRows.get(currentNum);
              // Keep processing valid fields, or record error if row is completely malformed
              const mapped = mapCsvRow(rawRow, currentNum);
              const hasAnyValue = Object.values(rawRow).some(
                (v) => v !== undefined && String(v).trim() !== ""
              );
              if (rowErr && !hasAnyValue) {
                parseErrors.push({
                  rowNumber: currentNum,
                  rawSnippet: JSON.stringify(rawRow).slice(0, 300),
                  errorMessage: rowErr,
                });
                continue;
              }
              if (rowErr) {
                parseErrors.push({
                  rowNumber: currentNum,
                  rawSnippet: JSON.stringify(rawRow).slice(0, 300),
                  errorMessage: rowErr,
                });
              }
              rows.push(mapped);
            }
            resolve({ rows, parseErrors });
          },
          error: (err) => reject(new Error(err.message)),
        });
      });

      if (parsed.rows.length === 0) {
        throw new Error("The uploaded CSV contains no data rows.");
      }

      // 2. Create campaign record
      setProgressLabel("Creating campaign...");
      setProgressPct(12);
      const createRes = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          csvFilename: csvFile.name,
        }),
      });
      const createData = await createRes.json();
      if (!createRes.ok) {
        throw new Error(createData.error || "Failed to create campaign");
      }
      const campaignId: string = createData.campaign.id;

      // 3. Upload leads in byte-bounded chunks (<= 500 rows and <= 1.8 MB) to stay safely under serverless body limits
      const MAX_ROWS_PER_BATCH = 500;
      const MAX_BYTES_PER_BATCH = 1_800_000;
      const batches: IncomingLeadInput[][] = [];
      let currentChunk: IncomingLeadInput[] = [];
      let currentBytes = 0;

      for (const lead of parsed.rows) {
        const approxBytes = JSON.stringify(lead).length + 2;
        if (
          currentChunk.length >= MAX_ROWS_PER_BATCH ||
          (currentChunk.length > 0 && currentBytes + approxBytes > MAX_BYTES_PER_BATCH)
        ) {
          batches.push(currentChunk);
          currentChunk = [];
          currentBytes = 0;
        }
        currentChunk.push(lead);
        currentBytes += approxBytes;
      }
      if (currentChunk.length > 0) {
        batches.push(currentChunk);
      }

      let uploadedCount = 0;
      for (let i = 0; i < batches.length; i++) {
        const chunk = batches[i];
        const isFinalBatch = i === batches.length - 1;
        const batchErrors = i === 0 ? parsed.parseErrors : [];
        uploadedCount += chunk.length;

        setProgressLabel(
          `Importing & cleaning leads (${uploadedCount.toLocaleString()} / ${parsed.rows.length.toLocaleString()})...`
        );
        setProgressPct(15 + Math.round(((i + 1) / batches.length) * 55));

        const batchRes = await fetch(`/api/campaigns/${campaignId}/leads/batch`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            leads: chunk,
            parseErrors: batchErrors,
            isFinalBatch,
          }),
        });
        const batchData = await batchRes.json();
        if (!batchRes.ok) {
          throw new Error(batchData.error || "Failed to import leads batch");
        }
      }

      // 4. Upload ICP PDF & auto-generate Company-Fit and Title-Fit prompts
      setProgressLabel("Extracting ICP PDF & generating fit prompts...");
      setProgressPct(82);
      const formData = new FormData();
      formData.append("file", icpFile);

      const icpRes = await fetch(`/api/campaigns/${campaignId}/icp`, {
        method: "POST",
        body: formData,
      });
      const icpData = await icpRes.json();
      if (!icpRes.ok) {
        throw new Error(icpData.error || "Failed to process ICP PDF");
      }

      setProgressPct(100);
      setProgressLabel("Campaign ready!");

      router.push(
        autoStart
          ? `/campaigns/${campaignId}?autostart=1`
          : `/campaigns/${campaignId}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create campaign");
      setSubmitting(false);
    }
  }

  return (
    <AppShell>
      <div className="mb-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Campaigns</span>
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 mt-2">
          Create Campaign
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Upload your leads CSV and Ideal Customer Profile PDF to initialize preprocessing and prompt generation.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-xl border border-slate-200 shadow-xs p-6 max-w-2xl space-y-6"
      >
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-3.5 flex items-start gap-2.5 text-sm text-rose-800">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            <span>{error}</span>
          </div>
        )}

        <div>
          <label
            htmlFor="campaign-name"
            className="block text-sm font-medium text-slate-700 mb-1.5"
          >
            Campaign Name
          </label>
          <input
            id="campaign-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Honeybadger – Tech Companies"
            disabled={submitting}
            className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-slate-50"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">
            Upload Leads CSV
          </label>
          <label
            className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-8 text-center cursor-pointer transition-colors ${
              csvFile
                ? "border-emerald-300 bg-emerald-50/40"
                : "border-slate-300 hover:border-blue-400 hover:bg-slate-50"
            }`}
          >
            <input
              type="file"
              accept=".csv,text/csv"
              disabled={submitting}
              onChange={(e) => setCsvFile(e.target.files?.[0] ?? null)}
              className="hidden"
            />
            {csvFile ? (
              <>
                <CheckCircle2 className="w-8 h-8 text-emerald-600 mb-2" />
                <p className="text-sm font-medium text-slate-900 flex items-center gap-1.5">
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                  <span>{csvFile.name}</span>
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {(csvFile.size / 1024).toFixed(1)} KB — click to replace
                </p>
              </>
            ) : (
              <>
                <UploadCloud className="w-8 h-8 text-slate-400 mb-2" />
                <p className="text-sm text-slate-700">
                  Drag and drop your CSV here, or{" "}
                  <span className="text-blue-600 font-medium">choose file</span>
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  Supports large CSV files (up to ~30,000+ rows)
                </p>
              </>
            )}
          </label>
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">
            Upload ICP (PDF)
          </label>
          <label
            className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-8 text-center cursor-pointer transition-colors ${
              icpFile
                ? "border-emerald-300 bg-emerald-50/40"
                : "border-slate-300 hover:border-blue-400 hover:bg-slate-50"
            }`}
          >
            <input
              type="file"
              accept=".pdf,application/pdf"
              disabled={submitting}
              onChange={(e) => setIcpFile(e.target.files?.[0] ?? null)}
              className="hidden"
            />
            {icpFile ? (
              <>
                <CheckCircle2 className="w-8 h-8 text-emerald-600 mb-2" />
                <p className="text-sm font-medium text-slate-900 flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-emerald-600" />
                  <span>{icpFile.name}</span>
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {(icpFile.size / 1024).toFixed(1)} KB — click to replace
                </p>
              </>
            ) : (
              <>
                <UploadCloud className="w-8 h-8 text-slate-400 mb-2" />
                <p className="text-sm text-slate-700">
                  Drag and drop your ICP here, or{" "}
                  <span className="text-blue-600 font-medium">choose file</span>
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  PDF (ICP / Targeting Definition)
                </p>
              </>
            )}
          </label>
        </div>

        <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={autoStart}
            onChange={(e) => setAutoStart(e.target.checked)}
            disabled={submitting}
            className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
          />
          <span>Start LLM qualification immediately after generating prompts</span>
        </label>

        {submitting && (
          <div className="rounded-lg border border-blue-100 bg-blue-50/70 p-4 space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-blue-800">
              <span className="flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {progressLabel}
              </span>
              <span className="tabular-nums">{progressPct}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-blue-100 overflow-hidden">
              <div
                className="h-full bg-blue-600 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
          <Link
            href="/"
            className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-60 shadow-xs transition-colors"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Importing...</span>
              </>
            ) : (
              <span>Create Campaign</span>
            )}
          </button>
        </div>
      </form>
    </AppShell>
  );
}
