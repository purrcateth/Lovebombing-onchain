import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import type { FoldRow, FoldPanelRow } from "@/lib/types";

interface RouteContext {
  params: Promise<{ id: string }>;
}

// GET /api/folds/[id] — read a fold + its panels, shaped for <FoldedLetter />.
export async function GET(_request: Request, context: RouteContext) {
  try {
    const { id: bomb_id } = await context.params;

    const { data: fold, error: foldErr } = await supabase
      .from("folds")
      .select("bomb_id, panel_count, reveal_at, created_at")
      .eq("bomb_id", bomb_id)
      .single<FoldRow>();

    if (foldErr || !fold) {
      return NextResponse.json({ error: "Fold not found" }, { status: 404 });
    }

    const { data: rows, error: panelErr } = await supabase
      .from("fold_panels")
      .select("*")
      .eq("bomb_id", bomb_id)
      .order("idx", { ascending: true })
      .returns<FoldPanelRow[]>();

    if (panelErr) {
      console.error("Supabase fold_panels read error:", panelErr);
      return NextResponse.json({ error: "Failed to read panels" }, { status: 500 });
    }

    // Map snake_case rows to the camelCase shape the component expects.
    const panels = (rows ?? []).map((p) => ({
      index: p.idx,
      role: p.role,
      status: p.status,
      contributorName: p.contributor_name ?? undefined,
      seamDataUrl: p.seam_data_url ?? undefined,
      revealedImageUrl: p.revealed_image_url ?? undefined,
    }));

    return NextResponse.json({
      bombId: fold.bomb_id,
      panelCount: fold.panel_count,
      revealAt: fold.reveal_at,
      panels,
    });
  } catch (err) {
    console.error("Read fold error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
