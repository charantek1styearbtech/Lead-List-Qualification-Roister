import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { generatePromptsFromIcp } from "@/lib/llm";
import { extractPdfText } from "@/lib/pdf";
import { getCampaign } from "@/lib/pipeline";
import { Campaign } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const existing = await getCampaign(id);
    if (!existing) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }

    const contentType = req.headers.get("content-type") ?? "";
    let icpText = existing.icp_text ?? "";
    let icpFilename = existing.icp_filename;

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "ICP PDF file is required" }, { status: 400 });
      }
      icpFilename = file.name;
      const arrayBuffer = await file.arrayBuffer();
      icpText = await extractPdfText(arrayBuffer);
      if (!icpText.trim()) {
        return NextResponse.json(
          { error: "Could not extract readable text from the uploaded PDF." },
          { status: 400 }
        );
      }
    } else {
      const body = await req.json().catch(() => ({}));
      if (body?.icpText) {
        icpText = String(body.icpText);
      }
      if (!icpText.trim()) {
        return NextResponse.json(
          { error: "No ICP text available to regenerate prompts" },
          { status: 400 }
        );
      }
    }

    const generated = await generatePromptsFromIcp(icpText);

    const res = await query<Campaign>(
      `
      UPDATE campaigns
      SET
        icp_filename = $2,
        icp_text = $3,
        company_fit_prompt = $4,
        title_fit_prompt = $5,
        status = CASE WHEN current_stage IN ('clean', 'company_fit') AND status IN ('uploading', 'prompts_ready') THEN 'prompts_ready' ELSE status END,
        updated_at = NOW()
      WHERE id = $1
      RETURNING *
      `,
      [
        id,
        icpFilename,
        icpText,
        generated.companyFitPrompt,
        generated.titleFitPrompt,
      ]
    );

    return NextResponse.json({
      campaign: res.rows[0],
      usedFallback: generated.usedFallback,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to process ICP PDF";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
