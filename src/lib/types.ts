export type CanvasSize = "square" | "landscape" | "vertical";

export interface CanvasSizeSpec {
  id: CanvasSize;
  label: string;
  subtitle: string;
  width: number;
  height: number;
  aspectLabel: string;
}

export const CANVAS_SIZES: Record<CanvasSize, CanvasSizeSpec> = {
  square: {
    id: "square",
    label: "Square",
    subtitle: "Polaroid",
    width: 1080,
    height: 1080,
    aspectLabel: "1:1",
  },
  landscape: {
    id: "landscape",
    label: "Landscape",
    subtitle: "Screen",
    width: 1920,
    height: 1080,
    aspectLabel: "16:9",
  },
  vertical: {
    id: "vertical",
    label: "Vertical",
    subtitle: "Phone",
    width: 1080,
    height: 1920,
    aspectLabel: "9:16",
  },
};

export interface Bomb {
  id: string;
  creator_name: string;
  creator_wallet?: string | null;
  canvas_json: object;
  canvas_size?: CanvasSize | null;
  thumbnail_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface BombLayer {
  id: string;
  bomb_id: string;
  contributor_name: string;
  contributor_wallet?: string | null;
  canvas_json: object;
  beat_data?: BeatPattern | null;
  created_at: string;
}

// ─── The Folded Letter (on-chain exquisite corpse) ───────────────────
// Kept as plain string-literal unions here (no import from fold.ts) so this
// module stays free of the Stellar SDK and safe to import in server routes.
export type FoldPanelRole = "head" | "torso" | "legs";
export type FoldPanelStatus = "empty" | "sealed" | "revealed";

export interface FoldRow {
  bomb_id: string;
  panel_count: number;
  reveal_at: number; // unix seconds; 0 = unfold once sealed shut
  created_at: string;
}

export interface FoldPanelRow {
  id: string;
  bomb_id: string;
  idx: number;
  role: FoldPanelRole;
  status: FoldPanelStatus;
  contributor_name?: string | null;
  contributor_wallet?: string | null;
  seam_data_url?: string | null;
  revealed_image_url?: string | null;
  committed_at?: string | null;
  revealed_at?: string | null;
}

export interface BeatPattern {
  bpm: number;
  steps: number;
  tracks: BeatTrack[];
  _recordings?: Record<string, string>; // instrumentKey → base64 WAV data
}

export interface BeatTrack {
  name: string;
  instrument: string;
  pattern: boolean[];
  volume: number;
}

export interface StickerCategory {
  name: string;
  stickers: StickerItem[];
}

export interface StickerItem {
  name: string;
  src: string;
}
