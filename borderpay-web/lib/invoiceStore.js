import {
  getActiveGatewayAddress,
  SEPOLIA_CHAIN_ID_DECIMAL,
} from "../constants/contracts.js";
import { FEE_POLICY_VERSION } from "./feePolicy.js";

/**
 * BorderPay — Local Invoice Snapshot Store & Session UI Cache
 */

const STORAGE_KEY_SNAPSHOTS = "borderpay_local_invoices_v3";
const STORAGE_KEY_LEGACY = "borderpay_local_invoices_v2";
const SESSION_CACHE_PREFIX = "bp_inv_cache";

function hasWindow() {
  return typeof window !== "undefined";
}

export function buildSessionInvoiceCacheKey(chainId, contractAddress, orderId) {
  const c = String(chainId || SEPOLIA_CHAIN_ID_DECIMAL).toLowerCase();
  const g = String(contractAddress || getActiveGatewayAddress() || "").toLowerCase();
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

export function buildImmutableInvoiceSnapshot({
  onChainRegistered = false,
  orderId,
  chainId = SEPOLIA_CHAIN_ID_DECIMAL,
  contractAddress = getActiveGatewayAddress(),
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
  return {
    onChainRegistered: Boolean(onChainRegistered),
    orderId: String(orderId || ""),
    chainId: Number(chainId || SEPOLIA_CHAIN_ID_DECIMAL),
    contractAddress: String(contractAddress || ""),
    receiver: String(receiver || ""),
    tokenOut: String(tokenOut || ""),
    tokenOutSymbol: String(tokenOutSymbol || "mUSD"),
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
}

export function getLocalInvoices() {
  if (!hasWindow()) return [];
  try {
    const rawPrimary = window.localStorage.getItem(STORAGE_KEY_SNAPSHOTS);
    const rawFallback = window.localStorage.getItem(STORAGE_KEY_LEGACY);

    const primaryList = rawPrimary ? JSON.parse(rawPrimary) : [];
    const fallbackList = rawFallback ? JSON.parse(rawFallback) : [];

    const combined = [
      ...(Array.isArray(primaryList) ? primaryList : []),
      ...(Array.isArray(fallbackList) ? fallbackList : []),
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
    const raw = window.localStorage.getItem(STORAGE_KEY_SNAPSHOTS);
    const existing = raw ? JSON.parse(raw) : [];
    const filtered = (Array.isArray(existing) ? existing : []).filter(
      (item) => String(item.orderId || "").toLowerCase() !== String(invoice.orderId).toLowerCase()
    );

    const record = {
      ...invoice,
      createdAt: invoice.createdAt || Math.floor(Date.now() / 1000),
    };

    const updated = [record, ...filtered].slice(0, 60);
    window.localStorage.setItem(STORAGE_KEY_SNAPSHOTS, JSON.stringify(updated));

    if (record.contractAddress) {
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

  for (const key of [STORAGE_KEY_SNAPSHOTS, STORAGE_KEY_LEGACY]) {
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
  window.localStorage.removeItem(STORAGE_KEY_SNAPSHOTS);
  window.localStorage.removeItem(STORAGE_KEY_LEGACY);
}
