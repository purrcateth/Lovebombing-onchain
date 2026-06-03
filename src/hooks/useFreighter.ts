"use client";

import { useState, useEffect, useCallback } from "react";
import {
  isConnected,
  isAllowed,
  setAllowed,
  getAddress,
  signTransaction,
  getNetwork,
} from "@stellar/freighter-api";

export function useFreighter() {
  const [connected, setConnected] = useState(false);
  const [address, setAddress] = useState<string | null>(null);
  const [network, setNetwork] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    checkConnection();
  }, []);

  const checkConnection = async () => {
    try {
      const { isConnected: freighterConnected } = await isConnected();
      if (!freighterConnected) {
        setLoading(false);
        return;
      }

      const { isAllowed: allowed } = await isAllowed();
      if (allowed) {
        const { address: addr } = await getAddress();
        const { network: net } = await getNetwork();
        setConnected(true);
        setAddress(addr);
        setNetwork(net);
      }
    } catch {
      // Freighter not available
    } finally {
      setLoading(false);
    }
  };

  const connect = useCallback(async () => {
    const { isConnected: freighterConnected } = await isConnected();
    if (!freighterConnected) {
      window.open("https://www.freighter.app/", "_blank");
      throw new Error("Freighter extension not installed");
    }

    await setAllowed();
    const { address: addr } = await getAddress();
    const { network: net } = await getNetwork();

    setConnected(true);
    setAddress(addr);
    setNetwork(net);

    return addr;
  }, []);

  const disconnect = useCallback(() => {
    setConnected(false);
    setAddress(null);
    setNetwork(null);
  }, []);

  const sign = useCallback(
    async (xdr: string, networkPassphrase: string) => {
      if (!connected) throw new Error("Wallet not connected");
      const result = await signTransaction(xdr, { networkPassphrase });
      return result.signedTxXdr;
    },
    [connected]
  );

  return { connected, address, network, loading, connect, disconnect, sign };
}
