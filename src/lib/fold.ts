/**
 * Folded-canvas orchestration — "The Folded Letter".
 *
 * A folded canvas is a sequential exquisite corpse: the figure is split into
 * panels (head / torso / legs), each artist seals their panel blind, and the
 * whole creature unfolds only once the fold is shut (and any time-lock passes).
 *
 * This module ties together the three honest pieces:
 *   1. The on-chain seal     — commit_panel / reveal_panel (stellarContract.ts)
 *   2. The local secret      — the panel body + salt stay on-device (foldStorage.ts)
 *   3. Selective disclosure  — only a thin seam strip is published per commit
 *
 * Wallet signing is injected as `signXdr` so this stays decoupled from Freighter.
 */

import {
  buildCommitPanelTx,
  buildRevealPanelTx,
  computeCommitment,
  randomSalt,
  submitTransaction,
} from "./stellarContract";
import { saveSecret, loadSecret, clearSecret } from "./foldStorage";

/** The classic three folds of an exquisite corpse. */
export const PANEL_ROLES = ["head", "torso", "legs"] as const;
export type PanelRole = (typeof PANEL_ROLES)[number];

/** Fraction of a panel's height published as the public connector seam. */
export const SEAM_FRACTION = 0.12;

export const roleForIndex = (index: number): PanelRole =>
  PANEL_ROLES[index] ?? "torso";

/** A function that signs an XDR with the user's wallet and returns the signed XDR. */
export type SignXdr = (xdr: string) => Promise<string>;

const toHex = (buf: Buffer): string => buf.toString("hex");
const fromHex = (hex: string): Buffer => Buffer.from(hex, "hex");

/** SHA-256 of an arbitrary string (e.g. an image data-URL), as a Buffer. */
async function sha256OfString(value: string): Promise<Buffer> {
  const encoded = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return Buffer.from(digest);
}

/**
 * Slice the bottom strip of a panel image as the public connector seam — the
 * "ink bleeding through the fold" the next artist draws from. Returns a small
 * data-URL; the body above the seam is never exposed before reveal.
 */
export async function sliceSeam(panelImageDataUrl: string): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error("seam: image decode failed"));
    i.src = panelImageDataUrl;
  });

  const seamH = Math.max(1, Math.round(img.naturalHeight * SEAM_FRACTION));
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = seamH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("seam: no 2d context");

  // Draw only the bottom strip of the panel into the seam canvas.
  ctx.drawImage(
    img,
    0, img.naturalHeight - seamH, img.naturalWidth, seamH, // source: bottom strip
    0, 0, img.naturalWidth, seamH                          // dest: full seam canvas
  );
  return canvas.toDataURL("image/png");
}

export interface SealResult {
  index: number;
  /** Public seam strip to upload so the next artist can continue the fold. */
  seamDataUrl: string;
  /** The on-chain commitment, hex — handy for display / debugging. */
  commitmentHex: string;
  txHash: string;
}

/**
 * Seal a panel blind: hash the body, salt it, commit on-chain, publish only the
 * seam, and stash the secret locally. The body itself is NOT returned or
 * uploaded here — that only happens at reveal.
 */
export async function sealPanel(params: {
  bombId: string;
  index: number;
  contributorAddress: string;
  panelImageDataUrl: string;
  signXdr: SignXdr;
}): Promise<SealResult> {
  const { bombId, index, contributorAddress, panelImageDataUrl, signXdr } = params;

  const contentHash = await sha256OfString(panelImageDataUrl);
  const salt = randomSalt();
  const commitment = await computeCommitment(contentHash, salt);

  const seamDataUrl = await sliceSeam(panelImageDataUrl);
  const seamHash = await sha256OfString(seamDataUrl);

  const xdr = await buildCommitPanelTx(contributorAddress, bombId, commitment, seamHash);
  const signed = await signXdr(xdr);
  const { hash } = await submitTransaction(signed);

  // Only AFTER the seal is on-chain do we stash the secret locally.
  await saveSecret({
    id: `${bombId}:${index}`,
    bombId,
    index,
    imageDataUrl: panelImageDataUrl,
    contentHashHex: toHex(contentHash),
    saltHex: toHex(salt),
    sealedAt: Date.now(),
  });

  return { index, seamDataUrl, commitmentHex: toHex(commitment), txHash: hash };
}

export interface RevealResult {
  index: number;
  /** The now-public panel body to upload so everyone can unfold it. */
  imageDataUrl: string;
  txHash: string;
}

/**
 * Unfold a panel: read the local secret, prove it on-chain against the sealed
 * commitment, then surface the body for public upload. Clears the secret once
 * the reveal succeeds.
 */
export async function revealPanel(params: {
  bombId: string;
  index: number;
  contributorAddress: string;
  signXdr: SignXdr;
}): Promise<RevealResult> {
  const { bombId, index, contributorAddress, signXdr } = params;

  const secret = await loadSecret(bombId, index);
  if (!secret) {
    throw new Error(
      "This panel's secret isn't on this device — it can only be unfolded from where it was sealed."
    );
  }

  const xdr = await buildRevealPanelTx(
    contributorAddress,
    bombId,
    index,
    fromHex(secret.contentHashHex),
    fromHex(secret.saltHex)
  );
  const signed = await signXdr(xdr);
  const { hash } = await submitTransaction(signed);

  await clearSecret(bombId, index);

  return { index, imageDataUrl: secret.imageDataUrl, txHash: hash };
}
