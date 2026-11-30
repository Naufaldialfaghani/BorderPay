import { ethers } from "ethers";
import { CONTRACT_ADDRESSES, TOKENS, findTokenBySymbol } from "../constants/contracts.js";

export const FEE_POLICY_VERSION = "fixed";
export const FEE_POLICY_VERSION_NUMBER = 1;
export const RATE_PRECISION = 10000n;
export const TOKEN_DECIMALS = 18;

// Simulated USD-equivalent fixed fee schedule (academic testnet policy)
export const SAME_TOKEN_FEE_USD_STR = "0.05";
export const CROSS_TOKEN_FEE_USD_STR = "0.10";
export const SAME_TOKEN_FEE_USD_WEI = ethers.parseUnits(SAME_TOKEN_FEE_USD_STR, TOKEN_DECIMALS);
export const CROSS_TOKEN_FEE_USD_WEI = ethers.parseUnits(CROSS_TOKEN_FEE_USD_STR, TOKEN_DECIMALS);

// Baseline Sepolia mock-contract pool rates
// Key format: `${tokenInLower}->${tokenOutLower}` scaled by RATE_PRECISION (10000 = 1.0000)
const USD_LOWER = CONTRACT_ADDRESSES.mUSD.toLowerCase();
const EUR_LOWER = CONTRACT_ADDRESSES.mEUR.toLowerCase();
const JPY_LOWER = CONTRACT_ADDRESSES.mJPY.toLowerCase();

export const DEFAULT_MOCK_CONTRACT_RATES = {
  [`${USD_LOWER}->${EUR_LOWER}`]: 9200n,
  [`${EUR_LOWER}->${USD_LOWER}`]: 10870n,
  [`${USD_LOWER}->${JPY_LOWER}`]: 1500000n,
  [`${JPY_LOWER}->${USD_LOWER}`]: 67n,
  [`${EUR_LOWER}->${JPY_LOWER}`]: 1630000n,
  [`${JPY_LOWER}->${EUR_LOWER}`]: 61n,
};

// Hypothetical commercial projection model constants (academic report reference)
export const BUSINESS_PROJECTION_REFERENCE = {
  referenceDate: "29 November 2026",
  idrPerUsdc: 18347.76,
  sameTokenShare: 0.7,
  swapShare: 0.3,
  sameTokenFeeUsd: 0.05,
  swapFeeUsd: 0.1,
  variableCostIdrPerTx: 50,
  years: [
    { year: 1, label: "Tahun 1", monthlyTx: 1000, monthlyFixedCostIdr: 3_000_000 },
    { year: 2, label: "Tahun 2", monthlyTx: 3000, monthlyFixedCostIdr: 4_000_000 },
    { year: 3, label: "Tahun 3", monthlyTx: 5000, monthlyFixedCostIdr: 5_000_000 },
  ],
};

export function ceilDivBigInt(numerator, denominator) {
  const num = BigInt(numerator);
  const den = BigInt(denominator);
  if (den <= 0n) {
    throw new Error("Denominator must be positive for ceiling division");
  }
  if (num === 0n) return 0n;
  return (num + den - 1n) / den;
}

export function parseTokenUnitsStrict(amountStr, decimals = TOKEN_DECIMALS) {
  const cleaned = typeof amountStr === "string" ? amountStr.trim() : String(amountStr ?? "").trim();
  if (!cleaned) {
    throw new Error("Nominal jumlah token wajib diisi.");
  }
  const wei = ethers.parseUnits(cleaned, decimals);
  if (wei <= 0n) {
    throw new Error("Jumlah pembayaran harus lebih besar dari 0.");
  }
  return wei;
}

/**
 * Pure BigInt fixed-point formatting without JavaScript floating-point precision loss.
 */
export function formatWeiAmount(weiValue, { maxFractionDigits = 6, minFractionDigits = 2, groupThousands = true } = {}) {
  try {
    const rawWei = BigInt(weiValue ?? 0n);
    const negative = rawWei < 0n;
    const absWei = negative ? -rawWei : rawWei;
    const formatted = ethers.formatUnits(absWei, TOKEN_DECIMALS);
    const [intPartRaw, fracPartRaw = ""] = formatted.split(".");

    const intPart = groupThousands
      ? intPartRaw.replace(/\B(?=(\d{3})+(?!\d))/g, ",")
      : intPartRaw;

    let frac = fracPartRaw.slice(0, maxFractionDigits).replace(/0+$/, "");
    if (frac.length < minFractionDigits) {
      frac = frac.padEnd(minFractionDigits, "0");
    }

    const prefix = negative ? "-" : "";
    return frac.length > 0 ? `${prefix}${intPart}.${frac}` : `${prefix}${intPart}`;
  } catch {
    return "0.00";
  }
}

