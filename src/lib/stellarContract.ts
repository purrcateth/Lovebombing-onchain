import * as StellarSdk from "@stellar/stellar-sdk";
import { rpc, stellarConfig } from "./stellar";

const CONTRACT_ID = process.env.NEXT_PUBLIC_LOVEBOMB_CONTRACT_ID || "";

/**
 * Hash canvas JSON to a 32-byte SHA-256 for on-chain registration.
 */
export async function hashCanvas(canvasJson: object): Promise<Buffer> {
  const data = JSON.stringify(canvasJson);
  const encoded = new TextEncoder().encode(data);
  const hashBuffer = await crypto.subtle.digest("SHA-256", encoded);
  return Buffer.from(hashBuffer);
}

/**
 * Build a transaction to register a bomb on-chain.
 */
export async function buildRegisterBombTx(
  creatorAddress: string,
  bombId: string,
  canvasHash: Buffer
): Promise<string> {
  if (!CONTRACT_ID) throw new Error("Contract ID not configured");

  const account = await rpc.getAccount(creatorAddress);
  const contract = new StellarSdk.Contract(CONTRACT_ID);

  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: StellarSdk.BASE_FEE,
    networkPassphrase: stellarConfig.networkPassphrase,
  })
    .addOperation(
      contract.call(
        "register_bomb",
        StellarSdk.Address.fromString(creatorAddress).toScVal(),
        StellarSdk.nativeToScVal(bombId, { type: "string" }),
        StellarSdk.nativeToScVal(canvasHash, { type: "bytes" })
      )
    )
    .setTimeout(180)
    .build();

  const simulation = await rpc.simulateTransaction(tx);

  if (StellarSdk.rpc.Api.isSimulationError(simulation)) {
    throw new Error(`Simulation failed: ${simulation.error}`);
  }

  const assembled = StellarSdk.rpc.assembleTransaction(tx, simulation).build();
  return assembled.toXDR();
}

// ---------- Folded canvas: commit / reveal ----------

/**
 * Generate a fresh 32-byte salt for a panel commitment. Keep this secret
 * (alongside the panel image) until the reveal — it is what unlocks the seal.
 */
export function randomSalt(): Buffer {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Buffer.from(bytes);
}

/**
 * Compute the commitment exactly as the contract does: sha256(contentHash || salt).
 * `contentHash` is the SHA-256 of the panel image (see hashCanvas); `salt` is
 * the secret nonce from randomSalt(). Binding + hiding in one 32-byte value.
 */
export async function computeCommitment(
  contentHash: Buffer,
  salt: Buffer
): Promise<Buffer> {
  const preimage = new Uint8Array(contentHash.length + salt.length);
  preimage.set(contentHash, 0);
  preimage.set(salt, contentHash.length);
  const digest = await crypto.subtle.digest("SHA-256", preimage);
  return Buffer.from(digest);
}

/**
 * Build a transaction to start a folded canvas. `revealAt` is a unix timestamp
 * time-lock (0 = unfold as soon as the last panel is sealed).
 */
export async function buildStartFoldTx(
  creatorAddress: string,
  bombId: string,
  panelCount: number,
  revealAt: number
): Promise<string> {
  if (!CONTRACT_ID) throw new Error("Contract ID not configured");

  const account = await rpc.getAccount(creatorAddress);
  const contract = new StellarSdk.Contract(CONTRACT_ID);

  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: StellarSdk.BASE_FEE,
    networkPassphrase: stellarConfig.networkPassphrase,
  })
    .addOperation(
      contract.call(
        "start_fold",
        StellarSdk.Address.fromString(creatorAddress).toScVal(),
        StellarSdk.nativeToScVal(bombId, { type: "string" }),
        StellarSdk.nativeToScVal(panelCount, { type: "u32" }),
        StellarSdk.nativeToScVal(BigInt(revealAt), { type: "u64" })
      )
    )
    .setTimeout(180)
    .build();

  const simulation = await rpc.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(simulation)) {
    throw new Error(`Simulation failed: ${simulation.error}`);
  }
  return StellarSdk.rpc.assembleTransaction(tx, simulation).build().toXDR();
}

/**
 * Build a transaction to seal the next panel blind. `commitment` hides the
 * body; `seamHash` commits to the public connector strip for the next artist.
 */
export async function buildCommitPanelTx(
  contributorAddress: string,
  bombId: string,
  commitment: Buffer,
  seamHash: Buffer
): Promise<string> {
  if (!CONTRACT_ID) throw new Error("Contract ID not configured");

  const account = await rpc.getAccount(contributorAddress);
  const contract = new StellarSdk.Contract(CONTRACT_ID);

  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: StellarSdk.BASE_FEE,
    networkPassphrase: stellarConfig.networkPassphrase,
  })
    .addOperation(
      contract.call(
        "commit_panel",
        StellarSdk.Address.fromString(contributorAddress).toScVal(),
        StellarSdk.nativeToScVal(bombId, { type: "string" }),
        StellarSdk.nativeToScVal(commitment, { type: "bytes" }),
        StellarSdk.nativeToScVal(seamHash, { type: "bytes" })
      )
    )
    .setTimeout(180)
    .build();

  const simulation = await rpc.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(simulation)) {
    throw new Error(`Simulation failed: ${simulation.error}`);
  }
  return StellarSdk.rpc.assembleTransaction(tx, simulation).build().toXDR();
}

