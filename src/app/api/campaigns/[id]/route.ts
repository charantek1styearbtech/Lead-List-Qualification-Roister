import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getLlmConfig } from "@/lib/llm";
import { getCampaign } from "@/lib/pipeline";
import { Campaign, ParseErrorRow } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const campaign = await getCampaign(id);
    if (!campaign) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }

    const [errorsRes, llmConfig] = await Promise.all([
      query<ParseErrorRow>(
        "SELECT id, campaign_id, row_number, raw_snippet, error_message FROM campaign_parse_errors WHERE campaign_id = $1 ORDER BY row_number ASC LIMIT 100",
        [id]
      ),
      getLlmConfig(),
    ]);

    return NextResponse.json({
      campaign,
      parseErrors: errorsRes.rows,
      llmConfigured: Boolean(llmConfig.apiKey),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to fetch campaign";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const existing = await getCampaign(id);
    if (!existing) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }

    const name = body?.name !== undefined ? String(body.name).trim() : existing.name;
    const companyFitPrompt =
      body?.company_fit_prompt !== undefined
        ? String(body.company_fit_prompt)
        : existing.company_fit_prompt;
    const titleFitPrompt =
      body?.title_fit_prompt !== undefined
        ? String(body.title_fit_prompt)
        : existing.title_fit_prompt;

    const res = await query<Campaign>(
      `
      UPDATE campaigns
      SET name = $2, company_fit_prompt = $3, title_fit_prompt = $4, updated_at = NOW()
      WHERE id = $1
      RETURNING *
      `,
      [id, name, companyFitPrompt, titleFitPrompt]
    );

    return NextResponse.json({ campaign: res.rows[0] });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update campaign";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    await query("DELETE FROM campaigns WHERE id = $1", [id]);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to delete campaign";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
