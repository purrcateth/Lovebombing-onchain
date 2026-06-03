"use client";

import { useState } from "react";
import { useWallet } from "@/context/WalletContext";

export function WalletButton() {
  const { connected, address, loading, connect, disconnect } = useWallet();
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleConnect = async () => {
    setConnecting(true);
    setError(null);
    try {
      await connect();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Connection failed";
      setError(msg);
    } finally {
      setConnecting(false);
    }
  };

  if (loading) {
    return (
      <div
        className="lb-btn"
        style={{ opacity: 0.5, fontSize: 14, padding: "3px 10px" }}
      >
        ...
      </div>
    );
  }

  if (connected && address) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <div
          style={{
            fontFamily: "'VT323', monospace",
            fontSize: 14,
            background: "#FFFFFF",
            border: "2px inset #DFDFDF",
            padding: "2px 8px",
            display: "flex",
            alignItems: "center",
            gap: 4,
          }}
        >
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              background: "#22c55e",
              display: "inline-block",
            }}
          />
          {address.slice(0, 4)}...{address.slice(-4)}
        </div>
        <button
          onClick={disconnect}
          className="lb-btn"
          style={{ fontSize: 14, padding: "3px 10px" }}
        >
          Disconnect
        </button>
      </div>
    );
  }

  return (
    <div style={{ position: "relative" }}>
      <button
        onClick={handleConnect}
        disabled={connecting}
        className="lb-btn lb-btn-primary"
        style={{ fontSize: 14, padding: "3px 10px" }}
      >
        {connecting ? "Connecting..." : "Connect Wallet"}
      </button>
      {error && (
        <div
          style={{
            position: "absolute",
            top: "100%",
            right: 0,
            marginTop: 4,
            background: "#FFD8F6",
            border: "1px solid #000",
            padding: "4px 8px",
            fontFamily: "'VT323', monospace",
            fontSize: 13,
            whiteSpace: "nowrap",
            zIndex: 100,
          }}
        >
          {error}
        </div>
      )}
    </div>
  );
}
