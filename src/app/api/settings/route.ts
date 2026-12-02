import { NextRequest, NextResponse } from "next/server";
import {
  DB_COOKIE_MODE,
  DB_COOKIE_URL,
  ensureSchemaForUrl,
  maskDatabaseUrl,
  query,
  resolveActiveDatabase,
  testDatabaseConnection,
} from "@/lib/db";
import { getLlmConfig, testLlmConnection } from "@/lib/llm";

export const dynamic = "force-dynamic";

function maskKey(key: string): string {
  if (!key) return "";
  if (key.length <= 8) return "****";
  return `${key.slice(0, 4)}...${key.slice(-4)}`;
}

async function buildStatusPayload() {
  const activeDb = await resolveActiveDatabase();
  const hasEnvDefault = Boolean(process.env.DATABASE_URL?.trim());

  let dbConnected = false;
  let dbError: string | undefined;

  if (activeDb.disconnected) {
    dbConnected = false;
    dbError = "Disconnected by user.";
  } else if (!activeDb.connectionString) {
    dbConnected = false;
    dbError = "No PostgreSQL connection string configured.";
  } else {
    try {
      await query("SELECT 1");
      dbConnected = true;
    } catch (err) {
      dbConnected = false;
      dbError = err instanceof Error ? err.message : "Database check failed";
    }
  }

  const llm = await getLlmConfig();
  return {
    database: {
      connected: dbConnected,
      disconnected: activeDb.disconnected,
      source: activeDb.source,
      maskedUrl: maskDatabaseUrl(activeDb.connectionString),
      hasEnvDefault,
      error: dbError,
    },
    llm: {
      configured: Boolean(llm.apiKey),
      provider: llm.provider,
      model: llm.model,
      baseUrl: llm.baseUrl,
      source: llm.source,
      maskedKey: maskKey(llm.apiKey),
    },
  };
}

export async function GET() {
  try {
    const payload = await buildStatusPayload();
    return NextResponse.json(payload);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Settings check failed";
    return NextResponse.json(
      {
        database: { connected: false, disconnected: false, source: "none", error: message },
        llm: { configured: false },
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = String(body?.action ?? "");

    if (action === "db_test") {
      const result = await testDatabaseConnection(
        typeof body?.databaseUrl === "string" ? body.databaseUrl : undefined,
        false
      );
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }

    if (action === "db_connect") {
      const databaseUrl = String(body?.databaseUrl ?? "").trim();
      if (!databaseUrl) {
        return NextResponse.json(
          { error: "PostgreSQL connection URL is required." },
          { status: 400 }
        );
      }
      const check = await testDatabaseConnection(databaseUrl, true);
      if (!check.ok) {
        return NextResponse.json({ error: check.message }, { status: 400 });
      }
      await ensureSchemaForUrl(databaseUrl);

      const llm = await getLlmConfig();
      const res = NextResponse.json({
        ok: true,
        message: check.message,
        database: {
          connected: true,
          disconnected: false,
          source: "cookie",
          maskedUrl: maskDatabaseUrl(databaseUrl),
          hasEnvDefault: Boolean(process.env.DATABASE_URL?.trim()),
        },
        llm: {
          configured: Boolean(llm.apiKey),
          provider: llm.provider,
          model: llm.model,
          baseUrl: llm.baseUrl,
          source: llm.source,
          maskedKey: maskKey(llm.apiKey),
        },
      });
      res.cookies.set(DB_COOKIE_URL, databaseUrl, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 30,
      });
      res.cookies.delete(DB_COOKIE_MODE);
      return res;
    }

    if (action === "db_disconnect") {
      const llm = await getLlmConfig();
      const res = NextResponse.json({
        ok: true,
        message: "Database disconnected.",
        database: {
          connected: false,
          disconnected: true,
          source: "none",
          maskedUrl: "",
          hasEnvDefault: Boolean(process.env.DATABASE_URL?.trim()),
          error: "Disconnected by user.",
        },
        llm: {
          configured: Boolean(llm.apiKey),
          provider: llm.provider,
          model: llm.model,
          baseUrl: llm.baseUrl,
          source: llm.source,
          maskedKey: maskKey(llm.apiKey),
        },
      });
      res.cookies.delete(DB_COOKIE_URL);
      res.cookies.set(DB_COOKIE_MODE, "disconnected", {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 30,
      });
      return res;
    }

    if (action === "db_reset") {
      const envUrl = process.env.DATABASE_URL?.trim();
      let dbConnected = false;
      let dbError: string | undefined;
      if (envUrl) {
        const check = await testDatabaseConnection(envUrl, true);
        dbConnected = check.ok;
        if (!check.ok) dbError = check.message;
      } else {
        dbError = "No DATABASE_URL configured in .env.";
      }

      const llm = await getLlmConfig();
      const res = NextResponse.json({
        ok: true,
        message: envUrl ? "Reverted to .env database." : "Cleared custom database override.",
        database: {
          connected: dbConnected,
          disconnected: false,
          source: envUrl ? "env" : "none",
          maskedUrl: maskDatabaseUrl(envUrl),
          hasEnvDefault: Boolean(envUrl),
          error: dbError,
        },
        llm: {
          configured: Boolean(llm.apiKey),
          provider: llm.provider,
          model: llm.model,
          baseUrl: llm.baseUrl,
          source: llm.source,
          maskedKey: maskKey(llm.apiKey),
        },
      });
      res.cookies.delete(DB_COOKIE_URL);
      res.cookies.delete(DB_COOKIE_MODE);
      return res;
    }

    if (action === "clear") {
      await query(
        "DELETE FROM app_settings WHERE key IN ('llm_provider', 'llm_api_key', 'llm_model', 'llm_base_url')"
      );
      const llm = await getLlmConfig();
      return NextResponse.json({
        ok: true,
        llm: {
          configured: Boolean(llm.apiKey),
          provider: llm.provider,
          model: llm.model,
          baseUrl: llm.baseUrl,
          source: llm.source,
          maskedKey: maskKey(llm.apiKey),
        },
      });
    }

    if (action === "test") {
      const result = await testLlmConnection({
        provider: body?.provider,
        apiKey: body?.apiKey,
        model: body?.model,
        baseUrl: body?.baseUrl,
      });
      return NextResponse.json(result);
    }

    const entries: Array<[string, string]> = [
      ["llm_provider", String(body?.provider ?? "openai").trim()],
      ["llm_model", String(body?.model ?? "").trim()],
      ["llm_base_url", String(body?.baseUrl ?? "").trim()],
    ];

    if (typeof body?.apiKey === "string" && body.apiKey.trim()) {
      entries.push(["llm_api_key", body.apiKey.trim()]);
    }

    for (const [k, v] of entries) {
      await query(
        `
        INSERT INTO app_settings (key, value, updated_at)
        VALUES ($1, $2, NOW())
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
        `,
        [k, v]
      );
    }

    const llm = await getLlmConfig();
    return NextResponse.json({
      ok: true,
      llm: {
        configured: Boolean(llm.apiKey),
        provider: llm.provider,
        model: llm.model,
        baseUrl: llm.baseUrl,
        source: llm.source,
        maskedKey: maskKey(llm.apiKey),
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save settings";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
