import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { getCampaign } from "@/lib/pipeline";
import { Campaign } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const existing = await getCampaign(id);
    if (!existing) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }

    const res = await query<Campaign>(
      `
      UPDATE campaigns
      SET
        stop_requested = TRUE,
        status = CASE WHEN status = 'completed' THEN 'completed' ELSE 'paused' END,
        updated_at = NOW()
      WHERE id = $1
      RETURNING *
      `,
      [id]
    );

    return NextResponse.json({ campaign: res.rows[0] });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to pause campaign";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
