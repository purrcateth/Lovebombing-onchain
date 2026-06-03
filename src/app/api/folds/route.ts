import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import type { FoldPanelRole } from "@/lib/types";

// Roles inlined (not imported from @/lib/fold) to keep the Stellar SDK out of
// this server route. Index 0 = head, 1 = torso, 2 = legs; extras fall back.
const PANEL_ROLES: FoldPanelRole[] = ["head", "torso", "legs"];
const roleForIndex = (i: number): FoldPanelRole => PANEL_ROLES[i] ?? "torso";

const MAX_PANELS = 8;

// POST /api/folds — start a folded canvas for an existing bomb.
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { bomb_id, panel_count, reveal_at } = body;

    if (!bomb_id || typeof bomb_id !== "string") {
      return NextResponse.json({ error: "bomb_id is required" }, { status: 400 });
    }

    const panelCount =
      Number.isInteger(panel_count) && panel_count > 0 && panel_count <= MAX_PANELS
        ? panel_count
        : 3;
    const revealAt =
      Number.isFinite(reveal_at) && reveal_at > 0 ? Math.floor(reveal_at) : 0;

    // The bomb must exist before we fold it.
    const { data: bomb, error: bombErr } = await supabase
      .from("bombs")
      .select("id")
      .eq("id", bomb_id)
      .single();
    if (bombErr || !bomb) {
      return NextResponse.json({ error: "Lovebomb not found" }, { status: 404 });
    }

    const { error: foldErr } = await supabase.from("folds").insert({
      bomb_id,
      panel_count: panelCount,
      reveal_at: revealAt,
    });
    if (foldErr) {
      // 23505 = unique_violation: a fold already exists for this bomb.
      if (foldErr.code === "23505") {
        return NextResponse.json(
          { error: "This lovebomb is already folded.", code: "FOLD_EXISTS" },
          { status: 409 }
        );
      }
      console.error("Supabase fold insert error:", foldErr);
      return NextResponse.json(
        {
          error: "Failed to start fold",
          details: foldErr.message,
          code: foldErr.code,
          hint: foldErr.hint,
        },
        { status: 500 }
      );
    }

    const panels = Array.from({ length: panelCount }, (_, i) => ({
      bomb_id,
      idx: i,
      role: roleForIndex(i),
      status: "empty",
    }));
    const { error: panelErr } = await supabase.from("fold_panels").insert(panels);
    if (panelErr) {
      console.error("Supabase fold_panels insert error:", panelErr);
      return NextResponse.json(
        {
          error: "Failed to create panels",
          details: panelErr.message,
          code: panelErr.code,
          hint: panelErr.hint,
        },
        { status: 500 }
      );
    }

    return NextResponse.json({ bomb_id, panel_count: panelCount, reveal_at: revealAt });
  } catch (err) {
    console.error("Start fold error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
