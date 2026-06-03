"use client";

/**
 * The Folded Letter — the visible half of the on-chain exquisite corpse.
 *
 * Each on-chain primitive is dressed as a tactile gesture:
 *   - a sealed panel  = a pressed WAX SEAL (commit_panel: binding + hiding)
 *   - the incoming seam = INK BLEEDING through the fold (selective disclosure)
 *   - the time-lock     = a RIBBON tied around the letter (reveal_at)
 *   - the reveal        = the letter UNFOLDING, panel by panel (reveal_panel)
 *
 * This component is pure presentation + action wiring. It owns no data source:
 * the parent supplies panel state and persists the public seam / revealed body
 * via onSealed / onRevealed. Drawing happens elsewhere — getPanelImage() hands
 * back the current canvas as a data-URL when the artist presses the seal.
 */

import { useEffect, useMemo, useState } from "react";
import { sealPanel, revealPanel, roleForIndex, type PanelRole, type SignXdr } from "@/lib/fold";

export type PanelStatus = "empty" | "sealed" | "revealed";

export interface FoldPanelState {
  index: number;
  role: PanelRole;
  status: PanelStatus;
  /** Display name of the hand that sealed it, if known. */
  contributorName?: string;
  /** Public seam strip published at commit — the next artist draws from this. */
  seamDataUrl?: string;
  /** Public panel body, available only after reveal. */
  revealedImageUrl?: string;
}

interface FoldedLetterProps {
  bombId: string;
  panels: FoldPanelState[];
  /** Unix seconds the letter unfolds; 0 = unfolds as soon as it's sealed shut. */
  revealAt: number;
  walletAddress?: string | null;
  signXdr?: SignXdr;
  /** Grab the artist's current drawing as a PNG data-URL when they seal. */
  getPanelImage?: (index: number, role: PanelRole) => Promise<string | null>;
  /** Fired after a successful on-chain seal so the parent can persist the seam. */
  onSealed?: (index: number, seamDataUrl: string, txHash: string) => void;
  /** Fired after a successful on-chain reveal so the parent can upload the body. */
  onRevealed?: (index: number, imageDataUrl: string, txHash: string) => void;
}

// ─── Aesthetic tokens (echo CanvasEditor's Mac OS retro + mail-art look) ───
const PAPER = "#FCF8EF";
const INK = "#2B2118";
const WAX = "#9B2D2D";
const FONT_TITLE = "'ChiKareGo2', 'VT323', 'Geneva', monospace";
const FONT_BODY = "'Apple Garamond', 'ChiKareGo2', 'VT323', Georgia, serif";

const ROLE_LABEL: Record<PanelRole, string> = {
  head: "the head",
  torso: "the torso",
  legs: "the legs",
};

function formatReveal(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000);
  return d.toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