export function formatScaledRate(rateScaled, maxDecimals = 4) {
  try {
    const rate = BigInt(rateScaled ?? 0n);
    if (rate <= 0n) return "0.0000";
    const scaled = ethers.formatUnits(rate, 4);
    const [intPart, fracPart = ""] = scaled.split(".");
    const padded = fracPart.padEnd(maxDecimals, "0").slice(0, maxDecimals);
    return `${intPart}.${padded}`;
  } catch {
    return "0.0000";
  }
}

export function calculatePlatformFeeWei({
  tokenInAddress,
  tokenOutAddress,
  usdReferenceAddress = CONTRACT_ADDRESSES.mUSD,
  rateInToUsd,
}) {
  const inLower = String(tokenInAddress || "").toLowerCase();
  const outLower = String(tokenOutAddress || "").toLowerCase();
  const usdLower = String(usdReferenceAddress || CONTRACT_ADDRESSES.mUSD).toLowerCase();

  const isSameToken = Boolean(inLower) && inLower === outLower;
  const usdFeeWei = isSameToken ? SAME_TOKEN_FEE_USD_WEI : CROSS_TOKEN_FEE_USD_WEI;

  if (inLower === usdLower) {
    return {
      isSameToken,
      usdFeeWei,
      platformFeeWei: usdFeeWei,
      feeRateToUsd: RATE_PRECISION,
    };
  }

  const rate = BigInt(rateInToUsd ?? 0n);
  if (rate <= 0n) {
    return {
      isSameToken,
      usdFeeWei,
      platformFeeWei: 0n,
      feeRateToUsd: 0n,
      unavailable: true,
    };
  }

  const platformFeeWei = ceilDivBigInt(usdFeeWei * RATE_PRECISION, rate);
  return {
    isSameToken,
    usdFeeWei,
    platformFeeWei,
    feeRateToUsd: rate,
    unavailable: false,
  };
}

export function computeLockedQuoteForToken({
  tokenInAddress,
  tokenOutAddress,
  usdReferenceAddress = CONTRACT_ADDRESSES.mUSD,
  exactAmountOutWei,
  rateInToOut,
  rateInToUsd,
}) {
  const inLower = String(tokenInAddress || "").toLowerCase();
  const outLower = String(tokenOutAddress || "").toLowerCase();
  const outWei = BigInt(exactAmountOutWei ?? 0n);

  if (!inLower || !outLower || outWei <= 0n) {
    return {
      tokenInAddress,
      isSameToken: false,
      principalInWei: "0",
      platformFeeWei: "0",
      totalDebitWei: "0",
      lockedRate: "0",
      feeRateToUsd: "0",
      available: false,
    };
  }

  const isSameToken = inLower === outLower;
  const lockedRateBig = isSameToken ? RATE_PRECISION : BigInt(rateInToOut ?? 0n);
  if (!isSameToken && lockedRateBig <= 0n) {
    return {
      tokenInAddress,
      isSameToken: false,
      principalInWei: "0",
      platformFeeWei: "0",
      totalDebitWei: "0",
      lockedRate: "0",
      feeRateToUsd: "0",
      available: false,
    };
  }

  const feeCalc = calculatePlatformFeeWei({
    tokenInAddress,
    tokenOutAddress,
    usdReferenceAddress,
    rateInToUsd,
  });

  if (feeCalc.unavailable) {
    return {
      tokenInAddress,
      isSameToken,
      principalInWei: "0",
      platformFeeWei: "0",
      totalDebitWei: "0",
      lockedRate: "0",
      feeRateToUsd: "0",
      available: false,
    };
  }

  const principalWei = isSameToken
    ? outWei
    : ceilDivBigInt(outWei * RATE_PRECISION, lockedRateBig);
  const totalDebitWei = principalWei + feeCalc.platformFeeWei;

  return {
    tokenInAddress,
    isSameToken,
    principalInWei: principalWei.toString(),
    platformFeeWei: feeCalc.platformFeeWei.toString(),
    totalDebitWei: totalDebitWei.toString(),
    lockedRate: lockedRateBig.toString(),
    feeRateToUsd: feeCalc.feeRateToUsd.toString(),
    available: true,
  };
}

export function buildAllLockedQuotes({
  tokens = TOKENS,
  usdReferenceAddress = CONTRACT_ADDRESSES.mUSD,
  tokenOutAddress,
  exactAmountOutWei,
  rateMap = DEFAULT_MOCK_CONTRACT_RATES,
}) {
  const quotesByToken = {};
  const supportedInputTokens = [];
  const outLower = String(tokenOutAddress || "").toLowerCase();
  const usdLower = String(usdReferenceAddress || CONTRACT_ADDRESSES.mUSD).toLowerCase();

  for (const tok of tokens) {
    const inLower = tok.address.toLowerCase();
    const rateInToOut =
      inLower === outLower ? RATE_PRECISION : BigInt(rateMap[`${inLower}->${outLower}`] ?? 0n);
    const rateInToUsd =
      inLower === usdLower ? RATE_PRECISION : BigInt(rateMap[`${inLower}->${usdLower}`] ?? 0n);

    const quote = computeLockedQuoteForToken({
      tokenInAddress: tok.address,
      tokenOutAddress,
      usdReferenceAddress,
      exactAmountOutWei,
      rateInToOut,
      rateInToUsd,
    });

    if (quote.available) {
      quotesByToken[inLower] = quote;
      supportedInputTokens.push(tok.address);
    }
  }

  return { quotesByToken, supportedInputTokens };
}

