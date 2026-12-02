import { query } from "./db";

export type LlmProvider =
  | "openai"
  | "gemini"
  | "nvidia"
  | "groq"
  | "openrouter"
  | "custom";

export interface LlmConfig {
  provider: LlmProvider;
  apiKey: string;
  model: string;
  baseUrl: string;
  source: "database" | "env" | "none";
}

export interface CompanyEvalInput {
  companyKey: string;
  companyName: string;
  industry: string;
  industryTags: string;
  employeeCount: string;
  size: string;
  location: string;
  country: string;
  revenue: string;
  products: string;
  description: string;
  seoDescription: string;
}

export interface TitleEvalInput {
  titleKey: string;
  title: string;
  seniority: string;
  department: string;
}

export interface FitDecision {
  fit: "fit" | "no_fit";
  reason: string;
}

const DEFAULT_MODELS: Record<LlmProvider, string> = {
  openai: "gpt-4o-mini",
  gemini: "gemini-2.5-flash",
  nvidia: "nvidia/nemotron-3.5-lightning-30b-a3b",
  groq: "llama-3.3-70b-versatile",
  openrouter: "openai/gpt-4o-mini",
  custom: "gpt-4o-mini",
};

const DEFAULT_BASE_URLS: Record<LlmProvider, string> = {
  openai: "https://api.openai.com/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta",
  nvidia: "https://integrate.api.nvidia.com/v1",
  groq: "https://api.groq.com/openai/v1",
  openrouter: "https://openrouter.ai/api/v1",
  custom: "https://api.openai.com/v1",
};

export async function getLlmConfig(): Promise<LlmConfig> {
  // Check DB settings first (configured via Settings UI)
  try {
    const res = await query<{ key: string; value: string }>(
      "SELECT key, value FROM app_settings WHERE key IN ('llm_provider', 'llm_api_key', 'llm_model', 'llm_base_url')"
    );
    const map = new Map(res.rows.map((r) => [r.key, r.value]));
    const dbKey = (map.get("llm_api_key") ?? "").trim();
    if (dbKey) {
      const provider = ((map.get("llm_provider") ?? "openai").toLowerCase() as LlmProvider) || "openai";
      return {
        provider,
        apiKey: dbKey,
        model: (map.get("llm_model") ?? "").trim() || DEFAULT_MODELS[provider] || "gpt-4o-mini",
        baseUrl: (map.get("llm_base_url") ?? "").trim() || DEFAULT_BASE_URLS[provider] || DEFAULT_BASE_URLS.openai,
        source: "database",
      };
    }
  } catch {
    // Fall back to environment variables if DB settings lookup fails
  }

  const envProvider = (process.env.LLM_PROVIDER ?? "").trim().toLowerCase() as LlmProvider | "";
  const explicitKey = (process.env.LLM_API_KEY ?? "").trim();
  const openaiKey = (process.env.OPENAI_API_KEY ?? "").trim();
  const geminiKey = (process.env.GEMINI_API_KEY ?? "").trim();
  const nvidiaKey = (
    process.env.NVIDIA_API_KEY ??
    process.env.NGC_API_KEY ??
    ""
  ).trim();
  const groqKey = (process.env.GROQ_API_KEY ?? "").trim();
  const openrouterKey = (process.env.OPENROUTER_API_KEY ?? "").trim();

  let provider: LlmProvider = "openai";
  let apiKey = "";

  if (envProvider && (envProvider in DEFAULT_MODELS)) {
    provider = envProvider as LlmProvider;
    apiKey =
      explicitKey ||
      (provider === "gemini"
        ? geminiKey
        : provider === "nvidia"
          ? nvidiaKey
          : provider === "groq"
            ? groqKey
            : provider === "openrouter"
              ? openrouterKey
              : openaiKey);
  } else if (explicitKey) {
    provider = explicitKey.startsWith("AIza")
      ? "gemini"
      : explicitKey.startsWith("nvapi-")
        ? "nvidia"
        : "openai";
    apiKey = explicitKey;
  } else if (nvidiaKey) {
    provider = "nvidia";
    apiKey = nvidiaKey;
  } else if (openaiKey) {
    provider = "openai";
    apiKey = openaiKey;
  } else if (geminiKey) {
    provider = "gemini";
    apiKey = geminiKey;
  } else if (groqKey) {
    provider = "groq";
    apiKey = groqKey;
  } else if (openrouterKey) {
    provider = "openrouter";
    apiKey = openrouterKey;
  }

  return {
    provider,
    apiKey,
    model: (process.env.LLM_MODEL ?? "").trim() || DEFAULT_MODELS[provider],
    baseUrl: (process.env.LLM_BASE_URL ?? "").trim() || DEFAULT_BASE_URLS[provider],
    source: apiKey ? "env" : "none",
  };
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) {
      return JSON.parse(fenced[1].trim());
    }
    const firstBrace = trimmed.indexOf("{");
    const lastBrace = trimmed.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    }
    throw new Error("Model did not return valid JSON");
  }
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  retries = 3
): Promise<Response> {
  let attempt = 0;
  while (true) {
    const res = await fetch(url, init);
    if (
      attempt < retries &&
      (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504)
    ) {
      const retryAfterHeader = res.headers.get("retry-after");
      const retrySeconds = retryAfterHeader ? Number(retryAfterHeader) : NaN;
      const delayMs =
        Number.isFinite(retrySeconds) && retrySeconds > 0
          ? Math.min(retrySeconds * 1000, 8000)
          : 1000 * Math.pow(2, attempt);
      attempt++;
      await new Promise((r) => setTimeout(r, delayMs));
      continue;
    }
    return res;
  }
}

