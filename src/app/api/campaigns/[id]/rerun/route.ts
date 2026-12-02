import { NextRequest, NextResponse } from "next/server";
import { getCampaign, resetCampaignForRerun } from "@/lib/pipeline";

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

    const body = await req.json().catch(() => ({}));
    const scope = body?.scope === "title_only" ? "title_only" : "all";
    const campaign = await resetCampaignForRerun(id, scope);
    return NextResponse.json({ campaign });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to reset campaign";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
