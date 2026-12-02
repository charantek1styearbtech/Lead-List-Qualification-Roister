import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { LeadRow } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const sp = req.nextUrl.searchParams;
    const page = Math.max(1, Number(sp.get("page") ?? 1) || 1);
    const pageSize = Math.min(200, Math.max(10, Number(sp.get("pageSize") ?? 50) || 50));
    const companyFit = sp.get("companyFit") ?? "all";
    const titleFit = sp.get("titleFit") ?? "all";
    const status = sp.get("status") ?? "all";
    const search = (sp.get("search") ?? "").trim();

    const whereClauses: string[] = ["campaign_id = $1"];
    const params: unknown[] = [id];
    let idx = 2;

    if (companyFit !== "all") {
      whereClauses.push(`company_fit = $${idx++}`);
      params.push(companyFit);
    }

    if (titleFit !== "all") {
      whereClauses.push(`title_fit = $${idx++}`);
      params.push(titleFit);
    }

    if (status !== "all") {
      whereClauses.push(`status = $${idx++}`);
      params.push(status);
    }

    if (search) {
      whereClauses.push(
        `(normalized_email ILIKE $${idx} OR raw_first_name ILIKE $${idx} OR clean_first_name ILIKE $${idx} OR raw_last_name ILIKE $${idx} OR raw_company_name ILIKE $${idx} OR clean_company_name ILIKE $${idx} OR title ILIKE $${idx})`
      );
      params.push(`%${search}%`);
      idx++;
    }

    const whereSql = whereClauses.join(" AND ");
    const offset = (page - 1) * pageSize;

    const [countRes, rowsRes] = await Promise.all([
      query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM campaign_leads WHERE ${whereSql}`,
        params
      ),
      query<LeadRow>(
        `
        SELECT
          id, campaign_id, row_number, raw_first_name, raw_last_name, raw_full_name,
          clean_first_name, clean_company_name, title, seniority, department,
          raw_email, normalized_email, company_key, title_key, raw_company_name,
          company_website, company_industry, company_employee_count, company_location,
          linkedin, company_fit, company_fit_reason, title_fit, title_fit_reason,
          status, drop_reason
        FROM campaign_leads
        WHERE ${whereSql}
        ORDER BY row_number ASC, id ASC
        LIMIT $${idx} OFFSET $${idx + 1}
        `,
        [...params, pageSize, offset]
      ),
    ]);

    return NextResponse.json({
      leads: rowsRes.rows,
      total: countRes.rows[0]?.total ?? 0,
      page,
      pageSize,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load leads";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
