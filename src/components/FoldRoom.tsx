"use client";

/**
 * FoldRoom — the one screen that assembles the whole Folded Letter feature:
 *   • a simple drawing pad for the artist's current panel
 *   • the <FoldedLetter /> showpiece (seam, wax seals, ribbon, unfold)
 *   • wallet signing + the on-chain seal/reveal (via lib/fold)
 *   • the Supabase read model (GET to load panels, PATCH to record seal/reveal)
 *
 * Drawing is intentionally minimal (freehand pencil) — each panel is one fold
 * of the figure (head / torso / legs), not a full canvas session.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useWallet } from "@/context/WalletContext";
import {
  stellarConfig,
  isTestnet,
  accountExists,
  fundTestnetAccount,
  isAccountNotFound,
} from "@/lib/stellar";
import { buildStartFoldTx, submitTransaction } from "@/lib/stellarContract";
import FoldedLetter, { type FoldPanelState } from "@/components/FoldedLetter";
import PanelCanvas, { type PanelCanvasHandle } from "@/components/PanelCanvas";
import { WalletButton } from "@/components/WalletButton";

interface FoldData {
  bombId: string;
  panelCount: number;
  revealAt: number;
  panels: FoldPanelState[];
}

export default function FoldRoom({ bombId }: { bombId: string }) {
  const { address, connected, sign } = useWallet();
  const padRef = useRef<PanelCanvasHandle>(null);

  const [fold, setFold] = useState<FoldData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Wallet funding: null = unknown/checking, true/false = known on-chain state.
  const [funded, setFunded] = useState<boolean | null>(null);
  const [funding, setFunding] = useState(false);

  // Start-fold form state
  const [panelCount, setPanelCount] = useState(3);
  const [revealDate, setRevealDate] = useState("");
  const [artistName, setArtistName] = useState("");

  const signXdr = useCallback(
    (xdr: string) => sign(xdr, stellarConfig.networkPassphrase),
    [sign]
  );

  const loadFold = useCallback(async () => {
    try {
      const res = await fetch(`/api/folds/${bombId}`);
      if (res.status === 404) {
        setFold(null);
        return;
      }
      if (!res.ok) throw new Error("Could not load the letter.");
      const data = (await res.json()) as FoldData;
      setFold(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the letter.");
    } finally {
      setLoading(false);
    }
  }, [bombId]);

  useEffect(() => {
    loadFold();
  }, [loadFold]);

  // Check whether the connected wallet is actually funded on-chain. A wallet
  // can be "connected" yet have no account until it holds the base reserve.
  useEffect(() => {
    let cancelled = false;
    if (!address) {
      setFunded(null);
      return;
    }
    setFunded(null);
    accountExists(address).then((exists) => {
      if (!cancelled) setFunded(exists);
    });
    return () => {
      cancelled = true;
    };
  }, [address]);

  const fundAccount = useCallback(async () => {
    if (!address) return;
    setError(null);
    setFunding(true);
    try {
      await fundTestnetAccount(address);
      setFunded(await accountExists(address));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not fund the wallet.");
    } finally {
      setFunding(false);
    }
  }, [address]);

  async function startFold() {
    if (!address) {
      setError("Connect your wallet to start the fold.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      // 0) Pre-flight — validate BEFORE asking the wallet to sign anything.
      // start_fold is irreversible on-chain, so a bad bomb id (or an already
      // folded one) must fail here, not after a wasted transaction.
      const bombRes = await fetch(`/api/bombs/${bombId}`);
      if (bombRes.status === 404) {
        setError(
          "No lovebomb matches this link yet — create the bomb first, then open its fold."
        );
        return;
      }
      if (!bombRes.ok) {
        setError("Couldn’t verify the lovebomb just now. Try again in a moment.");
        return;
      }
      const existing = await fetch(`/api/folds/${bombId}`);
      if (existing.ok) {
        // Already folded — don't spend a second on-chain start, just load it.
        await loadFold();
        return;
      }

      const revealAt = revealDate
        ? Math.floor(new Date(revealDate).getTime() / 1000)
        : 0;

      // 1) Open the fold on-chain.
      const xdr = await buildStartFoldTx(address, bombId, panelCount, revealAt);
      const signed = await signXdr(xdr);
      await submitTransaction(signed);

      // 2) Mirror it into the read model.
      const res = await fetch("/api/folds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bomb_id: bombId, panel_count: panelCount, reveal_at: revealAt }),
      });
      if (!res.ok) throw new Error("Saved on-chain, but the read model rejected it.");

      await loadFold();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (isAccountNotFound(msg)) {
        // The wallet isn't funded on-chain yet — surface the fund flow instead
        // of a cryptic "Account not found".
        setFunded(false);
        setError(
          isTestnet
            ? "Your wallet isn’t funded on testnet yet. Fund it below, then start the fold."
            : "Your wallet isn’t funded on-chain yet. Fund it with XLM, then start the fold."
        );
      } else {
        setError(msg ? `Could not start the fold: ${msg}` : "Could not start the fold.");
      }
    } finally {
      setBusy(false);
    }
  }

  const getPanelImage = useCallback(async () => {
    const url = padRef.current?.getDataUrl() ?? "";
    return url || null;
  }, []);

  const onSealed = useCallback(
    async (index: number, seamDataUrl: string) => {
      await fetch(`/api/folds/${bombId}/panel`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          index,
          action: "seal",
          contributor_name: artistName || undefined,
          contributor_wallet: address || undefined,
          seam_data_url: seamDataUrl,
        }),
      });
      padRef.current?.clear();
      await loadFold();
    },
    [bombId, artistName, address, loadFold]
  );

  const onRevealed = useCallback(
    async (index: number, imageDataUrl: string) => {
      await fetch(`/api/folds/${bombId}/panel`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          index,
          action: "reveal",
          revealed_image_url: imageDataUrl,
        }),
      });
      await loadFold();
    },
    [bombId, loadFold]
  );

  // ─── Render ───
  if (loading) {
    return <div style={page}><p style={muted}>Unfolding the letter…</p></div>;
  }

  const activeOpen = fold ? fold.panels.some((p) => p.status === "empty") : false;

  return (
    <div style={page}>
      <div style={topBar}>
        <h1 style={title}>The Folded Letter</h1>
        <WalletButton />
      </div>

      {error && <div style={errorBox}>{error}</div>}

      {/* Wallet funded check — covers starting, sealing, and revealing. */}
      {connected && funded === false && (
        <div style={fundBanner}>
          <span>
            {isTestnet
              ? "Your wallet isn’t funded on testnet yet — fund it before signing on-chain."
              : "Your wallet isn’t funded on-chain yet — add XLM before signing."}
          </span>
          {isTestnet && (
            <button style={primaryBtn} disabled={funding} onClick={fundAccount}>
              {funding ? "Funding…" : "Fund my testnet wallet"}
            </button>
          )}
        </div>
      )}

      {/* No fold yet → the creator opens one */}
      {!fold && (
        <div style={card}>
          <p style={lede}>
            Fold a letter and pass it on. Each hand draws one part — head, then
            torso, then legs — sealed shut, sight unseen, until it unfolds.
          </p>
          <label style={field}>
            <span style={fieldLabel}>How many parts?</span>
            <select
              value={panelCount}
              onChange={(e) => setPanelCount(Number(e.target.value))}
              style={input}
            >
              <option value={3}>3 — head · torso · legs</option>
              <option value={2}>2 — top · bottom</option>
              <option value={4}>4</option>
            </select>
          </label>
          <label style={field}>
            <span style={fieldLabel}>Unfold on (optional)</span>
            <input
              type="datetime-local"
              value={revealDate}
              onChange={(e) => setRevealDate(e.target.value)}
              style={input}
            />
          </label>
          {!connected ? (
            <p style={muted}>Connect your wallet above to begin.</p>
          ) : (
            <button
              style={primaryBtn}
              disabled={busy || funded !== true}
              onClick={startFold}
            >
              {busy
                ? "Folding…"
                : funded === null
                ? "Checking wallet…"
                : funded === false
                ? "Fund your wallet first"
                : "Start the fold"}
            </button>
          )}
        </div>
      )}

      {/* Fold exists → drawing pad + the letter, side by side */}
      {fold && (
        <div style={split}>
          {activeOpen && (
            <div style={padColumn}>
              <p style={lede}>
                Make your part — draw, add stickers, drop in a photo —
                continuing from the faint seam at the top of your panel. No one
                sees it until the letter unfolds.
              </p>
              <PanelCanvas ref={padRef} />
              <input
                placeholder="Your name (optional — stays a secret hand)"
                value={artistName}
                onChange={(e) => setArtistName(e.target.value)}
                style={input}
              />
              <button
                style={ghostBtn}
                onClick={() => padRef.current?.clear()}
              >
                Clear
              </button>
            </div>
          )}

          <div style={letterColumn}>
            <FoldedLetter
              bombId={bombId}
              panels={fold.panels}
              revealAt={fold.revealAt}
              walletAddress={address}
              signXdr={signXdr}
              getPanelImage={getPanelImage}
              onSealed={onSealed}
              onRevealed={onRevealed}
            />
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Styles ─────────────────────────────────────────────────────────
const FONT_TITLE = "'ChiKareGo2', 'VT323', 'Geneva', monospace";
const FONT_BODY = "'Apple Garamond', Georgia, serif";

const page: React.CSSProperties = {
  minHeight: "100vh",
  background: "#87ceeb url('/backgrounds/lovebombing_cloudsbg.jpg') center / cover no-repeat",
  fontFamily: FONT_BODY,
  color: "#2B2118",
  padding: "20px 16px 60px",
};
const topBar: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  maxWidth: "960px",
  margin: "0 auto 18px",
};
const title: React.CSSProperties = { fontFamily: FONT_TITLE, fontSize: "28px", margin: 0 };
const split: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: "24px",
  justifyContent: "center",
  alignItems: "flex-start",
  maxWidth: "960px",
  margin: "0 auto",
};
const padColumn: React.CSSProperties = {
  flex: "1 1 360px",
  maxWidth: "520px",
  display: "flex",
  flexDirection: "column",
  gap: "12px",
};
const letterColumn: React.CSSProperties = { flex: "1 1 340px", maxWidth: "420px" };
const card: React.CSSProperties = {
  maxWidth: "440px",
  margin: "0 auto",
  background: "#FCF8EF",
  border: "1px solid #2B2118",
  boxShadow: "4px 6px 0 rgba(0,0,0,0.35)",
  padding: "22px",
  display: "flex",
  flexDirection: "column",
  gap: "14px",
};
const lede: React.CSSProperties = { fontSize: "15px", lineHeight: 1.5, margin: 0 };
const muted: React.CSSProperties = { fontSize: "14px", fontStyle: "italic", opacity: 0.7 };
const fundBanner: React.CSSProperties = {
  maxWidth: "440px",
  margin: "0 auto 14px",
  padding: "10px 12px",
  background: "#FFF6D8",
  border: "1px solid #9B7A2D",
  color: "#5A4410",
  fontSize: "14px",
  display: "flex",
  flexDirection: "column",
  gap: "10px",
  alignItems: "flex-start",
};
const field: React.CSSProperties = { display: "flex", flexDirection: "column", gap: "5px" };
const fieldLabel: React.CSSProperties = { fontFamily: FONT_TITLE, fontSize: "14px" };
const input: React.CSSProperties = {
  fontFamily: FONT_BODY,
  fontSize: "15px",
  padding: "7px 9px",
  background: "#FFFFFF",
  border: "1px solid #2B2118",
};
const primaryBtn: React.CSSProperties = {
  fontFamily: FONT_TITLE,
  fontSize: "16px",
  padding: "8px 18px",
  background: "#9B2D2D",
  color: "#FCF8EF",
  border: "1px solid #2B2118",
  boxShadow: "2px 2px 0 rgba(0,0,0,0.35)",
  cursor: "pointer",
};
const ghostBtn: React.CSSProperties = {
  fontFamily: FONT_TITLE,
  fontSize: "14px",
  padding: "5px 14px",
  background: "#FCF8EF",
  border: "1px solid #2B2118",
  boxShadow: "2px 2px 0 rgba(0,0,0,0.25)",
  cursor: "pointer",
  alignSelf: "flex-start",
};
const errorBox: React.CSSProperties = {
  maxWidth: "440px",
  margin: "0 auto 14px",
  padding: "9px 12px",
  background: "#FFE0E0",
  border: "1px solid #9B2D2D",
  color: "#7A1414",
  fontSize: "14px",
};