async function callChatJson(
  systemPrompt: string,
  userPrompt: string,
  configOverride?: LlmConfig
): Promise<unknown> {
  const config = configOverride ?? (await getLlmConfig());
  if (!config.apiKey) {
    throw new Error(
      "LLM API key is not configured. Set LLM_API_KEY (or NVIDIA_API_KEY / OPENAI_API_KEY / GEMINI_API_KEY) in .env or configure it in Settings."
    );
  }

  if (config.provider === "gemini") {
    const url = `${config.baseUrl.replace(/\/$/, "")}/models/${encodeURIComponent(
      config.model
    )}:generateContent?key=${encodeURIComponent(config.apiKey)}`;

    const res = await fetchWithRetry(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
        },
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Gemini API error (${res.status}): ${errBody.slice(0, 300)}`);
    }

    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    return extractJsonObject(text);
  }

  // OpenAI-compatible Chat Completions (OpenAI, NVIDIA NIM, Groq, OpenRouter, Custom)
  const url = `${config.baseUrl.replace(/\/$/, "")}/chat/completions`;
  const basePayload: Record<string, unknown> = {
    model: config.model,
    temperature: 0.1,
    max_tokens: 4096,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
  };

  if (config.provider === "nvidia") {
    basePayload.chat_template_kwargs = { enable_thinking: false };
  }

  let res = await fetchWithRetry(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      ...basePayload,
      response_format: { type: "json_object" },
    }),
  });

  // Some NVIDIA NIM / custom OpenAI-compatible models reject response_format or chat_template_kwargs
  if (res.status === 400) {
    const errText = await res.clone().text();
    if (/response_format|json_object|chat_template_kwargs/i.test(errText)) {
      const fallbackPayload = { ...basePayload };
      if (/chat_template_kwargs/i.test(errText)) {
        delete fallbackPayload.chat_template_kwargs;
      }
      res = await fetchWithRetry(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify(
          /response_format|json_object/i.test(errText)
            ? fallbackPayload
            : { ...fallbackPayload, response_format: { type: "json_object" } }
        ),
      });
    }
  }

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`LLM API error (${res.status}): ${errBody.slice(0, 300)}`);
  }

  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content ?? "";
  return extractJsonObject(text);
}

export function buildFallbackPromptsFromIcp(icpText: string): {
  companyFitPrompt: string;
  titleFitPrompt: string;
} {
  const snippet = icpText.slice(0, 2500).trim();
  return {
    companyFitPrompt: [
      "Evaluate whether the candidate company matches the Ideal Customer Profile (ICP) below.",
      "Consider: target industry/niche/segment, company headcount/employee count range, target geography/location, business model, and positive vs. disqualifying signals.",
      "Classify as 'fit' only if the company aligns with the target segment, size, and region (or has strong evidence of fit without disqualifying signals). Otherwise classify as 'no_fit'.",
      "",
      "ICP Reference:",
      snippet || "(No ICP text extracted)",
    ].join("\n"),
    titleFitPrompt: [
      "Evaluate whether the lead's job title matches the target decision-makers and buyer personas defined in the ICP below.",
      "Consider primary buyer titles, secondary buyer titles, equivalent functional leadership roles, seniority, and department.",
      "Classify as 'fit' if the title represents a relevant decision-maker or closely equivalent role; classify as 'no_fit' if unrelated or non-decision-maker.",
      "",
      "ICP Reference:",
      snippet || "(No ICP text extracted)",
    ].join("\n"),
  };
}

export async function generatePromptsFromIcp(icpText: string): Promise<{
  companyFitPrompt: string;
  titleFitPrompt: string;
  usedFallback: boolean;
}> {
  const config = await getLlmConfig();
  if (!config.apiKey) {
    const fallback = buildFallbackPromptsFromIcp(icpText);
    return { ...fallback, usedFallback: true };
  }

  const systemPrompt = `You are a B2B outbound sales strategist. Given an Ideal Customer Profile (ICP) document, generate two clear, self-contained evaluation prompts that an LLM classifier will use to score prospects:
1. "companyFitPrompt": Detailed instructions and criteria for classifying whether a company is a "fit" or "no_fit" (covering target industries/segments, headcount/employee range, target locations/countries, positive signals, negative/disqualifying signals).
2. "titleFitPrompt": Detailed instructions and criteria for classifying whether a contact's job title is a "fit" or "no_fit" (listing primary buyer titles, secondary buyer titles, acceptable title equivalents, and excluded roles/departments).

Return strictly valid JSON: { "companyFitPrompt": string, "titleFitPrompt": string }.`;

  const userPrompt = `Here is the uploaded ICP document text:\n\n${icpText.slice(0, 12000)}`;

  const parsed = (await callChatJson(systemPrompt, userPrompt, config)) as {
    companyFitPrompt?: string;
    titleFitPrompt?: string;
  };

  const fallback = buildFallbackPromptsFromIcp(icpText);
  return {
    companyFitPrompt: parsed.companyFitPrompt?.trim() || fallback.companyFitPrompt,
    titleFitPrompt: parsed.titleFitPrompt?.trim() || fallback.titleFitPrompt,
    usedFallback: false,
  };
}

function compactText(val: string, maxLen: number): string {
  const clean = (val ?? "").replace(/\s+/g, " ").trim();
  return clean.length > maxLen ? `${clean.slice(0, maxLen)}...` : clean;
}

async function evaluateCompanyChunk(
  companyFitPrompt: string,
  icpText: string,
  companies: CompanyEvalInput[],
  config: LlmConfig
): Promise<Map<string, FitDecision>> {
  const results = new Map<string, FitDecision>();
  if (companies.length === 0) return results;

  const payload = companies.map((c) => ({
    key: c.companyKey,
    name: c.companyName,
    industry: c.industry,
    tags: compactText(c.industryTags, 180),
    employeeCount: c.employeeCount || c.size,
    location: c.location || c.country,
    revenue: c.revenue,
    products: compactText(c.products, 200),
    description: compactText(c.description || c.seoDescription, 500),
  }));

  const systemPrompt = `You are a strict B2B ICP qualification classifier.
Follow the Company-Fit Instructions carefully to evaluate each company in the batch.
Return strictly valid JSON in this exact shape:
{
  "results": [
    { "key": "<exact key from input>", "fit": "fit" | "no_fit", "reason": "<brief 1-sentence reason>" }
  ]
}
Every single input key MUST appear once in "results". Use "fit" or "no_fit" only.`;

  const userPrompt = `COMPANY-FIT INSTRUCTIONS:
${companyFitPrompt}

ICP CONTEXT SUMMARY:
${compactText(icpText, 2000)}

COMPANIES TO EVALUATE (${payload.length}):
${JSON.stringify(payload)}`;

  try {
    const raw = (await callChatJson(systemPrompt, userPrompt, config)) as {
      results?: Array<{ key?: string; fit?: string; reason?: string }>;
    };

    for (const item of raw?.results ?? []) {
      if (!item?.key) continue;
      const fit = item.fit?.toLowerCase() === "fit" ? "fit" : "no_fit";
      results.set(item.key, {
        fit,
        reason: compactText(item.reason ?? "", 200) || (fit === "fit" ? "Matches ICP criteria" : "Does not match ICP criteria"),
      });
    }
  } catch (err) {
    if (companies.length > 1) {
      const mid = Math.ceil(companies.length / 2);
      const [left, right] = await Promise.all([
        evaluateCompanyChunk(companyFitPrompt, icpText, companies.slice(0, mid), config),
        evaluateCompanyChunk(companyFitPrompt, icpText, companies.slice(mid), config),
      ]);
      left.forEach((v, k) => results.set(k, v));
      right.forEach((v, k) => results.set(k, v));
      return results;
    }
    throw err;
  }

  // Handle any missing keys by retrying just those missing items
  const missing = companies.filter((c) => !results.has(c.companyKey));
  if (missing.length > 0 && missing.length < companies.length) {
    const retry = await evaluateCompanyChunk(companyFitPrompt, icpText, missing, config);
    retry.forEach((v, k) => results.set(k, v));
  } else if (missing.length === companies.length && companies.length > 1) {
    const mid = Math.ceil(companies.length / 2);
    const [left, right] = await Promise.all([
      evaluateCompanyChunk(companyFitPrompt, icpText, companies.slice(0, mid), config),
      evaluateCompanyChunk(companyFitPrompt, icpText, companies.slice(mid), config),
    ]);
    left.forEach((v, k) => results.set(k, v));
    right.forEach((v, k) => results.set(k, v));
  }

  return results;
}

export async function evaluateCompanyBatch(
  companyFitPrompt: string,
  icpText: string,
  companies: CompanyEvalInput[]
): Promise<Map<string, FitDecision>> {
  const config = await getLlmConfig();
  if (!config.apiKey) {
    throw new Error(
      "LLM API key is not configured. Add LLM_API_KEY (or OPENAI_API_KEY / GEMINI_API_KEY) in .env or Settings."
    );
  }

  const chunkSize = 15;
  const chunks: CompanyEvalInput[][] = [];
  for (let i = 0; i < companies.length; i += chunkSize) {
    chunks.push(companies.slice(i, i + chunkSize));
  }

  const merged = new Map<string, FitDecision>();
  // Run chunks with bounded concurrency of 3
  for (let i = 0; i < chunks.length; i += 3) {
    const slice = chunks.slice(i, i + 3);
    const maps = await Promise.all(
      slice.map((ch) => evaluateCompanyChunk(companyFitPrompt, icpText, ch, config))
    );
    for (const m of maps) {
      m.forEach((v, k) => merged.set(k, v));
    }
  }
  return merged;
}

async function evaluateTitleChunk(
  titleFitPrompt: string,
  icpText: string,
  titles: TitleEvalInput[],
  config: LlmConfig
): Promise<Map<string, FitDecision>> {
  const results = new Map<string, FitDecision>();
  if (titles.length === 0) return results;

  const payload = titles.map((t) => ({
    key: t.titleKey,
    title: t.title,
    seniority: t.seniority,
    department: t.department,
  }));

  const systemPrompt = `You are a strict B2B decision-maker title classifier.
Follow the Title-Fit Instructions carefully to evaluate each job title in the batch.
Return strictly valid JSON in this exact shape:
{
  "results": [
    { "key": "<exact key from input>", "fit": "fit" | "no_fit", "reason": "<brief 1-sentence reason>" }
  ]
}
Every single input key MUST appear once in "results". Use "fit" or "no_fit" only.`;

  const userPrompt = `TITLE-FIT INSTRUCTIONS:
${titleFitPrompt}

ICP CONTEXT SUMMARY:
${compactText(icpText, 1500)}

JOB TITLES TO EVALUATE (${payload.length}):
${JSON.stringify(payload)}`;

  try {
    const raw = (await callChatJson(systemPrompt, userPrompt, config)) as {
      results?: Array<{ key?: string; fit?: string; reason?: string }>;
    };

    for (const item of raw?.results ?? []) {
      if (!item?.key) continue;
      const fit = item.fit?.toLowerCase() === "fit" ? "fit" : "no_fit";
      results.set(item.key, {
        fit,
        reason: compactText(item.reason ?? "", 200) || (fit === "fit" ? "Matches target decision-maker role" : "Outside target buyer persona"),
      });
    }
  } catch (err) {
    if (titles.length > 1) {
      const mid = Math.ceil(titles.length / 2);
      const [left, right] = await Promise.all([
        evaluateTitleChunk(titleFitPrompt, icpText, titles.slice(0, mid), config),
        evaluateTitleChunk(titleFitPrompt, icpText, titles.slice(mid), config),
      ]);
      left.forEach((v, k) => results.set(k, v));
      right.forEach((v, k) => results.set(k, v));
      return results;
    }
    throw err;
  }

  const missing = titles.filter((t) => !results.has(t.titleKey));
  if (missing.length > 0 && missing.length < titles.length) {
    const retry = await evaluateTitleChunk(titleFitPrompt, icpText, missing, config);
    retry.forEach((v, k) => results.set(k, v));
  } else if (missing.length === titles.length && titles.length > 1) {
    const mid = Math.ceil(titles.length / 2);
    const [left, right] = await Promise.all([
      evaluateTitleChunk(titleFitPrompt, icpText, titles.slice(0, mid), config),
      evaluateTitleChunk(titleFitPrompt, icpText, titles.slice(mid), config),
    ]);
    left.forEach((v, k) => results.set(k, v));
    right.forEach((v, k) => results.set(k, v));
  }

  return results;
}

export async function evaluateTitleBatch(
  titleFitPrompt: string,
  icpText: string,
  titles: TitleEvalInput[]
): Promise<Map<string, FitDecision>> {
  const config = await getLlmConfig();
  if (!config.apiKey) {
    throw new Error(
      "LLM API key is not configured. Add LLM_API_KEY (or OPENAI_API_KEY / GEMINI_API_KEY) in .env or Settings."
    );
  }

  const chunkSize = 30;
  const chunks: TitleEvalInput[][] = [];
  for (let i = 0; i < titles.length; i += chunkSize) {
    chunks.push(titles.slice(i, i + chunkSize));
  }

  const merged = new Map<string, FitDecision>();
  for (let i = 0; i < chunks.length; i += 3) {
    const slice = chunks.slice(i, i + 3);
    const maps = await Promise.all(
      slice.map((ch) => evaluateTitleChunk(titleFitPrompt, icpText, ch, config))
    );
    for (const m of maps) {
      m.forEach((v, k) => merged.set(k, v));
    }
  }
  return merged;
}

export async function testLlmConnection(override?: Partial<LlmConfig>): Promise<{
  ok: boolean;
  provider: string;
  model: string;
  message: string;
}> {
  const base = await getLlmConfig();
  const effective: LlmConfig = {
    provider: (override?.provider as LlmProvider) || base.provider,
    apiKey: override?.apiKey?.trim() || base.apiKey,
    model: override?.model?.trim() || DEFAULT_MODELS[(override?.provider as LlmProvider) || base.provider] || base.model,
    baseUrl: override?.baseUrl?.trim() || DEFAULT_BASE_URLS[(override?.provider as LlmProvider) || base.provider] || base.baseUrl,
    source: override?.apiKey ? "database" : base.source,
  };

  if (!effective.apiKey) {
    return {
      ok: false,
      provider: effective.provider,
      model: effective.model,
      message: "No API key configured.",
    };
  }

  const res = (await callChatJson(
    'Reply strictly with JSON: {"ok": true}',
    'Respond with {"ok": true}',
    effective
  )) as { ok?: boolean };

  return {
    ok: Boolean(res?.ok ?? true),
    provider: effective.provider,
    model: effective.model,
    message: "Connected successfully.",
  };
}
