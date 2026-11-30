import { ethers } from "ethers";

/**
 * BorderPay — Public URL Checksum & Canonical Metadata Hash Helper
 *
 * Legacy V2 URLs use a public client-side keccak256 checksum solely for accidental
 * link-corruption detection. A public checksum is NOT a digital signature and does
 * NOT prove merchant identity. Authoritative V3 invoices verify locked data directly
 * from the CoinSwapPaymentV3 smart contract on Ethereum Sepolia.
 */

const LEGACY_PUBLIC_CHECKSUM_SALT = "BORDERPAY_CANONICAL_V2_INTEGRITY_SALT";

export function buildCanonicalInvoicePayload({
  orderId,
  receiver,
  tokenOut,
  amount,
  deadline,
}) {
  const normOrderId = (orderId || "").trim();
  const normReceiver = (receiver || "").trim().toLowerCase();
  const normTokenOut = (tokenOut || "").trim().toLowerCase();
  const normAmount = (amount || "0").trim();
  const normDeadline = String(deadline || "0").trim();

  return `${normOrderId}|${normReceiver}|${normTokenOut}|${normAmount}|${normDeadline}|${LEGACY_PUBLIC_CHECKSUM_SALT}`;
}

export function computeInvoiceChecksum({
  orderId,
  receiver,
  tokenOut,
  amount,
  deadline,
}) {
  try {
    const payload = buildCanonicalInvoicePayload({
      orderId,
      receiver,
      tokenOut,
      amount,
      deadline,
    });
    const hash = ethers.keccak256(ethers.toUtf8Bytes(payload));
    return hash.slice(2, 18);
  } catch (err) {
    console.error("Error computing legacy URL checksum:", err);
    return "";
  }
}

/**
 * Computes a deterministic compact reference string persisted on-chain during V3 registration.
 * Binds memo, merchant display name, fee policy version, and order parameters for UI audit checks.
 */
export function buildV3MetadataDigest({
  orderId,
  chainId,
  contractAddress,
  receiver,
  tokenOut,
  exactAmountOutWei,
  deadline,
  feePolicyVersion = "v1",
  memo = "",
  merchantName = "",
}) {
  const canonical = [
    "BP3",
    String(chainId || ""),
    String(contractAddress || "").toLowerCase(),
    String(orderId || "").toLowerCase(),
    String(receiver || "").toLowerCase(),
    String(tokenOut || "").toLowerCase(),
    String(exactAmountOutWei || "0"),
    String(deadline || "0"),
    String(feePolicyVersion || "v1"),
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
 * Verifies legacy V2 public checksum parameters (tamper-check only, not cryptographic auth).
 */
export function verifyInvoiceIntegrity({
  orderId,
  receiver,
  tokenOut,
  amount,
  deadline,
  checksum,
}) {
  if (!checksum) {
    return {
      status: "UNVERIFIED",
      isValid: false,
      isTampered: false,
      isPublicChecksumOnly: true,
      message: "Invoice tidak menyertakan checksum URL publik (Legacy V2).",
    };
  }

  const expectedChecksum = computeInvoiceChecksum({
    orderId,
    receiver,
    tokenOut,
    amount,
    deadline,
  });

  if (expectedChecksum.toLowerCase() === checksum.toLowerCase()) {
    return {
      status: "VERIFIED",
      isValid: true,
      isTampered: false,
      isPublicChecksumOnly: true,
      message:
        "Checksum URL publik cocok (deteksi perubahan teks saja, bukan tanda tangan digital merchant).",
    };
  }

  return {
    status: "TAMPERED",
    isValid: false,
    isTampered: true,
    isPublicChecksumOnly: true,
    message: "Parameter URL invoice tidak cocok dengan checksum publik asli!",
  };
}
