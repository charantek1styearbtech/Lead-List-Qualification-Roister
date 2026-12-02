import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getCampaign, processNextBatch } from "@/lib/pipeline";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    const existing = await getCampaign(id);
    if (!existing) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }

    if (body?.resume || body?.start) {
      await query(
        `
        UPDATE campaigns
        SET stop_requested = FALSE, error_message = NULL, status = 'processing', updated_at = NOW()
        WHERE id = $1
        `,
        [id]
      );
    }

    const result = await processNextBatch(id);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Batch processing failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
