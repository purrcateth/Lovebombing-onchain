"use client";

import { createContext, useContext, ReactNode } from "react";
import { useFreighter } from "@/hooks/useFreighter";

interface WalletContextType {
  connected: boolean;
  address: string | null;
  network: string | null;
  loading: boolean;
  connect: () => Promise<string | undefined>;
  disconnect: () => void;
  sign: (xdr: string, networkPassphrase: string) => Promise<string>;
}

const WalletContext = createContext<WalletContextType | null>(null);

export function WalletProvider({ children }: { children: ReactNode }) {
  const wallet = useFreighter();
  return (
    <WalletContext.Provider value={wallet}>{children}</WalletContext.Provider>
  );
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet must be used within WalletProvider");
  return ctx;
}
