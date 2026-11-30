"use client";
import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import Link from "next/link";
import { TOKENS } from "../constants/contracts";
import {
  formatWeiAmount,
  formatScaledRate,
  SAME_TOKEN_FEE_USD_STR,
  CROSS_TOKEN_FEE_USD_STR,
} from "../lib/feePolicy";
import {
  TokenIcon,
  IconCopy,
  IconCheck,
  IconDownload,
  IconQrCode,
  IconShieldCheck,
} from "./Icons";
import { useToast } from "./ToastContext";

export default function CreateQrView({
  receiver,
  setReceiver,
  amount,
  setAmount,
  tokenOut,
  setTokenOut,
  memo,
  setMemo,
  expiryMinutes,
  setExpiryMinutes,
  merchantName,
  setMerchantName,
  onGenerate,
  walletAddress,
  isSepoliaNetwork,
  isV3Configured,
  isRegistering,
  registrationError,
  registrationGasEstimate,
  previewQuotes = [],
  issuedInvoice = null,
  timeRemaining,
  formatTimer,
  downloadQrCode,
  copyPaymentLink,
  copiedLink,
}) {
  const toast = useToast();
  const [showStatePreviews, setShowStatePreviews] = useState(false);

  const selectedFormToken =
    TOKENS.find((t) => t.address.toLowerCase() === tokenOut.toLowerCase()) || TOKENS[0];

  const issuedToken = issuedInvoice
    ? TOKENS.find((t) => t.address.toLowerCase() === issuedInvoice.tokenOut.toLowerCase()) ||
      TOKENS[0]
    : null;

  const isDraftDirty = Boolean(
    issuedInvoice &&
      (String(receiver || "").toLowerCase() !==
        String(issuedInvoice.receiver || "").toLowerCase() ||
        String(tokenOut || "").toLowerCase() !==
          String(issuedInvoice.tokenOut || "").toLowerCase() ||
        String(amount || "").trim() !== String(issuedInvoice.exactAmountOut || "").trim() ||
        String(memo || "").trim() !== String(issuedInvoice.memo || "").trim() ||
        String(merchantName || "").trim() !== String(issuedInvoice.merchantName || "").trim())
  );

  const receiverMismatchWithWallet = Boolean(
    walletAddress &&
      receiver &&
      /^0x[a-fA-F0-9]{40}$/.test(receiver.trim()) &&
      receiver.trim().toLowerCase() !== walletAddress.toLowerCase()
  );

  const useConnectedWallet = () => {
    if (walletAddress) {
      setReceiver(walletAddress);
      toast.info("Alamat Dimuat", walletAddress);
    } else {
      toast.error("Wallet Belum Terhubung", "Hubungkan MetaMask terlebih dahulu.");
    }
  };

  const issuedPaymentLink = issuedInvoice?.link || "";
  const isIssuedPaid = issuedInvoice?.status === "PAID";
  const isIssuedExpired = Boolean(issuedInvoice && !isIssuedPaid && timeRemaining <= 0);
  const totalSec = issuedInvoice
    ? Math.max(1, Number(issuedInvoice.deadline || 0) - Number(issuedInvoice.createdAt || 0))
    : Math.max(1, (Number(expiryMinutes) || 15) * 60);
  const progressRatio = isIssuedExpired
    ? 0
    : timeRemaining > 0
    ? Math.min(1, timeRemaining / totalSec)
    : 0;
  const ringCircumference = 37.7;

  return (
    <div className="space-y-6 text-[#0B192C]">
      {/* Header */}
      <div className="pt-1">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight drop-shadow-[0_2px_10px_rgba(3,30,60,0.22)]">
          Buat Invoice QR Terkunci
        </h1>
        <p className="text-xs sm:text-sm text-white/85 font-medium mt-0.5">
          Kunci nominal tagihan dan quote antar-token mock di Sepolia V3 dengan biaya platform tetap.
        </p>
      </div>

      {/* Main 2-Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
        {/* Left Column: Registration Form & Locked Quote Preview */}
        <div className="lg:col-span-7 min-w-0 p-4 sm:p-6 lg:p-7 rounded-3xl glass-create-form space-y-5">
          {!isV3Configured && (
            <div className="p-3.5 rounded-2xl bg-amber-50/90 border border-amber-300 text-xs text-amber-900 space-y-1">
              <p className="font-extrabold">Gateway CoinSwapPaymentV3 Belum Dikonfigurasi</p>
              <p className="leading-relaxed text-[11px] text-amber-800">
                Aplikasi ini tidak memakai kontrak V2 lama untuk penguncian quote. Jalankan skrip{" "}
                <code className="font-mono bg-amber-100 px-1 rounded">deployV3.js</code> di{" "}
                <code className="font-mono bg-amber-100 px-1 rounded">borderpay-contracts</code> dan isi{" "}
                <code className="font-mono bg-amber-100 px-1 rounded">
                  NEXT_PUBLIC_V3_CONTRACT_ADDRESS
                </code>{" "}
                untuk mengaktifkan registrasi on-chain di Sepolia.
              </p>
            </div>
          )}

          <form onSubmit={onGenerate} className="space-y-4">
            {/* Alamat Penerima */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="invoice-receiver" className="text-xs font-bold text-slate-800">
                  Alamat penerima (Merchant)
                </label>
                <button
                  type="button"
                  onClick={useConnectedWallet}
                  className="btn-press text-[11px] font-bold text-blue-700 hover:text-blue-800 hover:underline cursor-pointer"
                >
                  Gunakan wallet terhubung
                </button>
              </div>
              <input
                id="invoice-receiver"
                type="text"
                value={receiver}
                onChange={(e) => setReceiver(e.target.value)}
                placeholder="0x..."
                required
                className="w-full px-3.5 sm:px-4 py-2.5 rounded-2xl glass-sub-card text-xs font-mono text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/10 focus:outline-none transition"
              />
              {receiverMismatchWithWallet && (
                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 font-medium">
                  Penerima berbeda dengan wallet aktif ({walletAddress.slice(0, 6)}...
                  {walletAddress.slice(-4)}). Kontrak V3 mewajibkan pendaftar adalah pemilik wallet penerima atau registrar yang telah diberi izin.
                </p>
              )}
            </div>

            {/* Nama Merchant (Opsional) */}
            <div className="space-y-1.5">
              <label htmlFor="invoice-merchant" className="text-xs font-bold text-slate-800">
                Nama merchant (opsional)
              </label>
              <input
                id="invoice-merchant"
                type="text"
                value={merchantName}
                onChange={(e) => setMerchantName(e.target.value)}
                placeholder="Nama toko atau unit usaha"
                maxLength={36}
                className="w-full px-3.5 sm:px-4 py-2.5 rounded-2xl glass-sub-card text-xs text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/10 focus:outline-none transition"
              />
            </div>

            {/* Row: Jumlah & Token Selector */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
              <div className="sm:col-span-5 space-y-1.5">
                <label htmlFor="invoice-amount" className="text-xs font-bold text-slate-800">
                  Jumlah bersih diterima
                </label>
                <input
                  id="invoice-amount"
                  type="number"
                  step="any"
                  min="0.0001"
                  max="10000"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="250.00"
                  required
                  className="w-full px-3.5 sm:px-4 py-2.5 rounded-2xl glass-sub-card text-xs font-extrabold text-[#0B192C] placeholder:text-slate-400 focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/10 focus:outline-none transition"
                />
                <span className="text-[10px] text-slate-600 block font-medium">
                  Diterima utuh oleh merchant (mock maksimal 10,000)
                </span>
              </div>

              <div className="sm:col-span-7 space-y-1.5">
                <span className="text-xs font-bold text-slate-800 block">
                  Token settlement (Sepolia Mock ERC-20)
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {TOKENS.map((tok) => {
                    const isSel = tokenOut.toLowerCase() === tok.address.toLowerCase();
                    return (
                      <button
                        key={tok.symbol}
                        type="button"
                        onClick={() => setTokenOut(tok.address)}
                        className={`flex flex-col items-center justify-center gap-0.5 py-2 px-1.5 rounded-2xl border transition cursor-pointer ${
                          isSel
                            ? "border-blue-600 bg-blue-50/95 text-blue-800 shadow-2xs"
                            : "glass-sub-card hover:bg-white/85 text-slate-700"
                        }`}
                      >
                        <div className="flex items-center gap-1">
                          <TokenIcon symbol={tok.symbol} size="w-3.5 h-3.5" />
                          <span className="text-[11px] font-extrabold">{tok.symbol}</span>
                        </div>
                        <span className="text-[9px] font-semibold text-slate-500 truncate max-w-full">
                          {tok.displayAlias}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {selectedFormToken.isMockGasWarning && (
                  <p className="text-[10px] font-semibold text-slate-600">
                    Catatan: ETH Mock adalah token ERC-20 kontrak mEUR, bukan Sepolia ETH untuk gas.
                  </p>
                )}
              </div>
            </div>

            {/* Memo Invoice */}
            <div className="space-y-1.5">
              <label htmlFor="invoice-memo" className="text-xs font-bold text-slate-800">
                Memo invoice
              </label>
              <input
                id="invoice-memo"
                type="text"
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                placeholder="Contoh: Pembayaran pesanan #A-024"
                maxLength={64}
                className="w-full px-3.5 sm:px-4 py-2.5 rounded-2xl glass-sub-card text-xs text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/10 focus:outline-none transition"
              />
            </div>

            {/* Masa Berlaku (5 & 15 menit utama) */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <label className="text-xs font-bold text-slate-800">Masa berlaku kunci harga</label>
                <span className="text-[10px] text-slate-500 font-medium">
                  Default: 15 menit (rekomendasi POS: 5–15 menit)
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { val: "5", label: "5 menit" },
                  { val: "15", label: "15 menit" },
                  { val: "60", label: "1 jam" },
                  { val: "1440", label: "24 jam" },
                ].map((exp) => (
                  <button
                    key={exp.val}
                    type="button"
                    onClick={() => setExpiryMinutes(exp.val)}
                    className={`py-2.5 px-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                      expiryMinutes === exp.val
                        ? "bg-[#1951FC] text-white shadow-2xs"
                        : "glass-sub-card hover:bg-white/80 text-slate-700"
                    }`}
                  >
                    {exp.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Fixed Platform Fee Policy Summary + Quote Lock Table */}
            <div className="p-3.5 sm:p-4 rounded-2xl bg-white/80 border border-slate-200/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200/70">
                <div className="flex items-center gap-1.5">
                  <IconShieldCheck className="w-4 h-4 text-[#1951FC]" />
                  <span className="text-xs font-extrabold text-[#0B192C]">
                    Pratinjau Quote & Biaya Platform Tetap (Policy v1)
                  </span>
                </div>
                <span className="text-[10px] font-bold text-slate-500">
                  Transfer {SAME_TOKEN_FEE_USD_STR} / Swap {CROSS_TOKEN_FEE_USD_STR} mUSD-eq
                </span>
              </div>

              {previewQuotes.length > 0 ? (
                <div className="space-y-1.5">
                  {previewQuotes.map((q) => {
                    const tok =
                      TOKENS.find((t) => t.address.toLowerCase() === q.tokenInAddress.toLowerCase()) ||
                      TOKENS[0];
                    return (
                      <div
                        key={tok.address}
                        className="flex flex-wrap items-center justify-between gap-2 text-[11px] py-1.5 px-2.5 rounded-xl bg-slate-50/90 border border-slate-200/60"
                      >
                        <div className="flex items-center gap-1.5">
                          <TokenIcon symbol={tok.symbol} size="w-4 h-4" />
                          <span className="font-bold text-slate-800">{tok.displayName}</span>
                          <span className="text-[10px] text-slate-500">
                            ({q.isSameToken ? "Transfer" : `Swap @ ${formatScaledRate(q.lockedRate)}`})
                          </span>
                        </div>
                        <div className="font-mono text-right">
                          <span className="font-extrabold text-[#0B192C]">
                            {formatWeiAmount(q.totalDebitWei, { maxFractionDigits: 4 })} {tok.symbol}
                          </span>
                          <span className="text-[10px] text-slate-500 block">
                            Pokok {formatWeiAmount(q.principalInWei, { maxFractionDigits: 4 })} + Fee{" "}
                            {formatWeiAmount(q.platformFeeWei, { maxFractionDigits: 4 })}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">
                  Masukkan jumlah tagihan yang valid untuk melihat rincian quote yang akan dikunci per token.
                </p>
              )}

              {/* Registration Gas Notice (shown BEFORE signing) */}
              <div className="pt-2 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-600 font-semibold">
                  Estimasi Gas Registrasi (Sepolia ETH):
                </span>
                <span className="font-mono font-bold text-[#0B192C]">
                  {registrationGasEstimate?.status === "READY"
                    ? `~${registrationGasEstimate.gasCostEth} ETH (${registrationGasEstimate.gasUnits} gas)`
                    : registrationGasEstimate?.status === "ESTIMATING"
                    ? "Menghitung gas Sepolia..."
                    : registrationGasEstimate?.reason || "Tersedia setelah wallet Sepolia & kontrak V3 siap"}
                </span>
              </div>
            </div>

            {registrationError && (
              <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium">
                {registrationError}
              </div>
            )}

            {/* Submit Button */}
            <div className="pt-1">
              <button
                type="submit"
                disabled={isRegistering || !isV3Configured || !isSepoliaNetwork}
                className="btn-press w-full py-3 rounded-2xl bg-[#1951FC] hover:bg-blue-600 disabled:bg-slate-200 disabled:text-slate-500 text-white font-extrabold text-sm shadow-md shadow-blue-500/20 transition cursor-pointer"
              >
                {isRegistering
                  ? "Menandatangani & Mencatat di Sepolia..."
                  : !isV3Configured
                  ? "Gateway V3 Belum Dikonfigurasi"
                  : !walletAddress
                  ? "Hubungkan Wallet untuk Daftarkan Invoice"
                  : !isSepoliaNetwork
                  ? "Pindahkan Jaringan ke Sepolia Testnet"
                  : "Daftarkan & Kunci Invoice On-Chain"}
              </button>
              <p className="text-[11px] text-slate-600 text-center mt-2 font-medium">
                QR hanya diterbitkan setelah registrasi berhasil dikonfirmasi oleh blockchain Sepolia V3.
              </p>
            </div>
          </form>
        </div>

        {/* Right Column: Pre-Registration Empty State or Immutable Locked Snapshot Preview */}
        <div className="lg:col-span-5 min-w-0 rounded-3xl p-4 sm:p-6 lg:p-7 bg-gradient-to-b from-[#1951FC] via-[#1444E0] to-[#0B2CB1] text-white shadow-xl shadow-blue-900/20 space-y-5 relative overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-white/20 backdrop-blur-md flex items-center justify-center font-extrabold text-xs text-white">
                B
              </div>
              <span className="font-extrabold text-base tracking-tight text-white">BorderPay V3</span>
            </div>

            <span
              className={`px-2.5 py-0.5 rounded-full border text-[10px] font-extrabold shrink-0 ${
                !issuedInvoice
                  ? "bg-white/10 text-blue-100 border-white/25"
                  : isIssuedPaid
                  ? "bg-sky-400/25 text-sky-100 border-sky-300/40"
                  : isIssuedExpired
                  ? "bg-rose-400/25 text-rose-100 border-rose-300/40"
                  : "bg-emerald-400/25 text-emerald-100 border-emerald-300/40"
              }`}
            >
              {!issuedInvoice
                ? "BELUM TERDAFTAR"
                : isIssuedPaid
                ? "SUDAH TERBAYAR"
                : isIssuedExpired
                ? "KEDALUWARSA"
                : "TERKUNCI ON-CHAIN"}
            </span>
          </div>

          {!issuedInvoice ? (
            <div className="py-10 px-4 rounded-3xl bg-[#07265c]/45 border border-white/20 text-center space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center mx-auto text-white">
                <IconQrCode className="w-8 h-8" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-base font-extrabold text-white">Menunggu Registrasi Invoice</h2>
                <p className="text-xs text-blue-100/90 leading-relaxed max-w-xs mx-auto">
                  Isi formulir di sebelah lalu konfirmasi transaksi registrasi di MetaMask. Setelah tercatat di kontrak V3, QR yang tidak dapat diubah akan muncul di sini.
                </p>
              </div>
              <div className="pt-2 border-t border-white/15 text-[11px] font-mono text-blue-100">
                Draft input saat ini: {amount || "0"} {selectedFormToken.displayName}
              </div>
            </div>
          ) : (
            <>
              {isDraftDirty && (
                <div className="p-3 rounded-2xl bg-amber-400/20 border border-amber-300/50 text-[11px] text-amber-50 font-semibold leading-snug">
                  Formulir telah diubah, namun QR ini tetap mengunci snapshot invoice{" "}
                  <span className="font-mono underline">
                    {issuedInvoice.exactAmountOut} {issuedToken?.symbol}
                  </span>{" "}
                  yang sudah terdaftar. Daftarkan invoice baru jika ingin nominal lain.
                </div>
              )}

              {/* Locked QR Container */}
              <div className="flex flex-col items-center justify-center gap-2 py-1">
                <div
                  key={issuedInvoice.orderId}
                  className="p-2.5 sm:p-3 rounded-3xl bg-white shadow-lg shadow-black/15 flex items-center justify-center max-w-full"
                >
                  <QRCodeSVG
                    id="borderpay-qr-code"
                    value={issuedPaymentLink}
                    size={204}
                    level="M"
                    includeMargin={true}
                  />
                </div>
              </div>

              {/* Immutable Invoice Amount */}
              <div className="text-center space-y-0.5">
                <div className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white break-words">
                  {issuedInvoice.exactAmountOut} {issuedToken?.symbol}
                </div>
                <div className="text-[11px] font-bold text-blue-100">
                  {issuedToken?.displayAlias} · Fixed Fee Policy {issuedInvoice.feePolicyVersion}
                </div>
              </div>

              {/* Immutable Metadata Snapshot Rows */}
              <div className="p-3.5 rounded-2xl bg-white/10 backdrop-blur-md border border-white/15 space-y-2 text-xs text-blue-100">
                <div className="flex justify-between gap-2">
                  <span className="text-blue-200/80 shrink-0">Penerima</span>
                  <span className="font-mono font-bold text-white truncate max-w-[170px]">
                    {issuedInvoice.receiver.slice(0, 6)}...{issuedInvoice.receiver.slice(-4)}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-blue-200/80 shrink-0">Order ID</span>
                  <span className="font-mono text-white truncate max-w-[170px]">
                    {issuedInvoice.orderId.slice(0, 12)}...
                  </span>
                </div>
                {issuedInvoice.merchantName && (
                  <div className="flex justify-between gap-2">
                    <span className="text-blue-200/80 shrink-0">Merchant</span>
                    <span className="text-white font-semibold truncate max-w-[170px]">
                      {issuedInvoice.merchantName}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span className="text-blue-200/80 shrink-0">Memo</span>
                  <span className="text-white font-medium truncate max-w-[170px]">
                    {issuedInvoice.memo || "Invoice BorderPay"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-blue-200/80 shrink-0">Tx Registrasi</span>
                  <span className="font-mono text-white truncate max-w-[170px]">
                    {issuedInvoice.registrationTxHash
                      ? `${issuedInvoice.registrationTxHash.slice(0, 8)}...`
                      : "Confirmed"}
                  </span>
                </div>
              </div>

              {/* Countdown */}
              <div className="flex items-center justify-center gap-2 py-1">
                <div className="flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/10 border border-white/15 text-xs text-white">
                  <svg className="w-4 h-4 -rotate-90 shrink-0" viewBox="0 0 16 16" aria-hidden="true">
                    <circle
                      cx="8"
                      cy="8"
                      r="6"
                      fill="none"
                      stroke="rgba(191, 219, 254, 0.25)"
                      strokeWidth="2"
                    />
                    <circle
                      cx="8"
                      cy="8"
                      r="6"
                      fill="none"
                      stroke="#93c5fd"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringCircumference * (1 - progressRatio)}
                    />
                  </svg>
                  <span className="text-[10px] uppercase font-bold text-blue-100 tracking-wider">
                    BERLAKU
                  </span>
                  <span className="font-mono font-extrabold text-white text-sm">
                    {timeRemaining > 0 ? formatTimer(timeRemaining) : "00:00"}
                  </span>
                </div>
              </div>

              {/* Actions bound strictly to issuedInvoice */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={copyPaymentLink}
                  className="btn-press py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  {copiedLink ? <IconCheck className="w-3.5 h-3.5" /> : <IconCopy className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? "Tersalin" : "Salin link"}</span>
                </button>

                <button
                  type="button"
                  onClick={downloadQrCode}
                  className="btn-press py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <IconDownload className="w-3.5 h-3.5" />
                  <span>Unduh PNG</span>
                </button>
              </div>

              <Link
                href={issuedPaymentLink}
                target="_blank"
                className="btn-press block w-full py-3 rounded-2xl bg-white hover:bg-slate-100 text-[#1951FC] font-extrabold text-xs text-center shadow-md transition"
              >
                Buka Halaman Checkout V3
              </Link>
            </>
          )}
        </div>
      </div>

      {/* Status Reference Bar */}
      <div className="pt-4 border-t border-slate-200 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs font-bold text-slate-600">
            <span>Status Invoice:</span>
            <span className="text-slate-500">BELUM TERDAFTAR</span>
            <span className="text-emerald-700">TERKUNCI ON-CHAIN</span>
            <span className="text-amber-700">KEDALUWARSA</span>
            <span className="text-blue-700">SUDAH TERBAYAR</span>
          </div>

          <button
            type="button"
            onClick={() => setShowStatePreviews(!showStatePreviews)}
            className="text-xs font-bold text-slate-600 hover:text-blue-600 transition cursor-pointer"
          >
            {showStatePreviews ? "Tutup panduan status" : "Lihat arti status invoice"}
          </button>
        </div>

        {showStatePreviews && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
              <p className="font-bold text-slate-800">Terkunci On-Chain (V3)</p>
              <p className="text-slate-600 mt-0.5">
                Quote pembayaran semua token telah disimpan permanen di kontrak V3 hingga batas waktu berakhir, bebas perubahan form atau harga pasar CoinGecko.
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200">
              <p className="font-bold text-amber-900">Kedaluwarsa / Dibatalkan</p>
              <p className="text-amber-800 mt-0.5">
                Kontrak V3 otomatis menolak pembayaran setelah melewati deadline atau dibatalkan merchant. Buat registrasi baru untuk melanjutkan.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
