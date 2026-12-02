import { Pool } from "pg";
import type { PoolClient, QueryResult, QueryResultRow } from "pg";

interface PoolEntry {
  pool: Pool;
  schemaReady?: Promise<void>;
}

declare global {
  var __roisterPoolRegistry: Map<string, PoolEntry> | undefined;
}

const DB_COOKIE_URL = "roister_db_url";
const DB_COOKIE_MODE = "roister_db_mode";

function getRegistry(): Map<string, PoolEntry> {
  if (!global.__roisterPoolRegistry) {
    global.__roisterPoolRegistry = new Map<string, PoolEntry>();
  }
  return global.__roisterPoolRegistry;
}

function buildPoolForUrl(connectionString: string): Pool {
  const needsSsl =
    connectionString.includes("neon.tech") ||
    connectionString.includes("aivencloud.com") ||
    connectionString.includes("sslmode=require") ||
    process.env.DATABASE_SSL === "true";

  // Strip sslmode from the URL when enabling SSL so pg-connection-string does not
  // override `ssl: { rejectUnauthorized: false }` with strict verify-full.
  let sanitizedUrl = connectionString;
  if (needsSsl) {
    try {
      const parsed = new URL(connectionString);
      parsed.searchParams.delete("sslmode");
      sanitizedUrl = parsed.toString();
    } catch {
      sanitizedUrl = connectionString
        .replace(/([?&])sslmode=[^&]*&?/gi, "$1")
        .replace(/[?&]$/, "");
    }
  }

  return new Pool({
    connectionString: sanitizedUrl,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
  });
}

export function maskDatabaseUrl(url: string | undefined | null): string {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    if (parsed.password) {
      parsed.password = "****";
    }
    return parsed.toString();
  } catch {
    return url.replace(/:([^:@/]+)@/, ":****@");
  }
}

export async function resolveActiveDatabase(): Promise<{
  connectionString: string | null;
  source: "cookie" | "env" | "none";
  disconnected: boolean;
}> {
  try {
    const { cookies } = await import("next/headers");
    const jar = await cookies();
    const mode = jar.get(DB_COOKIE_MODE)?.value;
    if (mode === "disconnected") {
      return { connectionString: null, source: "none", disconnected: true };
    }
    const cookieUrl = jar.get(DB_COOKIE_URL)?.value?.trim();
    if (cookieUrl) {
      return { connectionString: cookieUrl, source: "cookie", disconnected: false };
    }
  } catch {
    // Outside Next.js request context (e.g. CLI scripts / tests)
  }

  const envUrl = process.env.DATABASE_URL?.trim();
  if (envUrl) {
    return { connectionString: envUrl, source: "env", disconnected: false };
  }

  return { connectionString: null, source: "none", disconnected: false };
}

function getPoolEntry(connectionString: string): PoolEntry {
  const registry = getRegistry();
  let entry = registry.get(connectionString);
  if (!entry) {
    entry = { pool: buildPoolForUrl(connectionString) };
    registry.set(connectionString, entry);
  }
  return entry;
}

