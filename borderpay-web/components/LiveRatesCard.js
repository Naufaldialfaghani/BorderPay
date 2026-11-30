"use client";
import { useState, useEffect, useCallback } from "react";
import { ethers } from "ethers";
import {
  TOKENS,
  CONTRACT_ADDRESSES,
  SWAP_ABI,
  V3_GATEWAY_ABI,
  SEPOLIA_RPC_URL,
  isV3GatewayConfigured,
  findTokenBySymbol,
} from "../constants/contracts";
import {
  DEFAULT_MOCK_CONTRACT_RATES,
  SAME_TOKEN_FEE_USD_STR,
  CROSS_TOKEN_FEE_USD_STR,
  computeLockedQuoteForToken,
  formatWeiAmount,
  formatScaledRate,
} from "../lib/feePolicy";
import { TokenIcon, IconSwap, IconRefresh } from "./Icons";

const INITIAL_RATE_MATRIX = {
  "mUSD-mEUR": "0.9200",
  "mEUR-mUSD": "1.0870",
  "mUSD-mJPY": "150.0000",
  "mJPY-mUSD": "0.0067",
  "mEUR-mJPY": "163.0000",
  "mJPY-mEUR": "0.0061",
};

export default function LiveRatesCard() {
  const [rates, setRates] = useState(INITIAL_RATE_MATRIX);
  const [rateMatrixBig, setRateMatrixBig] = useState(DEFAULT_MOCK_CONTRACT_RATES);
  const [loading, setLoading] = useState(false);
  const [simAmount, setSimAmount] = useState("100");
  const [simTokenIn, setSimTokenIn] = useState(TOKENS[0].address);
  const [simTokenOut, setSimTokenOut] = useState(TOKENS[1].address);
  const [lastUpdated, setLastUpdated] = useState("Siap");
  const [isFlipped, setIsFlipped] = useState(false);

  // External Read-Only Market Reference (CoinGecko - NEVER alters smart contract settlement)
  const [marketRef, setMarketRef] = useState(null);
  const [loadingMarket, setLoadingMarket] = useState(false);

  const fetchContractRates = useCallback(async () => {
    setLoading(true);
    try {
      const provider = new ethers.JsonRpcProvider(SEPOLIA_RPC_URL);
      const useV3 = isV3GatewayConfigured();
      const contract = new ethers.Contract(
        useV3 ? CONTRACT_ADDRESSES.CoinSwapPaymentV3 : CONTRACT_ADDRESSES.CoinSwapPayment,
        useV3 ? V3_GATEWAY_ABI : SWAP_ABI,
        provider
      );

      const pairs = [
        { from: TOKENS[0], to: TOKENS[1] },
        { from: TOKENS[1], to: TOKENS[0] },
        { from: TOKENS[0], to: TOKENS[2] },
        { from: TOKENS[2], to: TOKENS[0] },
        { from: TOKENS[1], to: TOKENS[2] },
        { from: TOKENS[2], to: TOKENS[1] },
      ];

      const displayUpdates = {};
      const matrixUpdates = {};

      await Promise.all(
        pairs.map(async (p) => {
          try {
            const raw = await contract.mockRates(p.from.address, p.to.address);
            const rawBig = BigInt(raw);
            if (rawBig > 0n) {
              displayUpdates[`${p.from.symbol}-${p.to.symbol}`] = formatScaledRate(rawBig, 4);
              matrixUpdates[`${p.from.address.toLowerCase()}->${p.to.address.toLowerCase()}`] =
                rawBig;
            }
          } catch {
            // Keep baseline mock matrix on single pair failure
          }
        })
      );

      if (Object.keys(displayUpdates).length > 0) {
        setRates((prev) => ({ ...prev, ...displayUpdates }));
        setRateMatrixBig((prev) => ({ ...prev, ...matrixUpdates }));
      }
      setLastUpdated("Terbaca dari Sepolia");
    } catch {
      setLastUpdated("Menggunakan baseline lokal kontrak");
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchExternalMarketReference = useCallback(async () => {
    setLoadingMarket(true);
    try {
      const res = await fetch(
        "https://api.coingecko.com/api/v3/simple/price?ids=ethereum,usd-coin,chainlink&vs_currencies=usd",
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = await res.json();
        setMarketRef({
          usdc: data["usd-coin"]?.usd ?? null,
          eth: data.ethereum?.usd ?? null,
          link: data.chainlink?.usd ?? null,
          fetchedAt: new Date().toLocaleTimeString("id-ID", {
            hour: "2-digit",
            minute: "2-digit",
          }),
        });
      }
    } catch {
      // Optional reference only
    } finally {
      setLoadingMarket(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        fetchContractRates();
        fetchExternalMarketReference();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [fetchContractRates, fetchExternalMarketReference]);

  const tokenInInfo =
    TOKENS.find((t) => t.address.toLowerCase() === simTokenIn.toLowerCase()) || TOKENS[0];
  const tokenOutInfo =
    TOKENS.find((t) => t.address.toLowerCase() === simTokenOut.toLowerCase()) || TOKENS[1];

  const handleFlip = () => {
    setSimTokenIn(simTokenOut);
    setSimTokenOut(simTokenIn);
    setIsFlipped((f) => !f);
  };

  const handleSelectPair = (symIn, symOut) => {
    const inTok = findTokenBySymbol(symIn);
    const outTok = findTokenBySymbol(symOut);
    if (inTok && outTok) {
      setSimTokenIn(inTok.address);
      setSimTokenOut(outTok.address);
    }
  };

  // Compute deterministic fixed-fee + locked principal simulation (exact V3 BigInt match)
  let simQuote = null;
  try {
    const outWei = ethers.parseUnits(simAmount || "0", 18);
    if (outWei > 0n) {
      const inLower = tokenInInfo.address.toLowerCase();
      const outLower = tokenOutInfo.address.toLowerCase();
      const usdLower = CONTRACT_ADDRESSES.mUSD.toLowerCase();
      simQuote = computeLockedQuoteForToken({
        tokenInAddress: tokenInInfo.address,
        tokenOutAddress: tokenOutInfo.address,
        exactAmountOutWei: outWei,
        rateInToOut: inLower === outLower ? 10000n : rateMatrixBig[`${inLower}->${outLower}`] ?? 0n,
        rateInToUsd: inLower === usdLower ? 10000n : rateMatrixBig[`${inLower}->${usdLower}`] ?? 0n,
      });
    }
  } catch {
    simQuote = null;
  }

  const pairKey = `${tokenInInfo.symbol}-${tokenOutInfo.symbol}`;
  const currentPairRate =
    tokenInInfo.address.toLowerCase() === tokenOutInfo.address.toLowerCase()
      ? "1.0000"
      : rates[pairKey] || "0.0000";

  return (
    <div className="space-y-6 text-[#0B192C]">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#0B192C] tracking-tight">
            Kurs Kontrak Mock & Simulator V3
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Rasio mock smart contract Sepolia ({isV3GatewayConfigured() ? "V3" : "V2 Baseline"}) untuk mUSD (USDC Mock), mEUR (ETH Mock), dan mJPY (LINK Mock).
          </p>
        </div>

        <button
          type="button"
          onClick={fetchContractRates}
          disabled={loading}
          className="btn-press self-start sm:self-auto flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 transition shadow-xs cursor-pointer"
        >
          <IconRefresh className="w-3.5 h-3.5 text-blue-600" isSpinning={loading} />
          <span>{loading ? "Menyinkronkan..." : "Segarkan Kurs Kontrak"}</span>
        </button>
      </div>

      {/* Main V3 Settlement Quote Simulator */}
      <div className="rounded-3xl p-4 sm:p-6 lg:p-8 glass-panel space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-4">
          {/* Desired Merchant Net Output */}
          <div className="min-w-0 p-4 sm:p-5 rounded-2xl glass-sub-card space-y-2">
            <span className="text-[11px] font-extrabold uppercase text-slate-500 tracking-wider block">
              TAGIHAN DITERIMA MERCHANT
            </span>
            <div className="flex items-center justify-between gap-2.5 min-w-0">
              <input
                type="number"
                step="any"
                min="0"
                value={simAmount}
                onChange={(e) => setSimAmount(e.target.value)}
                placeholder="100"
                className="min-w-0 flex-1 text-xl sm:text-3xl font-extrabold text-[#0B192C] bg-transparent focus:outline-none"
              />
              <div className="flex items-center gap-1.5 bg-white/90 border border-slate-200 px-2.5 sm:px-3 py-1.5 rounded-xl shrink-0">
                <TokenIcon symbol={tokenOutInfo.symbol} size="w-5 h-5" />
                <select
                  value={simTokenOut}
                  onChange={(e) => setSimTokenOut(e.target.value)}
                  className="bg-transparent font-bold text-xs text-slate-800 focus:outline-none cursor-pointer"
                >
                  {TOKENS.map((t) => (
                    <option key={t.address} value={t.address}>
                      {t.symbol} ({t.displayAlias})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <span className="text-[11px] text-slate-500 font-medium block truncate">
              {tokenOutInfo.name}
            </span>
          </div>

          {/* Flip Button */}
          <div className="flex justify-center -my-2 md:my-0">
            <button
              type="button"
              onClick={handleFlip}
              style={{ transform: isFlipped ? "rotate(180deg)" : "rotate(0deg)" }}
              className="btn-press w-11 h-11 rounded-full bg-[#1951FC] hover:bg-blue-600 text-white flex items-center justify-center shadow-md shadow-blue-500/30 transition-transform duration-300 cursor-pointer"
              title="Tukar Posisi Token"
            >
              <IconSwap className="w-5 h-5" />
            </button>
          </div>

          {/* Payer Total Debit (Principal + Fixed Platform Fee) */}
          <div className="min-w-0 p-4 sm:p-5 rounded-2xl glass-sub-card space-y-2">
            <span className="text-[11px] font-extrabold uppercase text-slate-500 tracking-wider block">
              TOTAL DEBIT PEMBAYAR (TERMASUK FEE)
            </span>
            <div className="flex items-center justify-between gap-2.5 min-w-0">
              <div className="min-w-0 flex-1 text-xl sm:text-3xl font-extrabold text-[#1951FC] truncate font-mono">
                {simQuote?.available
                  ? formatWeiAmount(simQuote.totalDebitWei, { maxFractionDigits: 4 })
                  : "0.00"}
              </div>
              <div className="flex items-center gap-1.5 bg-white/90 border border-slate-200 px-2.5 sm:px-3 py-1.5 rounded-xl shrink-0">
                <TokenIcon symbol={tokenInInfo.symbol} size="w-5 h-5" />
                <select
                  value={simTokenIn}
                  onChange={(e) => setSimTokenIn(e.target.value)}
                  className="bg-transparent font-bold text-xs text-slate-800 focus:outline-none cursor-pointer"
                >
                  {TOKENS.map((t) => (
                    <option key={t.address} value={t.address}>
                      {t.symbol} ({t.displayAlias})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <span className="text-[11px] text-slate-500 font-medium block truncate">
              {tokenInInfo.name}
            </span>
          </div>
        </div>

        {/* Deterministic Breakdown Pill */}
        {simQuote?.available && (
          <div className="p-4 rounded-2xl bg-[#0B192C] text-white text-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
              <span className="text-blue-200">
                Pokok: {formatWeiAmount(simQuote.principalInWei, { maxFractionDigits: 6 })}{" "}
                {tokenInInfo.symbol}
              </span>
              <span className="text-emerald-300">
                Biaya Platform Tetap: +{formatWeiAmount(simQuote.platformFeeWei, { maxFractionDigits: 6 })}{" "}
                {tokenInInfo.symbol} (
                {simQuote.isSameToken
                  ? `${SAME_TOKEN_FEE_USD_STR} mUSD-eq`
                  : `${CROSS_TOKEN_FEE_USD_STR} mUSD-eq`}
                )
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/15 text-[11px] text-blue-100">
              <span>
                Kurs Kontrak: 1 {tokenInInfo.symbol} = {currentPairRate} {tokenOutInfo.symbol}
              </span>
              <span>Status RPC: {lastUpdated}</span>
            </div>
          </div>
        )}

        <p className="text-[11px] text-slate-500 leading-relaxed">
          Simulasi memakai aturan pembulatan ke atas (`ceil`) identik dengan{" "}
          <code className="font-mono text-slate-700">CoinSwapPaymentV3.sol</code>. Setelah invoice didaftarkan, quote ini dikunci di Sepolia dan kebal terhadap perubahan kurs selanjutnya.
        </p>
      </div>

      {/* 6 Configured Mock Pool Rate Cards */}
      <div className="space-y-3">
        <p className="text-[11px] text-slate-500 font-bold uppercase tracking-wider">
          PASANGAN KURS KONTRAK SEPOLIA (KLIK UNTUK SIMULASI)
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { in: "mUSD", out: "mEUR", alias: "USDC->ETH Mock", rate: rates["mUSD-mEUR"] },
            { in: "mEUR", out: "mUSD", alias: "ETH->USDC Mock", rate: rates["mEUR-mUSD"] },
            { in: "mUSD", out: "mJPY", alias: "USDC->LINK Mock", rate: rates["mUSD-mJPY"] },
            { in: "mJPY", out: "mUSD", alias: "LINK->USDC Mock", rate: rates["mJPY-mUSD"] },
            { in: "mEUR", out: "mJPY", alias: "ETH->LINK Mock", rate: rates["mEUR-mJPY"] },
            { in: "mJPY", out: "mEUR", alias: "LINK->ETH Mock", rate: rates["mJPY-mEUR"] },
          ].map((pair) => {
            const isSelected =
              tokenInInfo.symbol === pair.in && tokenOutInfo.symbol === pair.out;
            return (
              <button
                key={`${pair.in}-${pair.out}`}
                type="button"
                onClick={() => handleSelectPair(pair.in, pair.out)}
                className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
                  isSelected
                    ? "bg-blue-50 border-blue-600 shadow-sm"
                    : "glass-panel hover:bg-white/90"
                }`}
              >
                <div className="text-[11px] font-bold text-slate-600 mb-0.5">
                  {pair.in} → {pair.out}
                </div>
                <div className="text-[10px] text-slate-400 font-semibold mb-1">{pair.alias}</div>
                <div className="text-base font-mono font-extrabold text-[#0B192C]">
                  {pair.rate}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Strictly Separated CoinGecko Real-Market Read-Only Reference */}
      <div className="rounded-3xl p-4 sm:p-6 surface-card space-y-3 border border-slate-200/80">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-[#0B192C]">
              Referensi Harga Pasar Eksternal (CoinGecko — Read-Only)
            </h2>
            <p className="text-[11px] text-slate-500">
              Informasi terpisah dari pasar kripto nyata untuk pembanding. Tidak pernah memengaruhi nilai settlement mock-token atau invoice QR yang sudah terkunci.
            </p>
          </div>
          <button
            type="button"
            onClick={fetchExternalMarketReference}
            disabled={loadingMarket}
            className="text-xs font-bold text-blue-700 hover:underline cursor-pointer"
          >
            {loadingMarket ? "Memuat..." : marketRef?.fetchedAt ? `Diperbarui ${marketRef.fetchedAt}` : "Muat Referensi"}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono">
          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
            <span className="text-[10px] font-sans font-bold text-slate-500 block">
              Real Market USDC (Ref. mUSD)
            </span>
            <span className="font-extrabold text-[#0B192C]">
              {marketRef?.usdc != null ? `$${Number(marketRef.usdc).toFixed(4)}` : "Belum dimuat"}
            </span>
          </div>
          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
            <span className="text-[10px] font-sans font-bold text-slate-500 block">
              Real Market ETH (Bukan nilai mEUR)
            </span>
            <span className="font-extrabold text-[#0B192C]">
              {marketRef?.eth != null
                ? `$${Number(marketRef.eth).toLocaleString("en-US", { maximumFractionDigits: 2 })}`
                : "Belum dimuat"}
            </span>
          </div>
          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
            <span className="text-[10px] font-sans font-bold text-slate-500 block">
              Real Market LINK (Bukan nilai mJPY)
            </span>
            <span className="font-extrabold text-[#0B192C]">
              {marketRef?.link != null ? `$${Number(marketRef.link).toFixed(2)}` : "Belum dimuat"}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
