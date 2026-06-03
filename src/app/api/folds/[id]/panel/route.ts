import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

interface RouteContext {
  params: Promise<{ id: string }>;
}

// PATCH /api/folds/[id]/panel — mirror an on-chain seal or reveal into the
// read model. Called from <FoldedLetter /> after the contract tx succeeds, so
// this only persists the public images; the chain remains the source of truth.
//
// Body: { index, action: "seal" | "reveal", contributor_name?, contributor_wallet?,
//         seam_data_url?, revealed_image_url? }
export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { id: bomb_id } = await context.params;
    const body = await request.json();
    const { index, action } = body;

    if (!Number.isInteger(index) || index < 0) {
      return NextResponse.json({ error: "index is required" }, { status: 400 });
    }

    if (action === "seal") {
      const update: Record<string, unknown> = {
        status: "sealed",
        committed_at: new Date().toISOString(),
      };
      if (typeof body.contributor_name === "string") {
        update.contributor_name = body.contributor_name.trim().slice(0, 30);
      }
      if (typeof body.contributor_wallet === "string") {
        update.contributor_wallet = body.contributor_wallet;
      }
      if (typeof body.seam_data_url === "string") {
        update.seam_data_url = body.seam_data_url;
      }

      // Only an 'empty' panel can be sealed — guards against double-seals.
      const { data, error } = await supabase
        .from("fold_panels")
        .update(update)
        .eq("bomb_id", bomb_id)
        .eq("idx", index)
        .eq("status", "empty")
        .select("id");

      if (error) {
        console.error("Supabase seal update error:", error);
        return NextResponse.json({ error: "Failed to seal panel" }, { status: 500 });
      }
      if (!data || data.length === 0) {
        return NextResponse.json(
          { error: "Panel is not open for sealing.", code: "PANEL_NOT_OPEN" },
          { status: 409 }
        );
      }
      return NextResponse.json({ ok: true });
    }

    if (action === "reveal") {
      const update: Record<string, unknown> = {
        status: "revealed",
        revealed_at: new Date().toISOString(),
      };
      if (typeof body.revealed_image_url === "string") {
        update.revealed_image_url = body.revealed_image_url;
      }

      // Only a 'sealed' panel can be revealed.
      const { data, error } = await supabase
        .from("fold_panels")
        .update(update)
        .eq("bomb_id", bomb_id)
        .eq("idx", index)
        .eq("status", "sealed")
        .select("id");

      if (error) {
        console.error("Supabase reveal update error:", error);
        return NextResponse.json({ error: "Failed to reveal panel" }, { status: 500 });
      }
      if (!data || data.length === 0) {
        return NextResponse.json(
          { error: "Panel is not sealed.", code: "PANEL_NOT_SEALED" },
          { status: 409 }
        );
      }
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json(
      { error: "action must be 'seal' or 'reveal'" },
      { status: 400 }
    );
  } catch (err) {
    console.error("Update panel error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