export async function getPool(): Promise<Pool> {
  const active = await resolveActiveDatabase();
  if (active.disconnected) {
    throw new Error(
      "Database is disconnected. Connect a PostgreSQL database in Settings or switch back to .env default."
    );
  }
  if (!active.connectionString) {
    throw new Error(
      "DATABASE_URL is not configured. Connect a PostgreSQL (Neon) database in Settings or set DATABASE_URL in .env."
    );
  }
  return getPoolEntry(active.connectionString).pool;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS campaigns (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'uploading',
  current_stage TEXT NOT NULL DEFAULT 'import',
  stop_requested BOOLEAN NOT NULL DEFAULT FALSE,
  csv_filename TEXT,
  icp_filename TEXT,
  icp_text TEXT,
  company_fit_prompt TEXT,
  title_fit_prompt TEXT,
  used_company_fit_prompt TEXT,
  used_title_fit_prompt TEXT,
  total_imported INTEGER NOT NULL DEFAULT 0,
  parse_errors_count INTEGER NOT NULL DEFAULT 0,
  dropped_blank_email INTEGER NOT NULL DEFAULT 0,
  dropped_malformed_email INTEGER NOT NULL DEFAULT 0,
  dropped_duplicate_email INTEGER NOT NULL DEFAULT 0,
  after_cleaning INTEGER NOT NULL DEFAULT 0,
  companies_total INTEGER NOT NULL DEFAULT 0,
  companies_scored INTEGER NOT NULL DEFAULT 0,
  company_fit_count INTEGER NOT NULL DEFAULT 0,
  company_no_fit_count INTEGER NOT NULL DEFAULT 0,
  titles_total INTEGER NOT NULL DEFAULT 0,
  titles_scored INTEGER NOT NULL DEFAULT 0,
  title_fit_count INTEGER NOT NULL DEFAULT 0,
  title_no_fit_count INTEGER NOT NULL DEFAULT 0,
  dropped_personal_email INTEGER NOT NULL DEFAULT 0,
  dropped_domain_mismatch INTEGER NOT NULL DEFAULT 0,
  final_qualified_count INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS campaign_companies (
  id BIGSERIAL PRIMARY KEY,
  campaign_id UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  company_key TEXT NOT NULL,
  company_name TEXT,
  company_website TEXT,
  company_industry TEXT,
  company_industry_tags TEXT,
  company_employee_count TEXT,
  company_size TEXT,
  company_location TEXT,
  company_country TEXT,
  company_description TEXT,
  company_seo_description TEXT,
  company_products TEXT,
  company_revenue TEXT,
  fit_status TEXT NOT NULL DEFAULT 'pending',
  fit_reason TEXT,
  UNIQUE (campaign_id, company_key)
);

CREATE TABLE IF NOT EXISTS campaign_titles (
  id BIGSERIAL PRIMARY KEY,
  campaign_id UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  title_key TEXT NOT NULL,
  title TEXT,
  seniority TEXT,
  department TEXT,
  fit_status TEXT NOT NULL DEFAULT 'pending',
  fit_reason TEXT,
  UNIQUE (campaign_id, title_key)
);

CREATE TABLE IF NOT EXISTS campaign_leads (
  id BIGSERIAL PRIMARY KEY,
  campaign_id UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  row_number INTEGER NOT NULL,
  raw_first_name TEXT,
  raw_last_name TEXT,
  raw_full_name TEXT,
  clean_first_name TEXT,
  clean_company_name TEXT,
  title TEXT,
  seniority TEXT,
  department TEXT,
  raw_email TEXT,
  normalized_email TEXT,
  company_key TEXT,
  title_key TEXT,
  raw_company_name TEXT,
  company_website TEXT,
  company_industry TEXT,
  company_industry_tags TEXT,
  company_employee_count TEXT,
  company_size TEXT,
  company_location TEXT,
  company_country TEXT,
  company_description TEXT,
  company_seo_description TEXT,
  company_products TEXT,
  company_revenue TEXT,
  linkedin TEXT,
  company_fit TEXT DEFAULT 'pending',
  company_fit_reason TEXT,
  title_fit TEXT DEFAULT 'pending',
  title_fit_reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  drop_reason TEXT,
  extra_data JSONB
);

CREATE TABLE IF NOT EXISTS campaign_parse_errors (
  id BIGSERIAL PRIMARY KEY,
  campaign_id UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  row_number INTEGER NOT NULL,
  raw_snippet TEXT,
  error_message TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_leads_campaign_status ON campaign_leads (campaign_id, status);
CREATE INDEX IF NOT EXISTS idx_leads_campaign_company_key ON campaign_leads (campaign_id, company_key);
CREATE INDEX IF NOT EXISTS idx_leads_campaign_title_key ON campaign_leads (campaign_id, title_key);
CREATE INDEX IF NOT EXISTS idx_leads_campaign_email ON campaign_leads (campaign_id, normalized_email);
CREATE INDEX IF NOT EXISTS idx_leads_campaign_row ON campaign_leads (campaign_id, row_number);
CREATE INDEX IF NOT EXISTS idx_companies_campaign_fit ON campaign_companies (campaign_id, fit_status);
CREATE INDEX IF NOT EXISTS idx_titles_campaign_fit ON campaign_titles (campaign_id, fit_status);
`;

export async function ensureSchemaForUrl(connectionString: string): Promise<void> {
  const entry = getPoolEntry(connectionString);
  if (!entry.schemaReady) {
    entry.schemaReady = entry.pool
      .query(SCHEMA_SQL)
      .then(() => undefined)
      .catch((err) => {
        entry.schemaReady = undefined;
        throw err;
      });
  }
  return entry.schemaReady;
}

export async function ensureSchema(): Promise<void> {
  const active = await resolveActiveDatabase();
  if (active.disconnected) {
    throw new Error(
      "Database is disconnected. Connect a PostgreSQL database in Settings or switch back to .env default."
    );
  }
  if (!active.connectionString) {
    throw new Error(
      "DATABASE_URL is not configured. Connect a PostgreSQL (Neon) database in Settings or set DATABASE_URL in .env."
    );
  }
  return ensureSchemaForUrl(active.connectionString);
}

export async function testDatabaseConnection(
  candidateUrl?: string,
  initializeSchema = false
): Promise<{ ok: boolean; message: string; database?: string }> {
  const url = candidateUrl?.trim();
  if (!url) {
    const active = await resolveActiveDatabase();
    if (active.disconnected || !active.connectionString) {
      return {
        ok: false,
        message: "No PostgreSQL connection string provided or active.",
      };
    }
    return testDatabaseConnection(active.connectionString, initializeSchema);
  }

  if (!/^postgres(?:ql)?:\/\//i.test(url)) {
    return {
      ok: false,
      message: "Connection string must start with postgres:// or postgresql://",
    };
  }

  const tempPool = buildPoolForUrl(url);
  try {
    const res = await tempPool.query<{ db: string }>(
      "SELECT current_database() AS db"
    );
    if (initializeSchema) {
      await ensureSchemaForUrl(url);
    }
    return {
      ok: true,
      database: res.rows[0]?.db,
      message: initializeSchema
        ? `Connected to "${res.rows[0]?.db}" and verified schema.`
        : `Connected to "${res.rows[0]?.db}" successfully.`,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Database connection failed",
    };
  } finally {
    await tempPool.end().catch(() => undefined);
  }
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  const active = await resolveActiveDatabase();
  if (active.disconnected) {
    throw new Error(
      "Database is disconnected. Connect a PostgreSQL database in Settings or switch back to .env default."
    );
  }
  if (!active.connectionString) {
    throw new Error(
      "DATABASE_URL is not configured. Connect a PostgreSQL (Neon) database in Settings or set DATABASE_URL in .env."
    );
  }
  await ensureSchemaForUrl(active.connectionString);
  return getPoolEntry(active.connectionString).pool.query<T>(text, params);
}

export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const active = await resolveActiveDatabase();
  if (active.disconnected) {
    throw new Error(
      "Database is disconnected. Connect a PostgreSQL database in Settings or switch back to .env default."
    );
  }
  if (!active.connectionString) {
    throw new Error(
      "DATABASE_URL is not configured. Connect a PostgreSQL (Neon) database in Settings or set DATABASE_URL in .env."
    );
  }
  await ensureSchemaForUrl(active.connectionString);
  const client = await getPoolEntry(active.connectionString).pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export { DB_COOKIE_MODE, DB_COOKIE_URL };
