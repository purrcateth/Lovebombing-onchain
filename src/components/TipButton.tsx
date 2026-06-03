"use client";

import { useState } from "react";
import { useWallet } from "@/context/WalletContext";

interface TipButtonProps {
  creatorWallet?: string | null;
  creatorName: string;
}

const TIP_AMOUNTS = ["1", "5", "10"];

export function TipButton({ creatorWallet, creatorName }: TipButtonProps) {
  const { connected, address, sign } = useWallet();
  const [showTipModal, setShowTipModal] = useState(false);
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  if (!creatorWallet || !connected || address === creatorWallet) return null;

  const handleTip = async (amount: string) => {
    if (!address) return;
    setSending(true);
    setStatus("Building transaction...");

    try {
      const { buildTipTx, submitTransaction } = await import(
        "@/lib/stellarContract"
      );
      const { stellarConfig } = await import("@/lib/stellar");

      const xdr = await buildTipTx(address, creatorWallet, amount);

      setStatus("Please sign in your wallet...");
      const signedXdr = await sign(xdr, stellarConfig.networkPassphrase);

      setStatus("Sending tip...");
      await submitTransaction(signedXdr);

      setStatus(`Sent ${amount} XLM to ${creatorName}!`);
      setTimeout(() => {
        setShowTipModal(false);
        setStatus(null);
      }, 2000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Tip failed";
      setStatus(msg);
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <button
        onClick={() => setShowTipModal(true)}
        className="aqua-cta"
        style={{ padding: "8px 24px" }}
      >
        Tip {creatorName}
      </button>

      {showTipModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.4)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
          }}
          onClick={() => !sending && setShowTipModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 360,
              background: "#FFD8F6",
              border: "2px solid #000",
              boxShadow: "2px 2px 0px rgba(0,0,0,0.5)",
            }}
          >
            {/* Title bar */}
            <div
              style={{
                height: 24,
                background:
                  "repeating-linear-gradient(0deg, #FFF 0px, #FFF 1px, #FFD8F6 1px, #FFD8F6 2px)",
                borderBottom: "2px solid #000",
                display: "flex",
                alignItems: "center",
                padding: "0 8px",
              }}
            >
              <div
                style={{
                  width: 12,
                  height: 12,
                  border: "1px solid #000",
                  background: "#FFD8F6",
                  cursor: "pointer",
                }}
                onClick={() => !sending && setShowTipModal(false)}
              />
              <span
                style={{
                  flex: 1,
                  textAlign: "center",
                  fontFamily: "'ChiKareGo2', 'VT323', monospace",
                  fontSize: 14,
                }}
              >
                Send a Tip
              </span>
            </div>

            {/* Body */}
            <div style={{ padding: "24px 20px", textAlign: "center" }}>
              <p
                style={{
                  fontFamily:
                    "'Apple Garamond Light', Garamond, Georgia, serif",
                  fontWeight: 300,
                  fontSize: 22,
                  color: "#000066",
                  margin: 0,
                }}
              >
                Tip {creatorName} with XLM
              </p>
              <p
                style={{
                  fontFamily: "'VT323', monospace",
                  fontSize: 13,
                  color: "#808080",
                  marginTop: 8,
                }}
              >
                Send some love on the Stellar network
              </p>

              <div
                style={{
                  display: "flex",
                  gap: 10,
                  justifyContent: "center",
                  marginTop: 20,
                }}
              >
                {TIP_AMOUNTS.map((amt) => (
                  <button
                    key={amt}
                    onClick={() => handleTip(amt)}
                    disabled={sending}
                    className="lb-btn lb-btn-primary"
                    style={{
                      padding: "8px 20px",
                      fontSize: 16,
                      opacity: sending ? 0.5 : 1,
                    }}
                  >
                    {amt} XLM
                  </button>
                ))}
              </div>

              {status && (
                <p
                  style={{
                    fontFamily: "'VT323', monospace",
                    fontSize: 14,
                    color: status.includes("!") ? "#22c55e" : "#808080",
                    marginTop: 16,
                  }}
                >
                  {status}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
