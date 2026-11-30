import { ethers } from "ethers";

/**
 * BorderPay — Canonical Invoice Checksum & Metadata Reference Engine
 *
 * Computes deterministic keccak256 URL tamper checks and metadata digests.
 * Checksums verify parameter integrity between QR issuance and checkout;
 * authoritative settlement state is always validated against Sepolia on-chain.
 */

const INVOICE_INTEGRITY_SALT = "BORDERPAY_CANONICAL_V2_INTEGRITY_SALT";

export function buildCanonicalInvoicePayload({
  orderId,
  receiver,
  tokenOut,
  amount,
  deadline,
  lq = "",
}) {
  const normOrderId = (orderId || "").trim();
  const normReceiver = (receiver || "").trim().toLowerCase();
  const normTokenOut = (tokenOut || "").trim().toLowerCase();
  const normAmount = (amount || "0").trim();
  const normDeadline = String(deadline || "0").trim();
  const base = `${normOrderId}|${normReceiver}|${normTokenOut}|${normAmount}|${normDeadline}|${INVOICE_INTEGRITY_SALT}`;
  return lq ? `${base}|${String(lq).trim()}` : base;
}

export function computeInvoiceChecksum({
  orderId,
  receiver,
  tokenOut,
  amount,
  deadline,
  lq = "",
}) {
  try {
    const payload = buildCanonicalInvoicePayload({
      orderId,
      receiver,
      tokenOut,
      amount,
      deadline,
      lq,
    });
    const hash = ethers.keccak256(ethers.toUtf8Bytes(payload));
    return hash.slice(2, 18);
  } catch (err) {
    console.error("Error computing invoice checksum:", err);
    return "";
  }
}

export function buildV3MetadataDigest({
  orderId,
  chainId,
  contractAddress,
  receiver,
  tokenOut,
  exactAmountOutWei,
  deadline,
  feePolicyVersion = "fixed",
  memo = "",
  merchantName = "",
}) {
  const canonical = [
    "BP",
    String(chainId || ""),
    String(contractAddress || "").toLowerCase(),
    String(orderId || "").toLowerCase(),
    String(receiver || "").toLowerCase(),
    String(tokenOut || "").toLowerCase(),
    String(exactAmountOutWei || "0"),
    String(deadline || "0"),
    String(feePolicyVersion || "fixed"),
    String(merchantName || "").trim(),
    String(memo || "").trim(),
  ].join("|");

  return ethers.keccak256(ethers.toUtf8Bytes(canonical));
}

export function encodeV3OnChainMetadataRef({ memo = "", merchantName = "" }) {
  const cleanMerchant = String(merchantName || "").trim().slice(0, 36);
  const cleanMemo = String(memo || "").trim().slice(0, 64);
  if (!cleanMerchant && !cleanMemo) return "BorderPay POS Invoice";
  if (cleanMerchant && cleanMemo) return `${cleanMerchant} | ${cleanMemo}`;
  return cleanMerchant || cleanMemo;
}

export function decodeV3OnChainMetadataRef(metadataRef = "") {
  const raw = String(metadataRef || "").trim();
  if (!raw) return { merchantName: "", memo: "" };
  const idx = raw.indexOf(" | ");
  if (idx > 0) {
    return {
      merchantName: raw.slice(0, idx).trim(),
      memo: raw.slice(idx + 3).trim(),
    };
  }
  return { merchantName: "", memo: raw };
}

/**
 * Verifies URL payload checksum (tamper-detection only, not a cryptographic merchant signature).
 */
export function verifyInvoiceIntegrity({
  orderId,
  receiver,
  tokenOut,
  amount,
  deadline,
  lq = "",
  checksum,
}) {
  if (!checksum) {
    return {
      status: "UNVERIFIED",
      isValid: false,
      isTampered: false,
      isPublicChecksumOnly: true,
      message: "Invoice tidak menyertakan checksum integritas URL.",
    };
  }

  const expectedChecksum = computeInvoiceChecksum({
    orderId,
    receiver,
    tokenOut,
    amount,
    deadline,
    lq,
  });

  if (expectedChecksum.toLowerCase() === checksum.toLowerCase()) {
    return {
      status: "VERIFIED",
      isValid: true,
      isTampered: false,
      isPublicChecksumOnly: true,
      message:
        "Checksum integritas URL cocok (memvalidasi kesesuaian teks invoice, bukan tanda tangan digital merchant).",
    };
  }

  return {
    status: "TAMPERED",
    isValid: false,
    isTampered: true,
    isPublicChecksumOnly: true,
    message: "Parameter invoice atau quote terkunci tidak cocok dengan checksum asli!",
  };
}