/**
 * Compact URL serializer for cross-device immutable quote snapshots.
 * Format: "mUSD:principalWei:feeWei:lockedRate;mEUR:...;mJPY:..."
 */
export function encodeLockedQuotesParam(quotesByToken = {}, tokenOutAddress = "") {
  const parts = [];
  for (const tok of TOKENS) {
    const q = quotesByToken[tok.address.toLowerCase()];
    if (!q || !q.available) continue;
    parts.push(`${tok.symbol}:${q.principalInWei}:${q.platformFeeWei}:${q.lockedRate}`);
  }
  return parts.join(";");
}

export function decodeLockedQuotesParam(rawParam = "", tokenOutAddress = "") {
  if (!rawParam || typeof rawParam !== "string") return {};
  const outLower = String(tokenOutAddress || "").toLowerCase();
  const result = {};

  for (const segment of rawParam.split(";")) {
    const [sym, principalStr, feeStr, rateStr] = segment.split(":");
    if (!sym || !principalStr || !feeStr || !rateStr) continue;
    const tok = findTokenBySymbol(sym);
    if (!tok) continue;
    try {
      const principal = BigInt(principalStr);
      const fee = BigInt(feeStr);
      const rate = BigInt(rateStr);
      if (principal <= 0n || rate <= 0n) continue;
      const inLower = tok.address.toLowerCase();
      result[inLower] = {
        tokenInAddress: tok.address,
        isSameToken: Boolean(outLower) && inLower === outLower,
        principalInWei: principal.toString(),
        platformFeeWei: fee.toString(),
        totalDebitWei: (principal + fee).toString(),
        lockedRate: rate.toString(),
        feeRateToUsd: "10000",
        available: true,
      };
    } catch {
      // Ignore malformed segment; integrity check rejects partial params cleanly
    }
  }
  return result;
}

export function computeGasCostWei(gasUsed, effectiveGasPrice) {
  try {
    const used = BigInt(gasUsed ?? 0n);
    const price = BigInt(effectiveGasPrice ?? 0n);
    if (used <= 0n || price <= 0n) return 0n;
    return used * price;
  } catch {
    return 0n;
  }
}

export function formatEthGasWei(gasCostWei, maxDecimals = 6) {
  return formatWeiAmount(gasCostWei, {
    maxFractionDigits: maxDecimals,
    minFractionDigits: 4,
    groupThousands: false,
  });
}

export function computeHypotheticalBusinessProjections(config = BUSINESS_PROJECTION_REFERENCE) {
  const blendedFeeUsdPerTx =
    config.sameTokenShare * config.sameTokenFeeUsd + config.swapShare * config.swapFeeUsd;

  return config.years.map((yr) => {
    const sameTxMonthly = Math.round(yr.monthlyTx * config.sameTokenShare);
    const swapTxMonthly = yr.monthlyTx - sameTxMonthly;
    const grossRevenueUsdMonthly =
      sameTxMonthly * config.sameTokenFeeUsd + swapTxMonthly * config.swapFeeUsd;
    const grossRevenueIdrMonthly = grossRevenueUsdMonthly * config.idrPerUsdc;
    const variableCostIdrMonthly = yr.monthlyTx * config.variableCostIdrPerTx;
    const totalCostIdrMonthly = variableCostIdrMonthly + yr.monthlyFixedCostIdr;
    const netOperatingIdrMonthly = grossRevenueIdrMonthly - totalCostIdrMonthly;

    return {
      year: yr.year,
      label: yr.label,
      monthlyTx: yr.monthlyTx,
      annualTx: yr.monthlyTx * 12,
      sameTxMonthly,
      swapTxMonthly,
      blendedFeeUsdPerTx,
      grossRevenueUsdMonthly,
      grossRevenueUsdAnnual: grossRevenueUsdMonthly * 12,
      grossRevenueIdrMonthly,
      grossRevenueIdrAnnual: grossRevenueIdrMonthly * 12,
      variableCostIdrMonthly,
      fixedCostIdrMonthly: yr.monthlyFixedCostIdr,
      totalCostIdrMonthly,
      netOperatingIdrMonthly,
      netOperatingIdrAnnual: netOperatingIdrMonthly * 12,
    };
  });
}
