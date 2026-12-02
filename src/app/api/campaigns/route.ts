import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { Campaign } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const res = await query<Campaign>(
      "SELECT * FROM campaigns ORDER BY created_at DESC"
    );
    return NextResponse.json({ campaigns: res.rows });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load campaigns";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const name = String(body?.name ?? "").trim();
    const csvFilename = body?.csvFilename ? String(body.csvFilename).trim() : null;

    if (!name) {
      return NextResponse.json({ error: "Campaign name is required" }, { status: 400 });
    }

    const id = randomUUID();
    const res = await query<Campaign>(
      `
      INSERT INTO campaigns (id, name, status, current_stage, csv_filename)
      VALUES ($1, $2, 'uploading', 'import', $3)
      RETURNING *
      `,
      [id, name, csvFilename]
    );

    return NextResponse.json({ campaign: res.rows[0] }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create campaign";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
