import * as StellarSdk from "@stellar/stellar-sdk";

const NETWORK = process.env.NEXT_PUBLIC_STELLAR_NETWORK || "testnet";

export const stellarConfig = {
  testnet: {
    horizonUrl: "https://horizon-testnet.stellar.org",
    rpcUrl: "https://soroban-testnet.stellar.org",
    networkPassphrase: StellarSdk.Networks.TESTNET,
    friendbotUrl: "https://friendbot.stellar.org",
  },
  mainnet: {
    horizonUrl: "https://horizon.stellar.org",
    rpcUrl: process.env.NEXT_PUBLIC_STELLAR_MAINNET_RPC_URL || "",
    networkPassphrase: StellarSdk.Networks.PUBLIC,
    friendbotUrl: null,
  },
}[NETWORK]!;

export const horizon = new StellarSdk.Horizon.Server(stellarConfig.horizonUrl);
export const rpc = new StellarSdk.rpc.Server(stellarConfig.rpcUrl);

/** True when running against testnet, where Friendbot funding is available. */
export const isTestnet = NETWORK === "testnet";

/**
 * Whether an account actually exists on-chain. A keypair held in a wallet is
 * NOT an on-chain account until it has been funded with the base reserve — so
 * `getAccount` throws "Account not found" for unfunded wallets.
 */
export async function accountExists(address: string): Promise<boolean> {
  try {
    await rpc.getAccount(address);
    return true;
  } catch {
    return false;
  }
}

/** Heuristic for the "wallet isn't funded yet" error, wherever it surfaces. */
export function isAccountNotFound(message: string): boolean {
  return /account not found|not.*found.*account/i.test(message);
}

/**
 * Fund an account on testnet via Friendbot. No-op success if it is already
 * funded; throws on mainnet (no faucet) or if Friendbot is unreachable.
 */
export async function fundTestnetAccount(address: string): Promise<void> {
  if (!stellarConfig.friendbotUrl) {
    throw new Error(
      "No faucet on mainnet — this wallet must be funded by another account first."
    );
  }
  const res = await fetch(
    `${stellarConfig.friendbotUrl}/?addr=${encodeURIComponent(address)}`
  );
  if (res.ok) return;
  // Friendbot returns 400 when the account already exists — that's fine for us.
  const body = await res.text().catch(() => "");
  if (res.status === 400 && /op_already_exists|already.*funded/i.test(body)) return;
  throw new Error("Friendbot could not fund this wallet. Try again in a moment.");
}

export { StellarSdk };
