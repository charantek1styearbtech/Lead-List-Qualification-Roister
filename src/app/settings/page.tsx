"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Database,
  KeyRound,
  Loader2,
  PlugZap,
  RotateCcw,
  Save,
  Unplug,
  AlertCircle,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";

const PROVIDER_DEFAULTS: Record<string, { model: string; baseUrl: string }> = {
  openai: { model: "gpt-4o-mini", baseUrl: "https://api.openai.com/v1" },
  gemini: {
    model: "gemini-2.5-flash",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
  },
  nvidia: {
    model: "nvidia/nemotron-3.5-lightning-30b-a3b",
    baseUrl: "https://integrate.api.nvidia.com/v1",
  },
  groq: {
    model: "llama-3.3-70b-versatile",
    baseUrl: "https://api.groq.com/openai/v1",
  },
  openrouter: {
    model: "openai/gpt-4o-mini",
    baseUrl: "https://openrouter.ai/api/v1",
  },
  custom: { model: "gpt-4o-mini", baseUrl: "https://api.openai.com/v1" },
};

export default function SettingsPage() {
  const [loading, setLoading] = useState(true);

  // Database state
  const [dbConnected, setDbConnected] = useState(false);
  const [dbDisconnected, setDbDisconnected] = useState(false);
  const [dbSource, setDbSource] = useState<"cookie" | "env" | "none">("none");
  const [dbMaskedUrl, setDbMaskedUrl] = useState("");
  const [dbHasEnvDefault, setDbHasEnvDefault] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [databaseUrl, setDatabaseUrl] = useState("");
  const [dbBusy, setDbBusy] = useState(false);
  const [dbStatusMsg, setDbStatusMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  // LLM state
  const [provider, setProvider] = useState("openai");
  const [model, setModel] = useState("gpt-4o-mini");
  const [baseUrl, setBaseUrl] = useState("https://api.openai.com/v1");
  const [apiKey, setApiKey] = useState("");
  const [maskedKey, setMaskedKey] = useState("");
  const [source, setSource] = useState("none");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  function applyDbPayload(db: {
    connected?: boolean;
    disconnected?: boolean;
    source?: "cookie" | "env" | "none";
    maskedUrl?: string;
    hasEnvDefault?: boolean;
    error?: string | null;
  }) {
    setDbConnected(Boolean(db?.connected));
    setDbDisconnected(Boolean(db?.disconnected));
    setDbSource(db?.source || "none");
    setDbMaskedUrl(db?.maskedUrl || "");
    setDbHasEnvDefault(Boolean(db?.hasEnvDefault));
    setDbError(db?.error ?? null);
  }

  useEffect(() => {
    let active = true;
    fetch("/api/settings", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (data.database) {
          applyDbPayload(data.database);
        }
        if (data.llm) {
          setProvider(data.llm.provider || "openai");
          setModel(data.llm.model || "gpt-4o-mini");
          setBaseUrl(data.llm.baseUrl || "https://api.openai.com/v1");
          setMaskedKey(data.llm.maskedKey || "");
          setSource(data.llm.source || "none");
        }
      })
      .catch((err) => {
        if (!active) return;
        setDbConnected(false);
        setDbError(err instanceof Error ? err.message : "Failed to load settings");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleDbAction(
    action: "db_test" | "db_connect" | "db_disconnect" | "db_reset"
  ) {
    setDbBusy(true);
    setDbStatusMsg(null);
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, databaseUrl }),
      });
      const data = await res.json();
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || data.message || "Database action failed");
      }
      if (data.database) {
        applyDbPayload(data.database);
      }
      if (action === "db_connect") {
        setDatabaseUrl("");
      }
      setDbStatusMsg({
        ok: true,
        text: data.message || "Database updated.",
      });
    } catch (err) {
      setDbStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Database action failed",
      });
    } finally {
      setDbBusy(false);
    }
  }

  function handleProviderChange(next: string) {
    setProvider(next);
    const defaults = PROVIDER_DEFAULTS[next];
    if (defaults) {
      setModel(defaults.model);
      setBaseUrl(defaults.baseUrl);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, model, baseUrl, apiKey }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save settings");
      setApiKey("");
      setMaskedKey(data.llm?.maskedKey || "");
      setSource(data.llm?.source || "none");
      setStatusMsg({ ok: true, text: "LLM settings saved." });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Failed to save settings",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    setTesting(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test", provider, model, baseUrl, apiKey }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || data.message || "Connection test failed");
      }
      setStatusMsg({
        ok: true,
        text: `Connected to ${data.provider} (${data.model}).`,
      });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Connection test failed",
      });
    } finally {
      setTesting(false);
    }
  }

  async function handleResetToEnv() {
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "clear" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to reset");
      setApiKey("");
      setProvider(data.llm?.provider || "openai");
      setModel(data.llm?.model || "gpt-4o-mini");
      setBaseUrl(data.llm?.baseUrl || "https://api.openai.com/v1");
      setMaskedKey(data.llm?.maskedKey || "");
      setSource(data.llm?.source || "none");
      setStatusMsg({ ok: true, text: "Cleared UI overrides; using .env defaults." });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Failed to reset",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Settings
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Connect or switch PostgreSQL databases and configure the LLM chat model used for prompt generation and lead scoring.
        </p>
      </div>

      <div className="max-w-2xl space-y-6">
        {/* Database Connection Card */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleDbAction("db_connect");
          }}
          className="bg-white rounded-xl border border-slate-200 p-6 space-y-5"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-lg bg-slate-100 text-slate-700">
                <Database className="w-5 h-5" />
              </div>
              <div>
                <div className="text-base font-semibold text-slate-900">
                  PostgreSQL (Neon / Hosted) Database
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {loading
                    ? "Checking connection..."
                    : dbConnected
                      ? `Active source: ${dbSource} (${dbMaskedUrl || "connected"})`
                      : dbError || "Not connected."}
                </div>
              </div>
            </div>

            {!loading &&
              (dbConnected ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Connected
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200 shrink-0">
                  <AlertCircle className="w-3.5 h-3.5" />
                  {dbDisconnected ? "Disconnected" : "Not Connected"}
                </span>
              ))}
          </div>

          {dbStatusMsg && (
            <div
              className={`rounded-lg border px-4 py-3 text-sm ${
                dbStatusMsg.ok
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-rose-200 bg-rose-50 text-rose-800"
              }`}
            >
              {dbStatusMsg.text}
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Connect New PostgreSQL URL
            </label>
            <input
              type="password"
              value={databaseUrl}
              onChange={(e) => setDatabaseUrl(e.target.value)}
              placeholder={
                dbMaskedUrl
                  ? `Current: ${dbMaskedUrl}`
                  : "postgresql://user:password@host:5432/dbname?sslmode=require"
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <p className="text-xs text-slate-400 mt-1.5">
              Connects this browser session to any Neon or PostgreSQL instance and auto-creates required tables.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-2">
              {(dbConnected || dbSource === "cookie") && (
                <button
                  type="button"
                  onClick={() => handleDbAction("db_disconnect")}
                  disabled={dbBusy}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-200 bg-rose-50 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  <span>Disconnect</span>
                </button>
              )}

              {dbHasEnvDefault && (dbSource === "cookie" || dbDisconnected) && (
                <button
                  type="button"
                  onClick={() => handleDbAction("db_reset")}
                  disabled={dbBusy}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Use .env Default</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => handleDbAction("db_test")}
                disabled={dbBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {dbBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Test Connection</span>
              </button>
              <button
                type="submit"
                disabled={dbBusy || !databaseUrl.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
              >
                <PlugZap className="w-4 h-4" />
                <span>Connect Database</span>
              </button>
            </div>
          </div>
        </form>

        {/* LLM Configuration Card */}
        <form
          onSubmit={handleSave}
          className="bg-white rounded-xl border border-slate-200 p-6 space-y-5"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <KeyRound className="w-5 h-5 text-blue-600" />
              <h2 className="text-base font-semibold text-slate-900">
                LLM Configuration
              </h2>
            </div>
            <span className="text-xs text-slate-500">
              Active source:{" "}
              <span className="font-medium text-slate-700">{source}</span>
              {maskedKey ? ` (${maskedKey})` : ""}
            </span>
          </div>

          {statusMsg && (
            <div
              className={`rounded-lg border px-4 py-3 text-sm ${
                statusMsg.ok
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-rose-200 bg-rose-50 text-rose-800"
              }`}
            >
              {statusMsg.text}
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Provider
              </label>
              <select
                value={provider}
                onChange={(e) => handleProviderChange(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="openai">OpenAI</option>
                <option value="nvidia">NVIDIA NIM</option>
                <option value="gemini">Google Gemini</option>
                <option value="groq">Groq</option>
                <option value="openrouter">OpenRouter</option>
                <option value="custom">Custom (OpenAI-Compatible)</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Model
              </label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="gpt-4o-mini"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              API Key{" "}
              <span className="text-xs font-normal text-slate-400">
                (leave blank to keep existing key)
              </span>
            </label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={maskedKey ? `Current: ${maskedKey}` : "Enter API key..."}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Base URL
            </label>
            <input
              type="text"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={handleResetToEnv}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Use .env Defaults</span>
            </button>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={handleTest}
                disabled={testing}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {testing && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Test Connection</span>
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>Save Settings</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </AppShell>
  );
}
