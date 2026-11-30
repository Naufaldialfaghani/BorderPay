"use client";
import { useState } from "react";
import {
  CONTRACT_ADDRESSES,
  SEPOLIA_EXPLORER_URL,
  TOKENS,
  isV3GatewayConfigured,
} from "../constants/contracts";
import { aggregatePlatformFeesByToken, isTxForAddress } from "../lib/activityUtils";
import {
  TokenIcon,
  IconCopy,
  IconCheck,
  IconExternalLink,
  IconRefresh,
  IconDownload,
  IconSearch,
} from "./Icons";
import { useToast } from "./ToastContext";

export default function LedgerView({
  history = [],
  isLoading = false,
  historyError = "",
  walletAddress = "",
  onRefresh,
  onExportCsv,
  onOpenReceipt,
}) {
  const toast = useToast();
  const [searchQuery, setSearchQuery] = useState("");
  const [tokenFilter, setTokenFilter] = useState("ALL");
  const [onlyMine, setOnlyMine] = useState(false);
  const [selectedTx, setSelectedTx] = useState(null);
  const [copiedHash, setCopiedHash] = useState("");
  const [currentPage, setCurrentPage] = useState(1);

  const feeSummary = aggregatePlatformFeesByToken(history);
  const v3Address = isV3GatewayConfigured()
    ? CONTRACT_ADDRESSES.CoinSwapPaymentV3
    : CONTRACT_ADDRESSES.CoinSwapPayment;
  const gatewayShort = `${v3Address.slice(0, 6)}...${v3Address.slice(-4)}`;

  const copyText = (text, label) => {
    navigator.clipboard.writeText(text);
    setCopiedHash(text);
    toast.info("Tersalin", `${label} disalin ke clipboard.`);
    setTimeout(() => setCopiedHash(""), 2000);
  };

  const copySummary = (tx) => {
    const summary = `BorderPay (${tx.protocolVersion || "V2"})\nHash: ${tx.txHash}\nOrder: ${
      tx.orderId || "-"
    }\nPair: ${tx.pair}\nDibayar: ${tx.amountIn} ${tx.tokenInSymbol}${
      tx.platformFeeFormatted ? ` (Fee ${tx.platformFeeFormatted} ${tx.tokenInSymbol})` : ""
    }\nDiterima: ${tx.amountOut} ${tx.tokenOutSymbol}\nBlock: ${tx.blockNumber || "-"}`;
    navigator.clipboard.writeText(summary);
    toast.success("Ringkasan Tersalin", "Detail transaksi disalin.");
  };

  const filteredHistory = history.filter((item) => {
    if (onlyMine && walletAddress && !isTxForAddress(item, walletAddress)) {
      return false;
    }

    const q = searchQuery.toLowerCase();
    const matchesSearch =
      item.txHash.toLowerCase().includes(q) ||
      (item.orderId && item.orderId.toLowerCase().includes(q)) ||
      (item.receiver && item.receiver.toLowerCase().includes(q)) ||
      (item.sender && item.sender.toLowerCase().includes(q));

    const matchesToken =
      tokenFilter === "ALL" ||
      item.tokenInSymbol === tokenFilter ||
      item.tokenOutSymbol === tokenFilter;

    return matchesSearch && matchesToken;
  });

  const pageSize = 6;
  const totalPages = Math.max(1, Math.ceil(filteredHistory.length / pageSize));
  const displayedHistory = filteredHistory.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  const activeTx = selectedTx || (displayedHistory.length > 0 ? displayedHistory[0] : null);

  return (
    <div className="space-y-6 text-[#0B192C]">
      {/* Header */}
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-[#0B192C] tracking-tight">
          On-Chain Ledger (V3 + V2)
        </h1>
        <p className="text-xs text-slate-600 mt-0.5">
          Riwayat transaksi Sepolia (<code className="font-mono">InvoiceSettled</code> V3 dan{" "}
          <code className="font-mono">PaymentProcessed</code> V2) beserta biaya platform per token mock.
        </p>
      </div>

      {/* Summary & Per-Token Fee Totals */}
      <div className="p-5 sm:p-6 rounded-3xl glass-panel grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
        <div className="md:col-span-4 space-y-1">
          <span className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider block">
            TOTAL TRANSAKSI ON-CHAIN: {history.length}
          </span>
          <span className="text-xs text-slate-700 font-medium block">
            {historyError ||
              `V3 Locked: ${feeSummary.v3SettledCount} tx • Legacy V2: ${feeSummary.legacyV2Count} tx`}
          </span>
          <button
            type="button"
            onClick={() => copyText(v3Address, "Gateway Contract")}
            className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-blue-700 hover:underline cursor-pointer pt-0.5"
          >
            <span>
              Gateway {isV3GatewayConfigured() ? "V3" : "V2"}: {gatewayShort}
            </span>
            <IconCopy className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="md:col-span-8 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {TOKENS.map((tok) => {
            const stat = feeSummary.byToken[tok.symbol] || { formatted: "0.00", txCount: 0 };
            return (
              <div
                key={tok.symbol}
                className="p-3 rounded-2xl glass-sub-card flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <TokenIcon symbol={tok.symbol} size="w-6 h-6" />
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold text-slate-500 block truncate">
                      Fee Simulasi ({tok.symbol})
                    </span>
                    <span className="text-xs font-extrabold font-mono text-[#0B192C] block truncate">
                      {stat.formatted} {tok.symbol}
                    </span>
                  </div>
                </div>
                <span className="text-[10px] font-bold text-slate-500 shrink-0">
                  {stat.txCount} tx
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
        <div className="lg:col-span-8 min-w-0 p-4 sm:p-6 lg:p-7 rounded-3xl glass-panel space-y-4">
          {/* Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <h2 className="font-extrabold text-base text-[#0B192C]">Daftar Settlement</h2>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onExportCsv}
                className="btn-press flex items-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 transition cursor-pointer"
              >
                <IconDownload className="w-3.5 h-3.5" />
                <span>Ekspor CSV</span>
              </button>

              <button
                type="button"
                onClick={onRefresh}
                disabled={isLoading}
                className="btn-press flex items-center gap-1.5 px-3.5 py-2 sm:py-1.5 rounded-xl bg-[#1951FC] hover:bg-blue-600 text-xs font-bold text-white transition shadow-xs cursor-pointer"
              >
                <IconRefresh className="w-3.5 h-3.5" isSpinning={isLoading} />
                <span>{isLoading ? "Memuat..." : "Refresh"}</span>
              </button>
            </div>
          </div>

          {/* Filters */}
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {["ALL", "mUSD", "mEUR", "mJPY"].map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() => {
                    setTokenFilter(sym);
                    setCurrentPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                    tokenFilter === sym
                      ? "bg-[#1951FC] text-white shadow-2xs"
                      : "bg-slate-100 hover:bg-slate-200/80 text-slate-700"
                  }`}
                >
                  {sym}
                </button>
              ))}
              {walletAddress && (
                <button
                  type="button"
                  onClick={() => {
                    setOnlyMine((v) => !v);
                    setCurrentPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                    onlyMine
                      ? "bg-[#0B192C] text-white shadow-2xs"
                      : "bg-slate-100 hover:bg-slate-200/80 text-slate-700"
                  }`}
                >
                  Wallet Saya
                </button>
              )}
            </div>

            <div className="relative w-full sm:w-64">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                <IconSearch className="w-3.5 h-3.5" />
              </div>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Cari hash atau Order ID..."
                className="w-full pl-8 pr-3 py-2 sm:py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 focus:bg-white focus:border-blue-500 focus:outline-none transition"
              />
            </div>
          </div>

          {/* Mobile Card Stack */}
          <div className="sm:hidden space-y-2.5">
            {displayedHistory.length === 0 ? (
              <div className="py-10 text-center text-slate-500 text-xs font-medium rounded-xl border border-slate-200/70">
                {isLoading ? "Membaca log blockchain Sepolia..." : "Tidak ada transaksi ditemukan."}
              </div>
            ) : (
              displayedHistory.map((item) => {
                const isSelected = activeTx?.txHash === item.txHash;
                const shortHash = `${item.txHash.slice(0, 6)}..${item.txHash.slice(-4)}`;
                return (
                  <button
                    key={item.id || item.txHash}
                    type="button"
                    onClick={() => setSelectedTx(item)}
                    className={`w-full text-left p-3.5 rounded-2xl border transition space-y-2 cursor-pointer ${
                      isSelected
                        ? "bg-blue-50/80 border-blue-400"
                        : "bg-slate-50/70 border-slate-200/80 hover:border-blue-300"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-blue-700">{shortHash}</span>
                      <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-slate-200/70 text-slate-700">
                        {item.protocolVersion || "V2"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs font-mono">
                      <span className="font-bold text-slate-800">
                        {item.amountIn} {item.tokenInSymbol}
                      </span>
                      <span className="text-slate-400">→</span>
                      <span className="font-extrabold text-emerald-700">
                        {item.amountOut} {item.tokenOutSymbol}
                      </span>
                    </div>
                    {item.platformFeeFormatted && (
                      <div className="text-[11px] text-slate-600 font-mono">
                        Fee Platform: {item.platformFeeFormatted} {item.tokenInSymbol}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>

          {/* Desktop Table */}
          <div className="hidden sm:block overflow-x-auto rounded-xl border border-slate-200/70">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider font-extrabold text-[10px] border-b border-slate-200">
                <tr>
                  <th className="py-3 px-3">TX HASH</th>
                  <th className="py-3 px-3">VERSI</th>
                  <th className="py-3 px-3">TOTAL DEBIT</th>
                  <th className="py-3 px-3">FEE PLATFORM</th>
                  <th className="py-3 px-3">NET OUTPUT</th>
                  <th className="py-3 px-3">PENERIMA</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedHistory.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="py-12 text-center text-slate-500 font-medium">
                      {isLoading ? "Membaca log blockchain Sepolia..." : "Tidak ada transaksi ditemukan."}
                    </td>
                  </tr>
                ) : (
                  displayedHistory.map((item) => {
                    const isSelected = activeTx?.txHash === item.txHash;
                    const shortHash = `${item.txHash.slice(0, 6)}..${item.txHash.slice(-4)}`;
                    const shortReceiver = item.receiver
                      ? `${item.receiver.slice(0, 6)}..${item.receiver.slice(-4)}`
                      : "-";

                    return (
                      <tr
                        key={item.id || item.txHash}
                        onClick={() => setSelectedTx(item)}
                        className={`transition cursor-pointer ${
                          isSelected ? "bg-blue-50/80 font-semibold" : "hover:bg-slate-50/80"
                        }`}
                      >
                        <td className="py-3 px-3 font-mono text-blue-700">
                          <div className="flex items-center gap-1.5">
                            <span>{shortHash}</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                copyText(item.txHash, "Tx Hash");
                              }}
                              className="text-slate-400 hover:text-blue-600 cursor-pointer"
                            >
                              {copiedHash === item.txHash ? (
                                <IconCheck className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <IconCopy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                              item.protocolVersion === "V3"
                                ? "bg-blue-50 text-blue-800 border border-blue-200"
                                : "bg-slate-100 text-slate-700 border border-slate-200"
                            }`}
                          >
                            {item.protocolVersion || "V2"}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono font-bold text-slate-800">
                          {item.amountIn} {item.tokenInSymbol}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-700">
                          {item.platformFeeFormatted
                            ? `${item.platformFeeFormatted} ${item.tokenInSymbol}`
                            : "—"}
                        </td>
                        <td className="py-3 px-3 font-mono font-bold text-emerald-700">
                          {item.amountOut} {item.tokenOutSymbol}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-500">{shortReceiver}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-slate-500">
            <span>
              Menampilkan {displayedHistory.length > 0 ? (currentPage - 1) * pageSize + 1 : 0}-
              {Math.min(currentPage * pageSize, filteredHistory.length)} dari{" "}
              {filteredHistory.length} event
            </span>

            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="w-7 h-7 rounded-lg border border-slate-200 flex items-center justify-center disabled:opacity-30 hover:bg-slate-50 cursor-pointer"
              >
                ‹
              </button>
              {Array.from({ length: totalPages }).map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setCurrentPage(idx + 1)}
                  className={`w-7 h-7 rounded-lg text-xs font-bold transition cursor-pointer ${
                    currentPage === idx + 1
                      ? "bg-[#1951FC] text-white"
                      : "border border-slate-200 hover:bg-slate-50 text-slate-700"
                  }`}
                >
                  {idx + 1}
                </button>
              ))}
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="w-7 h-7 rounded-lg border border-slate-200 flex items-center justify-center disabled:opacity-30 hover:bg-slate-50 cursor-pointer"
              >
                ›
              </button>
            </div>
          </div>
        </div>

        {/* Detail Flyout */}
        <div className="lg:col-span-4 min-w-0 p-4 sm:p-6 lg:p-7 rounded-3xl glass-panel space-y-5">
          {activeTx ? (
            <>
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="min-w-0">
                  <h3 className="font-extrabold text-base text-[#0B192C]">Detail Settlement</h3>
                  <span className="text-[11px] font-mono text-slate-500 truncate block">
                    {activeTx.orderId ? `${activeTx.orderId.slice(0, 14)}...` : "-"}
                  </span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 text-[10px] font-extrabold border border-emerald-200">
                  {activeTx.protocolVersion || "V2"}
                </span>
              </div>

              <div className="p-3 rounded-2xl glass-sub-card space-y-1">
                <span className="text-[10px] font-bold uppercase text-slate-500 block tracking-wider">
                  HASH TRANSAKSI
                </span>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs text-blue-700 truncate">{activeTx.txHash}</span>
                  <button
                    type="button"
                    onClick={() => copyText(activeTx.txHash, "Tx Hash")}
                    className="text-slate-400 hover:text-blue-600 shrink-0 cursor-pointer"
                  >
                    <IconCopy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-blue-50/50 border border-blue-100 text-xs">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">
                    TOTAL DEBIT
                  </span>
                  <span className="font-mono font-extrabold text-[#0B192C] text-sm">
                    {activeTx.amountIn} {activeTx.tokenInSymbol}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-emerald-700 block">
                    DITERIMA MERCHANT
                  </span>
                  <span className="font-mono font-extrabold text-emerald-700 text-sm">
                    {activeTx.amountOut} {activeTx.tokenOutSymbol}
                  </span>
                </div>
              </div>

              <div className="space-y-2 text-xs border-y border-slate-100 py-3">
                {activeTx.principalIn && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500 font-medium">Pokok Tagihan</span>
                    <span className="font-mono font-bold text-slate-800">
                      {activeTx.principalIn} {activeTx.tokenInSymbol}
                    </span>
                  </div>
                )}
                {activeTx.platformFeeFormatted && (
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500 font-medium">Biaya Platform (V3)</span>
                    <span className="font-mono font-bold text-slate-800">
                      {activeTx.platformFeeFormatted} {activeTx.tokenInSymbol}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 font-medium">Nomor Blok</span>
                  <span className="font-mono font-bold text-slate-800">
                    {activeTx.blockNumber ? activeTx.blockNumber.toLocaleString() : "-"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 font-medium">Pengirim</span>
                  <span className="font-mono text-slate-700">
                    {activeTx.sender
                      ? `${activeTx.sender.slice(0, 6)}...${activeTx.sender.slice(-4)}`
                      : "-"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 font-medium">Penerima</span>
                  <span className="font-mono text-slate-700">
                    {activeTx.receiver
                      ? `${activeTx.receiver.slice(0, 6)}...${activeTx.receiver.slice(-4)}`
                      : "-"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 font-medium">Waktu Konfirmasi</span>
                  <span className="text-slate-800 font-medium">{activeTx.time || "-"}</span>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={() => onOpenReceipt && onOpenReceipt(activeTx)}
                  className="btn-press w-full py-2.5 rounded-xl bg-[#1951FC] hover:bg-blue-600 text-white font-bold text-xs shadow-xs transition cursor-pointer"
                >
                  Lihat Struk Lengkap
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={`${SEPOLIA_EXPLORER_URL}/tx/${activeTx.txHash}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-press py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold text-center flex items-center justify-center gap-1 transition"
                  >
                    <span>Etherscan</span>
                    <IconExternalLink className="w-3 h-3 text-slate-500" />
                  </a>

                  <button
                    type="button"
                    onClick={() => copySummary(activeTx)}
                    className="btn-press py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold transition cursor-pointer"
                  >
                    Salin Ringkasan
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="py-16 text-center text-slate-500 text-xs">
              Pilih transaksi di daftar untuk meninjau rincian.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
