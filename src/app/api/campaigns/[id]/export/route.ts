import { NextRequest, NextResponse } from "next/server";
import { cleanCompanyName, cleanFirstName } from "@/lib/cleaning";
import { query } from "@/lib/db";
import { getCampaign } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

function csvCell(value: string | null | undefined): string {
  const s = String(value ?? "");
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const campaign = await getCampaign(id);
    if (!campaign) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }

    const scope = req.nextUrl.searchParams.get("scope") ?? "qualified";
    const whereClause =
      scope === "all"
        ? "campaign_id = $1"
        : "campaign_id = $1 AND status = 'qualified'";

    const res = await query<{
      normalized_email: string | null;
      raw_email: string | null;
      clean_first_name: string | null;
      raw_first_name: string | null;
      raw_last_name: string | null;
      title: string | null;
      seniority: string | null;
      department: string | null;
      clean_company_name: string | null;
      raw_company_name: string | null;
      company_website: string | null;
      company_industry: string | null;
      company_employee_count: string | null;
      company_location: string | null;
      linkedin: string | null;
      company_fit: string | null;
      company_fit_reason: string | null;
      title_fit: string | null;
      title_fit_reason: string | null;
      status: string;
      drop_reason: string | null;
    }>(
      `
      SELECT
        normalized_email, raw_email, clean_first_name, raw_first_name, raw_last_name,
        title, seniority, department, clean_company_name, raw_company_name,
        company_website, company_industry, company_employee_count, company_location,
        linkedin, company_fit, company_fit_reason, title_fit, title_fit_reason,
        status, drop_reason
      FROM campaign_leads
      WHERE ${whereClause}
      ORDER BY row_number ASC, id ASC
      `,
      [id]
    );

    const headers = [
      "Email",
      "First Name",
      "Last Name",
      "Title",
      "Company",
      "Company Website",
      "Company Industry",
      "Company Employee Count",
      "Company Location",
      "Seniority",
      "Department",
      "LinkedIn",
      "Company Fit",
      "Company Fit Reason",
      "Title Fit",
      "Title Fit Reason",
      "Status",
      "Drop Reason",
    ];

    const lines: string[] = [headers.join(",")];
    for (const row of res.rows) {
      const firstName =
        row.clean_first_name || cleanFirstName(row.raw_first_name);
      const companyName =
        row.clean_company_name || cleanCompanyName(row.raw_company_name);
      lines.push(
        [
          row.normalized_email || row.raw_email,
          firstName,
          row.raw_last_name,
          row.title,
          companyName,
          row.company_website,
          row.company_industry,
          row.company_employee_count,
          row.company_location,
          row.seniority,
          row.department,
          row.linkedin,
          row.company_fit,
          row.company_fit_reason,
          row.title_fit,
          row.title_fit_reason,
          row.status,
          row.drop_reason,
        ]
          .map(csvCell)
          .join(",")
      );
    }

    const safeSlug = campaign.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const filename = `${safeSlug || "campaign"}-${scope === "all" ? "all-leads" : "qualified-leads"}.csv`;

    return new NextResponse(lines.join("\r\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to export CSV";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
