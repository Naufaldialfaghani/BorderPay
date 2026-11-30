"use client";
import { useState } from "react";
import { SEPOLIA_EXPLORER_URL } from "../constants/contracts";
import { IconCheck, IconCopy, IconExternalLink, IconDownload } from "./Icons";

export default function TransactionReceiptModal({ isOpen, onClose, tx }) {
  const [copied, setCopied] = useState(false);
  const [copiedField, setCopiedField] = useState("");
  const [isExporting, setIsExporting] = useState(false);

  if (!isOpen || !tx) return null;

  const isV3 = tx.protocolVersion === "V3" || tx.version === 3;
  const explorerBase = `${SEPOLIA_EXPLORER_URL}/tx/${tx.txHash}`;

  const copyField = (val, id) => {
    if (!val) return;
    navigator.clipboard.writeText(val);
    setCopiedField(id);
    setTimeout(() => setCopiedField(""), 1800);
  };

  const copySummary = () => {
    const lines = [
      "BorderPay Settlement Receipt (Sepolia Testnet)",
      `Protocol: ${isV3 ? "CoinSwapPaymentV3 (Locked Quote)" : "CoinSwapPayment V2 (Legacy)"}`,
      `Tx Hash: ${tx.txHash || "-"}`,
      `Order ID: ${tx.orderId || "-"}`,
      `Pair: ${tx.pair || "-"}`,
      tx.principalIn
        ? `Pokok Tagihan: ${tx.principalIn} ${tx.tokenInSymbol}`
        : null,
      tx.platformFee
        ? `Biaya Platform Tetap: ${tx.platformFee} ${tx.tokenInSymbol} (${tx.feePolicyVersion || "v1"})`
        : null,
      `Total Dibayar: ${tx.amountIn} ${tx.tokenInSymbol}`,
      `Diterima Merchant: ${tx.amountOut} ${tx.tokenOutSymbol}`,
      tx.gasCostEth ? `Gas Sepolia Aktual: ${tx.gasCostEth} ETH (${tx.gasUsed || "-"} gas)` : null,
      `Sender: ${tx.sender || "-"}`,
      `Receiver: ${tx.receiver || "-"}`,
      tx.treasury ? `Demo Treasury: ${tx.treasury}` : null,
      tx.contractAddress ? `Gateway Contract: ${tx.contractAddress}` : null,
      `Block: ${tx.blockNumber || "-"}`,
    ]
      .filter(Boolean)
      .join("\n");

    navigator.clipboard.writeText(lines);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const exportReceiptPng = () => {
    setIsExporting(true);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 860;
      const ctx = canvas.getContext("2d");

      ctx.fillStyle = "#F3F7FC";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = "#FFFFFF";
      ctx.strokeStyle = "#CBD5E1";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(28, 28, canvas.width - 56, canvas.height - 56, 24);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#0B192C";
      ctx.font = "bold 22px sans-serif";
      ctx.fillText("BorderPay Settlement Receipt", 56, 76);

      ctx.fillStyle = "#1951FC";
      ctx.font = "bold 12px sans-serif";
      ctx.fillText(
        isV3
          ? "SEPOLIA V3 LOCKED QUOTE & FIXED FEE RECEIPT"
          : "SEPOLIA V2 LEGACY SETTLEMENT RECEIPT",
        56,
        100
      );

      ctx.fillStyle = "#ECFDF5";
      ctx.strokeStyle = "#A7F3D0";
      ctx.fillRect(56, 122, canvas.width - 112, 58);
      ctx.strokeRect(56, 122, canvas.width - 112, 58);

      ctx.fillStyle = "#047857";
      ctx.font = "bold 14px sans-serif";
      ctx.fillText("PAYMENT CONFIRMED ON SEPOLIA TESTNET", 74, 148);

      ctx.fillStyle = "#475569";
      ctx.font = "12px sans-serif";
      ctx.fillText(`Block #${tx.blockNumber || "Finalized"} • Mock ERC-20 Academic Testnet`, 74, 168);

      const fields = [
        ["Pasangan Token", tx.pair || "-"],
        ["Total Debit Pembayar", `${tx.amountIn || "-"} ${tx.tokenInSymbol || ""}`],
        ...(tx.principalIn
          ? [["Pokok Tagihan", `${tx.principalIn} ${tx.tokenInSymbol || ""}`]]
          : []),
        ...(tx.platformFee
          ? [[`Biaya Platform (${tx.feePolicyVersion || "v1"})`, `${tx.platformFee} ${tx.tokenInSymbol || ""}`]]
          : []),
        ["Diterima Merchant (Net)", `${tx.amountOut || "-"} ${tx.tokenOutSymbol || ""}`],
        [
          "Gas Jaringan Sepolia",
          tx.gasCostEth ? `${tx.gasCostEth} ETH (${tx.gasUsed || "-"} gas)` : "Tercatat di Etherscan",
        ],
        ["Pengirim (Payer)", tx.sender || "-"],
        ["Penerima (Merchant)", tx.receiver || "-"],
        ["Order ID", tx.orderId ? `${tx.orderId.slice(0, 24)}...` : "-"],
        ["Hash Transaksi", tx.txHash ? `${tx.txHash.slice(0, 24)}...` : "-"],
        ["Gateway Contract", tx.contractAddress ? `${tx.contractAddress.slice(0, 24)}...` : "-"],
      ];

      let yPos = 220;
      fields.forEach(([label, value]) => {
        ctx.fillStyle = "#64748B";
        ctx.font = "12px sans-serif";
        ctx.fillText(label, 56, yPos);

        ctx.fillStyle = "#0B192C";
        ctx.font = "bold 12px monospace";
        ctx.fillText(String(value).slice(0, 34), 250, yPos);

        ctx.strokeStyle = "#E2E8F0";
        ctx.beginPath();
        ctx.moveTo(56, yPos + 12);
        ctx.lineTo(canvas.width - 56, yPos + 12);
        ctx.stroke();

        yPos += 44;
      });

      const dataUrl = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.download = `BorderPay-Receipt-${(tx.txHash || "tx").slice(0, 10)}.png`;
      a.href = dataUrl;
      a.click();
    } catch (err) {
      console.error("Receipt export error:", err);
    } finally {
      setIsExporting(false);
    }
  };

  const shortAddr = (addr) => (addr ? `${addr.slice(0, 6)}..${addr.slice(-4)}` : "-");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#072a3a]/60 backdrop-blur-md">
      <div className="relative w-full max-w-md bg-white rounded-3xl p-4 sm:p-6 shadow-2xl space-y-4 text-slate-800 border border-white max-h-[90dvh] overflow-y-auto overflow-x-hidden">
        {/* Top Confirmation Header */}
        <div className="text-center space-y-2 pt-1">
          <div className="w-11 h-11 rounded-full bg-emerald-50 border-4 border-emerald-100/70 text-emerald-700 flex items-center justify-center mx-auto">
            <IconCheck className="w-5 h-5" />
          </div>
          <div className="flex items-center justify-center gap-1.5 flex-wrap">
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold uppercase">
              DIKONFIRMASI
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-800 border border-blue-200 text-[10px] font-extrabold uppercase">
              {isV3 ? "V3 LOCKED QUOTE" : "LEGACY V2"}
            </span>
          </div>
          <h3 className="text-lg font-extrabold text-[#0B192C] tracking-tight">
            Struk Settlement Sepolia
          </h3>
          <p className="text-xs text-slate-500">Bukti penyelesaian transaksi di Ethereum Sepolia Testnet</p>
        </div>

        {/* Comparison Box */}
        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-left min-w-0">
              <span className="text-[9px] font-extrabold uppercase text-slate-500 block">
                TOTAL DEBIT PEMBAYAR
              </span>
              <span className="text-base font-extrabold text-[#0B192C] font-mono break-all">
                {tx.amountIn || "-"}{" "}
                <span className="text-xs text-slate-600">{tx.tokenInSymbol || "-"}</span>
              </span>
            </div>

            <span className="text-slate-400 font-bold shrink-0">→</span>

            <div className="text-right min-w-0">
              <span className="text-[9px] font-extrabold uppercase text-slate-500 block">
                DITERIMA MERCHANT
              </span>
              <span className="text-base font-extrabold text-[#1951FC] font-mono break-all">
                {tx.amountOut || "-"}{" "}
                <span className="text-xs text-blue-600">{tx.tokenOutSymbol || "-"}</span>
              </span>
            </div>
          </div>

          {(tx.principalIn || tx.platformFee) && (
            <div className="pt-2 border-t border-slate-200/80 space-y-1 text-[11px] font-mono">
              {tx.principalIn && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 font-sans">Pokok Tagihan</span>
                  <span className="font-bold text-slate-800">
                    {tx.principalIn} {tx.tokenInSymbol}
                  </span>
                </div>
              )}
              {tx.platformFee && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 font-sans">
                    Biaya Platform ({tx.feePolicyVersion || "v1"})
                  </span>
                  <span className="font-bold text-slate-800">
                    {tx.platformFee} {tx.tokenInSymbol}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Key-Value Blockchain Evidence Rows */}
        <div className="space-y-2 text-xs">
          <div className="flex justify-between items-center gap-2">
            <span className="text-slate-500 font-medium">Pengirim</span>
            <button
              type="button"
              onClick={() => copyField(tx.sender, "sender")}
              className="font-mono font-bold text-slate-800 hover:text-blue-600 flex items-center gap-1 cursor-pointer"
            >
              <span>{shortAddr(tx.sender)}</span>
              {copiedField === "sender" ? (
                <IconCheck className="w-3 h-3 text-emerald-600" />
              ) : (
                <IconCopy className="w-3 h-3 text-slate-400" />
              )}
            </button>
          </div>

          <div className="flex justify-between items-center gap-2">
            <span className="text-slate-500 font-medium">Penerima</span>
            <button
              type="button"
              onClick={() => copyField(tx.receiver, "receiver")}
              className="font-mono font-bold text-slate-800 hover:text-blue-600 flex items-center gap-1 cursor-pointer"
            >
              <span>{shortAddr(tx.receiver)}</span>
              {copiedField === "receiver" ? (
                <IconCheck className="w-3 h-3 text-emerald-600" />
              ) : (
                <IconCopy className="w-3 h-3 text-slate-400" />
              )}
            </button>
          </div>

          {tx.treasury && (
            <div className="flex justify-between items-center gap-2">
              <span className="text-slate-500 font-medium">Demo Treasury</span>
              <span className="font-mono font-bold text-slate-800">{shortAddr(tx.treasury)}</span>
            </div>
          )}

          <div className="flex justify-between items-center gap-2">
            <span className="text-slate-500 font-medium">Gas Aktual Sepolia</span>
            <span className="font-mono font-bold text-slate-800">
              {tx.gasCostEth ? `${tx.gasCostEth} ETH` : "Lihat di Etherscan"}
            </span>
          </div>

          <div className="flex justify-between items-center gap-2">
            <span className="text-slate-500 font-medium">Order ID</span>
            <span className="font-mono font-bold text-slate-800">
              {tx.orderId ? `${tx.orderId.slice(0, 14)}...` : "-"}
            </span>
          </div>

          <div className="flex justify-between items-center gap-2">
            <span className="text-slate-500 font-medium">Hash transaksi</span>
            <button
              type="button"
              onClick={() => copyField(tx.txHash, "hash")}
              className="font-mono font-bold text-blue-700 hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>{shortAddr(tx.txHash)}</span>
              {copiedField === "hash" ? (
                <IconCheck className="w-3 h-3 text-emerald-600" />
              ) : (
                <IconCopy className="w-3 h-3 text-slate-400" />
              )}
            </button>
          </div>

          {tx.contractAddress && (
            <div className="flex justify-between items-center gap-2">
              <span className="text-slate-500 font-medium">Kontrak Gateway</span>
              <span className="font-mono font-bold text-slate-800">
                {shortAddr(tx.contractAddress)}
              </span>
            </div>
          )}

          <div className="flex justify-between items-center gap-2">
            <span className="text-slate-500 font-medium">Nomor blok</span>
            <span className="font-mono font-bold text-slate-800">
              {tx.blockNumber ? tx.blockNumber.toLocaleString() : "-"}
            </span>
          </div>

          <div className="flex justify-between items-center gap-2">
            <span className="text-slate-500 font-medium">Jaringan</span>
            <span className="font-bold text-slate-800">Sepolia (11155111)</span>
          </div>

          <div className="flex justify-between items-center gap-2">
            <span className="text-slate-500 font-medium">Waktu</span>
            <span className="font-semibold text-slate-800">{tx.time || "Baru saja"}</span>
          </div>
        </div>

        {/* Actions */}
        <div className="space-y-2 pt-2 border-t border-slate-100">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={copySummary}
              className="btn-press py-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              {copied ? (
                <IconCheck className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <IconCopy className="w-3.5 h-3.5" />
              )}
              <span>{copied ? "Tersalin" : "Salin Ringkasan"}</span>
            </button>

            <a
              href={explorerBase}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-press py-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 transition"
            >
              <span>Etherscan</span>
              <IconExternalLink className="w-3 h-3 text-slate-500" />
            </a>
          </div>

          <button
            type="button"
            onClick={exportReceiptPng}
            disabled={isExporting}
            className="btn-press w-full py-3 rounded-xl bg-[#1951FC] hover:bg-blue-600 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 transition shadow-md shadow-blue-500/20 cursor-pointer"
          >
            <IconDownload className="w-3.5 h-3.5" />
            <span>{isExporting ? "Membuat PNG..." : "Unduh Struk PNG"}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="w-full py-1.5 text-xs font-bold text-slate-500 hover:text-slate-800 transition cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
