import { CONTRACT_ADDRESSES, SEPOLIA_CHAIN_ID_DECIMAL } from "../constants/contracts.js";
import { FEE_POLICY_VERSION } from "./feePolicy.js";

/**
 * BorderPay — Local Invoice History & Session UI Cache
 *
 * IMPORTANT ARCHITECTURE NOTE:
 * Authoritative immutable invoice state and locked quotes live on Ethereum Sepolia
 * in CoinSwapPaymentV3. localStorage stores merchant history on this browser, and
 * sessionStorage holds an ephemeral UI cache keyed by (chainId, contract, orderId).
 * Browser storage and URL parameters are always treated as untrusted hints when
 * rendering or validating a V3 checkout.
 */

const STORAGE_KEY_V3 = "borderpay_local_invoices_v3";
const STORAGE_KEY_LEGACY = "borderpay_local_invoices_v2";
const SESSION_CACHE_PREFIX = "bp_inv_cache";

function hasWindow() {
  return typeof window !== "undefined";
}

export function buildSessionInvoiceCacheKey(chainId, contractAddress, orderId) {
  const c = String(chainId || SEPOLIA_CHAIN_ID_DECIMAL).toLowerCase();
  const g = String(contractAddress || CONTRACT_ADDRESSES.CoinSwapPaymentV3 || "").toLowerCase();
  const o = String(orderId || "").toLowerCase();
  return `${SESSION_CACHE_PREFIX}_${c}_${g}_${o}`;
}

export function cacheCheckoutInvoiceSnapshot(snapshot) {
  if (!hasWindow() || !snapshot?.orderId || !snapshot?.contractAddress) return;
  try {
    const key = buildSessionInvoiceCacheKey(
      snapshot.chainId,
      snapshot.contractAddress,
      snapshot.orderId
    );
    window.sessionStorage.setItem(key, JSON.stringify(snapshot));
  } catch {
    // Ignore sessionStorage quota restrictions
  }
}

export function getCachedCheckoutInvoiceSnapshot(chainId, contractAddress, orderId) {
  if (!hasWindow() || !orderId || !contractAddress) return null;
  try {
    const key = buildSessionInvoiceCacheKey(chainId, contractAddress, orderId);
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== "object" ||
      String(parsed.orderId || "").toLowerCase() !== String(orderId).toLowerCase() ||
      String(parsed.contractAddress || "").toLowerCase() !==
        String(contractAddress).toLowerCase()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Validates and freezes a normalized V3 immutable invoice snapshot record.
 * Token amounts remain serialized integer/decimal strings; no floating-point totals stored.
 */
export function buildImmutableInvoiceSnapshot({
  version = 3,
  orderId,
  chainId = SEPOLIA_CHAIN_ID_DECIMAL,
  contractAddress = CONTRACT_ADDRESSES.CoinSwapPaymentV3 || "",
  receiver,
  tokenOut,
  tokenOutSymbol,
  exactAmountOut,
  exactAmountOutWei,
  createdAt,
  deadline,
  feePolicyVersion = FEE_POLICY_VERSION,
  memo = "",
  merchantName = "",
  supportedInputTokens = [],
  lockedQuotes = {},
  integrityDigest = "",
  registrationTxHash = "",
  blockNumber = null,
  status = "ACTIVE",
  link = "",
}) {
  const snapshot = {
    version,
    orderId: String(orderId || ""),
    chainId: Number(chainId || SEPOLIA_CHAIN_ID_DECIMAL),
    contractAddress: String(contractAddress || ""),
    receiver: String(receiver || ""),
    tokenOut: String(tokenOut || ""),
    tokenOutSymbol: String(tokenOutSymbol || "mUSD"),
    // Keep legacy `tokenSymbol` and `amount` fields for backwards display helpers
    tokenSymbol: String(tokenOutSymbol || "mUSD"),
    amount: String(exactAmountOut || "0"),
    exactAmountOut: String(exactAmountOut || "0"),
    exactAmountOutWei: String(exactAmountOutWei || "0"),
    createdAt: Number(createdAt || Math.floor(Date.now() / 1000)),
    deadline: Number(deadline || 0),
    feePolicyVersion: String(feePolicyVersion || FEE_POLICY_VERSION),
    memo: String(memo || ""),
    merchantName: String(merchantName || ""),
    supportedInputTokens: [...supportedInputTokens],
    lockedQuotes: JSON.parse(JSON.stringify(lockedQuotes || {})),
    integrityDigest: String(integrityDigest || ""),
    registrationTxHash: String(registrationTxHash || ""),
    blockNumber: blockNumber ?? null,
    status: String(status || "ACTIVE"),
    link: String(link || ""),
  };
  return snapshot;
}

export function getLocalInvoices() {
  if (!hasWindow()) return [];
  try {
    const rawV3 = window.localStorage.getItem(STORAGE_KEY_V3);
    const rawLegacy = window.localStorage.getItem(STORAGE_KEY_LEGACY);

    const v3List = rawV3 ? JSON.parse(rawV3) : [];
    const legacyList = rawLegacy ? JSON.parse(rawLegacy) : [];

    const combined = [
      ...(Array.isArray(v3List) ? v3List : []),
      ...(Array.isArray(legacyList)
        ? legacyList.map((item) => ({ ...item, version: item.version || 2 }))
        : []),
    ];

    const seen = new Set();
    const deduped = [];
    for (const inv of combined) {
      const k = String(inv?.orderId || "").toLowerCase();
      if (!k || seen.has(k)) continue;
      seen.add(k);
      deduped.push(inv);
    }
    return deduped.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  } catch (e) {
    console.error("Failed to read local invoices:", e);
    return [];
  }
}

export function saveLocalInvoice(invoice) {
  if (!hasWindow() || !invoice?.orderId) return;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_V3);
    const existing = raw ? JSON.parse(raw) : [];
    const filtered = (Array.isArray(existing) ? existing : []).filter(
      (item) => String(item.orderId || "").toLowerCase() !== String(invoice.orderId).toLowerCase()
    );

    const record = {
      ...invoice,
      createdAt: invoice.createdAt || Math.floor(Date.now() / 1000),
    };

    const updated = [record, ...filtered].slice(0, 60);
    window.localStorage.setItem(STORAGE_KEY_V3, JSON.stringify(updated));

    if (record.version === 3 && record.contractAddress) {
      cacheCheckoutInvoiceSnapshot(record);
    }
  } catch (e) {
    console.error("Failed to save local invoice:", e);
  }
}

export function updateInvoiceStatus(orderId, status, extraFields = {}) {
  if (!hasWindow() || !orderId) return;
  const target = String(orderId).toLowerCase();
  const nowSec = Math.floor(Date.now() / 1000);

  for (const key of [STORAGE_KEY_V3, STORAGE_KEY_LEGACY]) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const list = JSON.parse(raw);
      if (!Array.isArray(list)) continue;
      const updated = list.map((inv) =>
        String(inv?.orderId || "").toLowerCase() === target
          ? { ...inv, ...extraFields, status, updatedAt: nowSec }
          : inv
      );
      window.localStorage.setItem(key, JSON.stringify(updated));
    } catch (e) {
      console.error("Failed to update invoice status:", e);
    }
  }
}

export function clearLocalInvoices() {
  if (!hasWindow()) return;
  window.localStorage.removeItem(STORAGE_KEY_V3);
  window.localStorage.removeItem(STORAGE_KEY_LEGACY);
}
