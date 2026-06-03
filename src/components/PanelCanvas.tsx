"use client";

/**
 * PanelCanvas — a focused, Fabric.js drawing surface for ONE fold panel.
 *
 * It mirrors the main CanvasEditor's engine (pencil, stickers, image upload,
 * move/delete) but strips away the bomb-level machinery (beats, timelapse,
 * save/share, collaborative layers). Each fold panel is one small composition
 * — head, torso, or legs — that gets exported to a PNG when the artist seals.
 *
 * Exposes a { getDataUrl, clear } handle so <FoldRoom /> can grab the artwork
 * at seal time, exactly like the old DrawPad it replaces.
 */

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import * as fabric from "fabric";
import { stickerCategories } from "@/lib/stickers";
import type { StickerCategory } from "@/lib/types";

export interface PanelCanvasHandle {
  getDataUrl: () => string;
  clear: () => void;
}

const PAD_W = 640;
const PAD_H = 280;
const MAX_OBJECTS = 60;
const MAX_IMAGE_SIZE = 15 * 1024 * 1024; // 15MB

type Tool = "draw" | "move" | "eraser";

const COLORS = [
  "#2B2118", "#9B2D2D", "#C0463F", "#E0A458",
  "#3A7D44", "#2E5E8C", "#6B4E9B", "#FFFFFF",
];

const blobToDataURL = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(new Error("read failed"));
    r.readAsDataURL(blob);
  });

const PanelCanvas = forwardRef<PanelCanvasHandle, { role?: string }>(
  function PanelCanvas(_props, ref) {
    const elRef = useRef<HTMLCanvasElement>(null);
    const fabricRef = useRef<fabric.Canvas | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const [tool, setTool] = useState<Tool>("draw");
    const [color, setColor] = useState("#2B2118");
    const [stickers, setStickers] = useState<StickerCategory[]>(stickerCategories);
    const [stickersOpen, setStickersOpen] = useState(false);

    // ── Init Fabric once ──
    useEffect(() => {
      if (!elRef.current) return;
      const canvas = new fabric.Canvas(elRef.current, {
        width: PAD_W,
        height: PAD_H,
        backgroundColor: "#FFFFFF",
        isDrawingMode: true,
      });
      fabricRef.current = canvas;
      canvas.freeDrawingBrush = new fabric.PencilBrush(canvas);
      canvas.freeDrawingBrush.color = color;
      canvas.freeDrawingBrush.width = 4;
      return () => {
        canvas.dispose();
        fabricRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // ── React to tool / color changes ──
    useEffect(() => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      canvas.isDrawingMode = tool === "draw" || tool === "eraser";
      canvas.selection = tool === "move";
      if (canvas.freeDrawingBrush) {
        canvas.freeDrawingBrush.color = tool === "eraser" ? "#FFFFFF" : color;
        canvas.freeDrawingBrush.width = tool === "eraser" ? 18 : 4;
      }
    }, [tool, color]);

    // ── Load sticker library ──
    useEffect(() => {
      (async () => {
        try {
          const res = await fetch("/api/stickers");
          if (!res.ok) return;
          const payload = (await res.json()) as { categories?: StickerCategory[] };
          if (payload.categories?.length) setStickers(payload.categories);
        } catch {
          /* keep fallback */
        }
      })();
    }, []);

    useImperativeHandle(ref, () => ({
      getDataUrl: () => {
        const canvas = fabricRef.current;
        if (!canvas) return "";
        return canvas.toDataURL({ format: "png", multiplier: 1 });
      },
      clear: () => {
        const canvas = fabricRef.current;
        if (!canvas) return;
        canvas.remove(...canvas.getObjects());
        canvas.backgroundColor = "#FFFFFF";
        canvas.renderAll();
      },
    }));

    const atCapacity = () => {
      const canvas = fabricRef.current;
      if (!canvas) return true;
      if (canvas.getObjects().length >= MAX_OBJECTS) {
        alert("This panel is full — remove something first.");
        return true;
      }
      return false;
    };

    const addSticker = useCallback(async (src: string) => {
      const canvas = fabricRef.current;
      if (!canvas || atCapacity()) return;
      try {
        const img = await fabric.FabricImage.fromURL(src, { crossOrigin: "anonymous" });
        const target = 110;
        const s = Math.min(target / (img.width || target), target / (img.height || target));
        img.set({
          scaleX: s,
          scaleY: s,
          left: PAD_W / 2 - ((img.width || 0) * s) / 2,
          top: PAD_H / 2 - ((img.height || 0) * s) / 2,
        });
        canvas.add(img);
        canvas.setActiveObject(img);
        canvas.renderAll();
        setTool("move");
        setStickersOpen(false);
      } catch {
        alert("Couldn't load that sticker.");
      }
    }, []);

    const onUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      const canvas = fabricRef.current;
      if (!file || !canvas || atCapacity()) return;
      if (file.size > MAX_IMAGE_SIZE) {
        alert("Image is too large (max 15MB).");
        return;
      }
      try {
        // Data-URL so the artwork is self-contained when exported / sealed.
        const url = await blobToDataURL(file);
        const img = await fabric.FabricImage.fromURL(url);
        const max = Math.min(PAD_W, PAD_H) * 0.7;
        const s = Math.min(max / (img.width || max), max / (img.height || max), 1);
        img.set({
          scaleX: s,
          scaleY: s,
          left: PAD_W / 2 - ((img.width || 0) * s) / 2,
          top: PAD_H / 2 - ((img.height || 0) * s) / 2,
        });
        canvas.add(img);
        canvas.setActiveObject(img);
        canvas.renderAll();
        setTool("move");
      } catch {
        alert("Couldn't load that image.");
      }
    }, []);

    const deleteSelected = () => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const active = canvas.getActiveObjects();
      active.forEach((o) => canvas.remove(o));
      canvas.discardActiveObject();
      canvas.renderAll();
    };

    const allStickers = stickers.flatMap((c) => c.stickers);

    return (
      <div style={wrap}>
        {/* Toolbar */}
        <div style={toolbar}>
          <button style={tool === "draw" ? toolBtnActive : toolBtn} onClick={() => setTool("draw")}>✏️ Draw</button>
          <button style={tool === "move" ? toolBtnActive : toolBtn} onClick={() => setTool("move")}>✋ Move</button>
          <button style={tool === "eraser" ? toolBtnActive : toolBtn} onClick={() => setTool("eraser")}>Eraser</button>
          <span style={divider} />
          <div style={swatches}>
            {COLORS.map((c) => (
              <button
                key={c}
                onClick={() => { setColor(c); setTool("draw"); }}
                title={c}
                style={{
                  ...swatch,
                  background: c,
                  outline: color === c ? "2px solid #2B2118" : "1px solid #999",
                }}
              />
            ))}
          </div>
          <span style={divider} />
          <button style={toolBtn} onClick={() => setStickersOpen((v) => !v)}>🌟 Stickers</button>
          <button style={toolBtn} onClick={() => fileInputRef.current?.click()}>🖼️ Upload</button>
          <button style={toolBtn} onClick={deleteSelected}>🗑️ Delete</button>
          <input ref={fileInputRef} type="file" accept="image/*" onChange={onUpload} style={{ display: "none" }} />
        </div>

        {/* Sticker tray */}
        {stickersOpen && (
          <div style={tray}>
            {allStickers.length === 0 ? (
              <span style={{ fontSize: 13, opacity: 0.6, padding: 8 }}>
                No stickers found in /public/stickers.
              </span>
            ) : (
              allStickers.map((s) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={s.src}
                  src={s.src}
                  alt={s.name}
                  onClick={() => addSticker(s.src)}
                  style={stickerThumb}
                />
              ))
            )}
          </div>
        )}

        {/* The canvas */}
        <canvas
          ref={elRef}
          style={{
            width: "100%",
            maxWidth: `${PAD_W}px`,
            aspectRatio: `${PAD_W} / ${PAD_H}`,
            border: "1px solid #2B2118",
            boxShadow: "3px 3px 0 rgba(0,0,0,0.3)",
            touchAction: "none",
          }}
        />
      </div>
    );
  }
);

