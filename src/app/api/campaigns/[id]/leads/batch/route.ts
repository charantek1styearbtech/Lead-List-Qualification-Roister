import { NextRequest, NextResponse } from "next/server";
import { getCampaign, ingestLeadsBatch } from "@/lib/pipeline";
import { IncomingLeadInput } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const campaign = await getCampaign(id);
    if (!campaign) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }

    const body = await req.json();
    const leads = Array.isArray(body?.leads) ? (body.leads as IncomingLeadInput[]) : [];
    const parseErrors = Array.isArray(body?.parseErrors) ? body.parseErrors : [];
    const isFinalBatch = Boolean(body?.isFinalBatch);

    const updated = await ingestLeadsBatch(id, leads, parseErrors, isFinalBatch);
    return NextResponse.json({ campaign: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to import leads batch";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