/**
 * Build a transaction to unfold a panel — reveal the real content hash and the
 * salt so the contract can verify them against the sealed commitment.
 */
export async function buildRevealPanelTx(
  contributorAddress: string,
  bombId: string,
  index: number,
  contentHash: Buffer,
  salt: Buffer
): Promise<string> {
  if (!CONTRACT_ID) throw new Error("Contract ID not configured");

  const account = await rpc.getAccount(contributorAddress);
  const contract = new StellarSdk.Contract(CONTRACT_ID);

  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: StellarSdk.BASE_FEE,
    networkPassphrase: stellarConfig.networkPassphrase,
  })
    .addOperation(
      contract.call(
        "reveal_panel",
        StellarSdk.Address.fromString(contributorAddress).toScVal(),
        StellarSdk.nativeToScVal(bombId, { type: "string" }),
        StellarSdk.nativeToScVal(index, { type: "u32" }),
        StellarSdk.nativeToScVal(contentHash, { type: "bytes" }),
        StellarSdk.nativeToScVal(salt, { type: "bytes" })
      )
    )
    .setTimeout(180)
    .build();

  const simulation = await rpc.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(simulation)) {
    throw new Error(`Simulation failed: ${simulation.error}`);
  }
  return StellarSdk.rpc.assembleTransaction(tx, simulation).build().toXDR();
}

/**
 * Build a transaction to add a contribution layer on-chain.
 */
export async function buildAddLayerTx(
  contributorAddress: string,
  bombId: string,
  canvasHash: Buffer
): Promise<string> {
  if (!CONTRACT_ID) throw new Error("Contract ID not configured");

  const account = await rpc.getAccount(contributorAddress);
  const contract = new StellarSdk.Contract(CONTRACT_ID);

  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: StellarSdk.BASE_FEE,
    networkPassphrase: stellarConfig.networkPassphrase,
  })
    .addOperation(
      contract.call(
        "add_layer",
        StellarSdk.Address.fromString(contributorAddress).toScVal(),
        StellarSdk.nativeToScVal(bombId, { type: "string" }),
        StellarSdk.nativeToScVal(canvasHash, { type: "bytes" })
      )
    )
    .setTimeout(180)
    .build();

  const simulation = await rpc.simulateTransaction(tx);

  if (StellarSdk.rpc.Api.isSimulationError(simulation)) {
    throw new Error(`Simulation failed: ${simulation.error}`);
  }

  const assembled = StellarSdk.rpc.assembleTransaction(tx, simulation).build();
  return assembled.toXDR();
}

/**
 * Build a tip transaction (XLM payment to bomb creator).
 */
export async function buildTipTx(
  tipperAddress: string,
  creatorAddress: string,
  amountXlm: string
): Promise<string> {
  const horizon = new StellarSdk.Horizon.Server(stellarConfig.horizonUrl);
  const account = await horizon.loadAccount(tipperAddress);

  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: StellarSdk.BASE_FEE,
    networkPassphrase: stellarConfig.networkPassphrase,
  })
    .addOperation(
      StellarSdk.Operation.payment({
        destination: creatorAddress,
        asset: StellarSdk.Asset.native(),
        amount: amountXlm,
      })
    )
    .setTimeout(180)
    .build();

  return tx.toXDR();
}

/**
 * Submit a signed transaction and wait for confirmation.
 */
export async function submitTransaction(signedXdr: string) {
  const transaction = StellarSdk.TransactionBuilder.fromXDR(
    signedXdr,
    stellarConfig.networkPassphrase
  ) as StellarSdk.Transaction;

  // Check if it's a Soroban transaction
  const isSoroban = transaction.operations.some(
    (op) => op.type === "invokeHostFunction"
  );

  if (isSoroban) {
    const response = await rpc.sendTransaction(transaction);
    if (response.status === "ERROR") {
      throw new Error(`Transaction failed: ${JSON.stringify(response.errorResult)}`);
    }

    let getResponse = await rpc.getTransaction(response.hash);
    while (getResponse.status === "NOT_FOUND") {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      getResponse = await rpc.getTransaction(response.hash);
    }

    if (getResponse.status === "SUCCESS") {
      return { hash: response.hash, result: getResponse.returnValue };
    }

    throw new Error(`Transaction failed: ${getResponse.status}`);
  }

  // Classic transaction — use Horizon
  const horizon = new StellarSdk.Horizon.Server(stellarConfig.horizonUrl);
  const response = await horizon.submitTransaction(transaction);
  return { hash: response.hash };
}