export default function FoldedLetter({
  bombId,
  panels,
  revealAt,
  walletAddress,
  signXdr,
  getPanelImage,
  onSealed,
  onRevealed,
}: FoldedLetterProps) {
  const [busyIndex, setBusyIndex] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  // Panels mid-unfold animation (drives the rotateX flip).
  const [unfolding, setUnfolding] = useState<Set<number>>(new Set());

  // Live clock so the ribbon/countdown updates without a reload.
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);

  const sortedPanels = useMemo(
    () => [...panels].sort((a, b) => a.index - b.index),
    [panels]
  );
  const nextIndex = sortedPanels.find((p) => p.status === "empty")?.index ?? -1;
  const allSealed = sortedPanels.every((p) => p.status !== "empty");
  const locked = revealAt > 0 && now < revealAt;
  const canUnfold = allSealed && !locked;
  const sealedCount = sortedPanels.filter((p) => p.status !== "empty").length;

  async function handleSeal(panel: FoldPanelState) {
    if (!walletAddress || !signXdr || !getPanelImage) {
      setError("Connect your wallet to seal a panel.");
      return;
    }
    setError(null);
    setBusyIndex(panel.index);
    try {
      const image = await getPanelImage(panel.index, panel.role);
      if (!image) {
        setError("Draw your panel before sealing it.");
        return;
      }
      const res = await sealPanel({
        bombId,
        index: panel.index,
        contributorAddress: walletAddress,
        panelImageDataUrl: image,
        signXdr,
      });
      onSealed?.(panel.index, res.seamDataUrl, res.txHash);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not seal the panel.");
    } finally {
      setBusyIndex(null);
    }
  }

  async function handleReveal(panel: FoldPanelState) {
    if (!walletAddress || !signXdr) {
      setError("Connect your wallet to break the seal.");
      return;
    }
    setError(null);
    setBusyIndex(panel.index);
    try {
      const res = await revealPanel({
        bombId,
        index: panel.index,
        contributorAddress: walletAddress,
        signXdr,
      });
      // Trigger the unfold animation, then hand the body to the parent.
      setUnfolding((s) => new Set(s).add(panel.index));
      onRevealed?.(panel.index, res.imageDataUrl, res.txHash);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not unfold the panel.");
    } finally {
      setBusyIndex(null);
    }
  }

  return (
    <div style={styles.scene}>
      {/* Scoped keyframes — the paper-unfold hinge (can't live in inline styles) */}
      <style>{`
        @keyframes lbUnfold {
          0%   { transform: rotateX(0deg);   filter: brightness(1); }
          45%  { transform: rotateX(-82deg); filter: brightness(1.25); }
          55%  { transform: rotateX(-82deg); filter: brightness(1.25); }
          100% { transform: rotateX(0deg);   filter: brightness(1); }
        }
        .lb-unfolding { animation: lbUnfold 900ms cubic-bezier(0.2,0.8,0.2,1) both; }
      `}</style>
      <div style={styles.letter}>
        {/* Envelope header */}
        <div style={styles.header}>
          <span style={styles.headerTitle}>A Folded Letter</span>
          <span style={styles.headerMeta}>
            {sealedCount}/{sortedPanels.length} sealed
          </span>
        </div>

        {/* Ribbon: the letter cannot be unfolded until the time-lock passes */}
        {locked && (
          <div style={styles.ribbon}>
            <span style={styles.ribbonText}>
              Tied shut · unfolds {formatReveal(revealAt)}
            </span>
          </div>
        )}

        {/* The stacked panels (head / torso / legs) */}
        <div style={styles.stack}>
          {sortedPanels.map((panel, i) => {
            const isActive = panel.index === nextIndex && !allSealed;
            const incomingSeam =
              i > 0 ? sortedPanels[i - 1].seamDataUrl : undefined;
            const isUnfolding = unfolding.has(panel.index);
            const ownSecret = busyIndex === panel.index;

            return (
              <div key={panel.index} style={styles.panelWrap}>
                {/* Fold crease shadow between panels */}
                {i > 0 && <div style={styles.crease} />}

                <div
                  className={isUnfolding ? "lb-unfolding" : undefined}
                  style={styles.panel}
                >
                  {/* Incoming ink-bleed seam from the panel above */}
                  {isActive && incomingSeam && (
                    <img
                      src={incomingSeam}
                      alt="ink bleeding through the fold"
                      style={styles.seam}
                    />
                  )}

                  <span style={styles.roleTag}>{ROLE_LABEL[panel.role]}</span>

                  {/* ── REVEALED: the body, fully shown ── */}
                  {panel.status === "revealed" && panel.revealedImageUrl && (
                    <img
                      src={panel.revealedImageUrl}
                      alt={`${panel.role} panel`}
                      style={styles.bodyImg}
                    />
                  )}

                  {/* ── SEALED: a pressed wax seal hides the body ── */}
                  {panel.status === "sealed" && (
                    <div style={styles.sealedBox}>
                      <div style={styles.wax} aria-hidden>
                        <span style={styles.waxMark}>♥</span>
                      </div>
                      <span style={styles.sealedBy}>
                        sealed by {panel.contributorName || "a secret hand"}
                      </span>
                      {canUnfold && (
                        <button
                          style={styles.revealBtn}
                          disabled={ownSecret}
                          onClick={() => handleReveal(panel)}
                        >
                          {ownSecret ? "Breaking…" : "Break the seal"}
                        </button>
                      )}
                    </div>
                  )}

                  {/* ── EMPTY + ACTIVE: your turn to draw and seal ── */}
                  {isActive && (
                    <div style={styles.activeBox}>
                      <span style={styles.activeHint}>
                        Draw {ROLE_LABEL[panel.role]} — continue from the seam
                        above. No one sees it until the letter unfolds.
                      </span>
                      <button
                        style={styles.sealBtn}
                        disabled={ownSecret}
                        onClick={() => handleSeal(panel)}
                      >
                        {ownSecret ? "Pressing the seal…" : "Seal this panel"}
                      </button>
                    </div>
                  )}

                  {/* ── EMPTY + WAITING: the fold above isn't shut yet ── */}
                  {panel.status === "empty" && !isActive && (
                    <span style={styles.waiting}>
                      waiting for {ROLE_LABEL[roleForIndex(panel.index - 1)]} to
                      be sealed
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer status line */}
        <div style={styles.footer}>
          {canUnfold
            ? "The fold is shut. Break the seals to unfold the creature."
            : allSealed
            ? `Sealed shut · the letter unfolds ${formatReveal(revealAt)}`
            : "A creature no single hand will make."}
        </div>

        {error && <div style={styles.error}>{error}</div>}
      </div>
    </div>
  );
}

// ─── Styles ─────────────────────────────────────────────────────────
const styles: Record<string, React.CSSProperties> = {
  scene: {
    display: "flex",
    justifyContent: "center",
    padding: "24px 12px",
    perspective: "1400px", // gives the unfold a real paper-hinge depth
    fontFamily: FONT_BODY,
  },
  letter: {
    position: "relative",
    width: "100%",
    maxWidth: "380px",
    background: PAPER,
    backgroundImage:
      "repeating-linear-gradient(0deg, rgba(43,33,24,0.035) 0px, rgba(43,33,24,0.035) 1px, transparent 1px, transparent 26px)",
    border: `1px solid ${INK}`,
    boxShadow: "4px 6px 0 rgba(0,0,0,0.35)",
    color: INK,
  },
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "6px 10px",
    borderBottom: `1px solid ${INK}`,
    background:
      "repeating-linear-gradient(0deg,#FFFFFF 0,#FFFFFF 1px,#F3ECDC 1px,#F3ECDC 2px)",
  },
  headerTitle: { fontFamily: FONT_TITLE, fontSize: "18px" },
  headerMeta: { fontFamily: FONT_TITLE, fontSize: "13px", opacity: 0.7 },
  ribbon: {
    position: "absolute",
    top: "46px",
    left: "-8px",
    right: "-8px",
    background: WAX,
    color: PAPER,
    textAlign: "center",
    padding: "5px 0",
    boxShadow: "0 2px 4px rgba(0,0,0,0.4)",
    zIndex: 6,
    transform: "rotate(-1.2deg)",
  },
  ribbonText: { fontFamily: FONT_TITLE, fontSize: "14px", letterSpacing: "0.5px" },
  stack: { display: "flex", flexDirection: "column", padding: "12px" },
  panelWrap: { position: "relative" },
  crease: {
    height: "0",
    borderTop: "1px dashed rgba(43,33,24,0.5)",
    boxShadow: "0 4px 6px -4px rgba(0,0,0,0.45)",
    margin: "0 -12px 0 -12px",
  },
  panel: {
    position: "relative",
    minHeight: "150px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "8px",
    padding: "16px 12px",
    overflow: "hidden",
    transformOrigin: "top center",
    transform: "rotateX(0deg)",
    transition: "transform 900ms cubic-bezier(0.2,0.8,0.2,1)",
  },
  seam: {
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    height: "30px",
    objectFit: "cover",
    objectPosition: "bottom",
    opacity: 0.28, // ink bleeding through paper, not the drawing itself
    filter: "blur(0.4px)",
    pointerEvents: "none",
  },
  roleTag: {
    fontFamily: FONT_TITLE,
    fontSize: "13px",
    textTransform: "lowercase",
    opacity: 0.55,
    letterSpacing: "1px",
  },
  bodyImg: { maxWidth: "100%", maxHeight: "220px", objectFit: "contain" },
  sealedBox: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "8px",
  },
  wax: {
    width: "56px",
    height: "56px",
    borderRadius: "50%",
    background: `radial-gradient(circle at 38% 32%, #C0463F 0%, ${WAX} 55%, #6F1E1E 100%)`,
    boxShadow:
      "inset 2px 3px 4px rgba(255,255,255,0.35), inset -2px -3px 5px rgba(0,0,0,0.5), 2px 3px 4px rgba(0,0,0,0.4)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  waxMark: { color: "rgba(255,235,235,0.85)", fontSize: "26px", lineHeight: 1 },
  sealedBy: { fontSize: "13px", fontStyle: "italic", opacity: 0.7 },
  activeBox: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "10px",
    textAlign: "center",
    border: "1px dashed rgba(43,33,24,0.45)",
    padding: "14px",
    width: "100%",
  },
  activeHint: { fontSize: "14px", lineHeight: 1.4, maxWidth: "260px" },
  waiting: { fontSize: "13px", fontStyle: "italic", opacity: 0.45 },
  sealBtn: {
    fontFamily: FONT_TITLE,
    fontSize: "15px",
    padding: "6px 16px",
    background: WAX,
    color: PAPER,
    border: `1px solid ${INK}`,
    cursor: "pointer",
    boxShadow: "2px 2px 0 rgba(0,0,0,0.35)",
  },
  revealBtn: {
    fontFamily: FONT_TITLE,
    fontSize: "13px",
    padding: "4px 12px",
    background: PAPER,
    color: INK,
    border: `1px solid ${INK}`,
    cursor: "pointer",
    boxShadow: "2px 2px 0 rgba(0,0,0,0.25)",
  },
  footer: {
    padding: "10px 12px",
    borderTop: `1px solid ${INK}`,
    fontSize: "13px",
    fontStyle: "italic",
    textAlign: "center",
    opacity: 0.75,
  },
  error: {
    padding: "8px 12px",
    background: "#FFE0E0",
    borderTop: `1px solid ${WAX}`,
    color: "#7A1414",
    fontSize: "13px",
    textAlign: "center",
  },
};