export default PanelCanvas;

// ─── Styles ───
const FONT = "'ChiKareGo2', 'VT323', monospace";
const wrap: React.CSSProperties = { display: "flex", flexDirection: "column", gap: "8px" };
const toolbar: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "5px",
  padding: "7px 9px",
  background: "#a8c9e3",
  border: "1px solid #2B2118",
  boxShadow: "2px 2px 0 rgba(0,0,0,0.3)",
};
const toolBtn: React.CSSProperties = {
  fontFamily: FONT,
  fontSize: "14px",
  padding: "3px 9px",
  background: "#FCF8EF",
  border: "1px solid #2B2118",
  cursor: "pointer",
};
const toolBtnActive: React.CSSProperties = {
  ...toolBtn,
  background: "#2B2118",
  color: "#FCF8EF",
};
const divider: React.CSSProperties = { width: 1, height: 18, background: "#2B2118", opacity: 0.4 };
const swatches: React.CSSProperties = { display: "flex", gap: "3px" };
const swatch: React.CSSProperties = { width: 18, height: 18, border: "none", cursor: "pointer", padding: 0 };
const tray: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: "4px",
  maxHeight: "140px",
  overflowY: "auto",
  padding: "6px",
  background: "#FCF8EF",
  border: "1px solid #2B2118",
};
const stickerThumb: React.CSSProperties = {
  width: 46,
  height: 46,
  objectFit: "contain",
  cursor: "grab",
  background: "#FFFFFF",
  border: "1px solid #ccc",
  padding: 2,
};
