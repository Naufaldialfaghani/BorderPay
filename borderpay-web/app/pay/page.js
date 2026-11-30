"use client";
import { useState, useEffect, useCallback, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ethers } from "ethers";
import {
  TOKENS,
  CONTRACT_ADDRESSES,
  ERC20_ABI,
  SWAP_ABI,
  V3_GATEWAY_ABI,
  SEPOLIA_CHAIN_ID,
  SEPOLIA_CHAIN_ID_DECIMAL,
  SEPOLIA_RPC_URL,
  SEPOLIA_EXPLORER_URL,
  findTokenByAddress,
} from "../../constants/contracts";
import {
  FEE_POLICY_VERSION,
  formatWeiAmount,
  formatScaledRate,
  computeGasCostWei,
  formatEthGasWei,
} from "../../lib/feePolicy";
import {
  verifyInvoiceIntegrity,
  decodeV3OnChainMetadataRef,
} from "../../lib/invoiceIntegrity";
import {
  updateInvoiceStatus,
  getCachedCheckoutInvoiceSnapshot,
  cacheCheckoutInvoiceSnapshot,
} from "../../lib/invoiceStore";
import { triggerConfetti } from "../../components/Confetti";
import TokenBalancesModal from "../../components/TokenBalancesModal";
import PaymentTimeline from "../../components/PaymentTimeline";
import TransactionReceiptModal from "../../components/TransactionReceiptModal";
import OceanBackdrop from "../../components/OceanBackdrop";
import { useToast } from "../../components/ToastContext";
import {
  IconBorderPayMark,
  TokenIcon,
  IconCheck,
  IconCopy,
  IconExternalLink,
  IconShieldCheck,
  IconSwap,
  IconWallet,
  IconRefresh,
} from "../../components/Icons";

function playPaymentSuccessChime() {
  if (typeof window === "undefined") return;
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    osc1.type = "sine";
    osc2.type = "triangle";
    osc1.frequency.setValueAtTime(587.33, ctx.currentTime);
    osc1.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
    osc2.frequency.setValueAtTime(880, ctx.currentTime);
    osc2.frequency.exponentialRampToValueAtTime(1174.66, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.14, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);
    osc1.start();
    osc2.start();
    osc1.stop(ctx.currentTime + 0.6);
    osc2.stop(ctx.currentTime + 0.6);
  } catch {
    // Ignore audio context autoplay restrictions
  }
}

function PaymentContent() {
  const searchParams = useSearchParams();
  const toast = useToast();

  // Routing / Invoice query parameters (treated strictly as untrusted until verified on-chain)
  const versionParam = searchParams.get("v") || "";
  const isV3Link = versionParam === "3";
  const orderId = searchParams.get("orderId") || "";
  const paramChainId = Number(searchParams.get("chainId") || SEPOLIA_CHAIN_ID_DECIMAL);
  const paramContractAddr =
    searchParams.get("contract") ||
    (isV3Link ? CONTRACT_ADDRESSES.CoinSwapPaymentV3 : CONTRACT_ADDRESSES.CoinSwapPayment);
  const legacyReceiver = searchParams.get("receiver") || "";
  const legacyTokenOutAddr = searchParams.get("tokenOut") || TOKENS[0].address;
  const legacyAmountOut = searchParams.get("amount") || "0";
  const legacyDeadline = parseInt(searchParams.get("deadline") || "0", 10);
  const paramMemo = searchParams.get("memo") || "";
  const paramMerchant = searchParams.get("merchant") || "";
  const legacyChecksum = searchParams.get("checksum") || "";

  // Authoritative Invoice & Quote State
  const [invoiceLoadState, setInvoiceLoadState] = useState(
    isV3Link ? "LOADING" : "LEGACY_READY"
  );
  const [invoiceLoadError, setInvoiceLoadError] = useState("");
  const [authoritativeInvoice, setAuthoritativeInvoice] = useState(null);
  const [lockedQuotesMap, setLockedQuotesMap] = useState({});
  const [treasuryAddress, setTreasuryAddress] = useState("");
  const [legacyIntegrity, setLegacyIntegrity] = useState({
    status: "CHECKING",
    isValid: false,
    isTampered: false,
    message: "",
  });

  // Wallet & Selection State
  const [walletAddress, setWalletAddress] = useState("");
  const [chainId, setChainId] = useState("");
  const [tokenInAddr, setTokenInAddr] = useState(TOKENS[0].address);
  const [balancesWei, setBalancesWei] = useState({});
  const [ethBalanceWei, setEthBalanceWei] = useState(0n);

  // Legacy V2 Un-locked Quote State (used only when opening a V2 link)
  const [legacyQuoteWei, setLegacyQuoteWei] = useState({
    principalInWei: 0n,
    lockedRate: "10000",
    error: "",
  });

  // Gas Estimation (only RPC-estimated, never fabricated)
  const [gasEstimateState, setGasEstimateState] = useState({
    status: "IDLE", // IDLE | ESTIMATING | READY | NEEDS_APPROVAL | UNAVAILABLE
    gasCostWei: 0n,
    gasUnits: "",
    note: "",
  });

  // Execution & Receipt State
  const [status, setStatus] = useState("IDLE"); // IDLE | APPROVING | SWAPPING | SUCCESS | ERROR
  const [txHash, setTxHash] = useState("");
  const [approvalTxHash, setApprovalTxHash] = useState("");
  const [confirmedReceipt, setConfirmedReceipt] = useState(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [isApprovalRequired, setIsApprovalRequired] = useState(false);
  const [isApproved, setIsApproved] = useState(false);
  const [isAlreadySettledOnChain, setIsAlreadySettledOnChain] = useState(false);

  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [copiedOrder, setCopiedOrder] = useState(false);
  const [isAssetModalOpen, setIsAssetModalOpen] = useState(false);
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);

  // Resolved invoice properties (authoritative V3 overrides untrusted URL hints)
  const effectiveReceiver = isV3Link
    ? authoritativeInvoice?.receiver || ""
    : legacyReceiver;
  const effectiveTokenOutAddr = isV3Link
    ? authoritativeInvoice?.tokenOut || TOKENS[0].address
    : legacyTokenOutAddr;
  const effectiveAmountOut = isV3Link
    ? authoritativeInvoice?.exactAmountOut || "0"
    : legacyAmountOut;
  const effectiveAmountOutWei = isV3Link
    ? BigInt(authoritativeInvoice?.exactAmountOutWei || "0")
    : (() => {
        try {
          return ethers.parseUnits(legacyAmountOut || "0", 18);
        } catch {
          return 0n;
        }
      })();
  const effectiveDeadline = isV3Link
    ? Number(authoritativeInvoice?.deadline || 0)
    : legacyDeadline;
  const effectiveMemo = isV3Link
    ? authoritativeInvoice?.memo || "Pembayaran Invoice BorderPay V3"
    : paramMemo || "Pembayaran Tagihan BorderPay";
  const effectiveMerchantName = isV3Link
    ? authoritativeInvoice?.merchantName || paramMerchant
    : paramMerchant;

  const tokenOutInfo = findTokenByAddress(effectiveTokenOutAddr);
  const tokenInInfo = findTokenByAddress(tokenInAddr);

  const isExpired = Boolean(effectiveDeadline > 0 && nowSec > effectiveDeadline);
  const timeRemaining =
    effectiveDeadline > 0 ? Math.max(0, effectiveDeadline - nowSec) : 0;
  const isCancelled = Boolean(authoritativeInvoice?.cancelled);
  const isWrongNetwork = Boolean(
    walletAddress && chainId && chainId.toLowerCase() !== SEPOLIA_CHAIN_ID.toLowerCase()
  );

  // Active Locked Quote (for V3) or Un-locked Estimate (for Legacy V2)
  const activeV3Quote = isV3Link ? lockedQuotesMap[tokenInAddr.toLowerCase()] || null : null;

  const activePrincipalInWei = isV3Link
    ? BigInt(activeV3Quote?.principalInWei || "0")
    : legacyQuoteWei.principalInWei;
  const activePlatformFeeWei = isV3Link
    ? BigInt(activeV3Quote?.platformFeeWei || "0")
    : 0n;
  const activeTotalDebitWei = isV3Link
    ? BigInt(activeV3Quote?.totalDebitWei || "0")
    : legacyQuoteWei.principalInWei;
  const activeRateScaled = isV3Link
    ? activeV3Quote?.lockedRate || "10000"
    : legacyQuoteWei.lockedRate;

  const isSameToken =
    tokenInAddr.toLowerCase() === effectiveTokenOutAddr.toLowerCase();

  // Countdown tick
  useEffect(() => {
    const timer = setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // 1. Load Authoritative Invoice Data from Sepolia V3 Contract (or Legacy V2 Integrity)
  const loadAuthoritativeInvoice = useCallback(async () => {
    if (!isV3Link) {
      const check = verifyInvoiceIntegrity({
        orderId,
        receiver: legacyReceiver,
        tokenOut: legacyTokenOutAddr,
        amount: legacyAmountOut,
        deadline: legacyDeadline,
        checksum: legacyChecksum,
      });
      setLegacyIntegrity(check);
      setInvoiceLoadState("LEGACY_READY");

      if (orderId && ethers.isHexString(orderId, 32)) {
        try {
          const rpcProvider = new ethers.JsonRpcProvider(SEPOLIA_RPC_URL);
          const v2 = new ethers.Contract(
            CONTRACT_ADDRESSES.CoinSwapPayment,
            SWAP_ABI,
            rpcProvider
          );
          const settled = await v2.isOrderProcessed(orderId);
          setIsAlreadySettledOnChain(Boolean(settled));
        } catch {
          // Non-fatal check
        }
      }
      return;
    }

    if (paramChainId !== SEPOLIA_CHAIN_ID_DECIMAL) {
      setInvoiceLoadState("WRONG_CHAIN");
      setInvoiceLoadError(
        `Invoice ditujukan untuk chain ID ${paramChainId}, sedangkan prototype ini berjalan di Sepolia (${SEPOLIA_CHAIN_ID_DECIMAL}).`
      );
      return;
    }

    if (!ethers.isHexString(orderId, 32) || !ethers.isAddress(paramContractAddr)) {
      setInvoiceLoadState("INVALID");
      setInvoiceLoadError("Parameter Order ID atau alamat kontrak V3 pada QR tidak valid.");
      return;
    }

    setInvoiceLoadState("LOADING");
    setInvoiceLoadError("");

    // Ephemeral session cache solely to speed initial metadata while RPC validates contract storage
    const cached = getCachedCheckoutInvoiceSnapshot(
      paramChainId,
      paramContractAddr,
      orderId
    );
    if (cached) {
      setAuthoritativeInvoice(cached);
    }

    try {
      const rpcProvider = new ethers.JsonRpcProvider(SEPOLIA_RPC_URL);
      const v3 = new ethers.Contract(paramContractAddr, V3_GATEWAY_ABI, rpcProvider);

      const [inv, quotesTuple, treasAddr] = await Promise.all([
        v3.getInvoice(orderId),
        v3.getLockedQuotesForInvoice(orderId),
        v3.treasury().catch(() => ""),
      ]);

      if (!inv || !inv.exists) {
        setAuthoritativeInvoice(null);
        setLockedQuotesMap({});
        setInvoiceLoadState("NOT_FOUND");
        setInvoiceLoadError(
          "Invoice ini tidak terdaftar di kontrak CoinSwapPaymentV3 Sepolia. Transaksi diblokir demi keamanan."
        );
        return;
      }

      const [tokenAddrs, quotesStructs] = quotesTuple;
      const mappedQuotes = {};
      const supportedTokens = [];
      for (let i = 0; i < tokenAddrs.length; i++) {
        const addrLower = String(tokenAddrs[i]).toLowerCase();
        const q = quotesStructs[i];
        mappedQuotes[addrLower] = {
          tokenInAddress: tokenAddrs[i],
          isSameToken: addrLower === String(inv.tokenOut).toLowerCase(),
          principalInWei: q.principalIn.toString(),
          platformFeeWei: q.platformFee.toString(),
          totalDebitWei: q.totalDebit.toString(),
          lockedRate: q.lockedRate.toString(),
          feeRateToUsd: q.feeRateToUsd.toString(),
          available: Boolean(q.available),
        };
        if (q.available) supportedTokens.push(tokenAddrs[i]);
      }

      const decodedMeta = decodeV3OnChainMetadataRef(inv.metadataRef);
      const exactAmountStr = ethers.formatUnits(inv.exactAmountOut, 18);
      const cleanDisplayAmount = formatWeiAmount(inv.exactAmountOut, {
        maxFractionDigits: 6,
        minFractionDigits: 2,
        groupThousands: false,
      });

      const snapshot = {
        version: 3,
        orderId: inv.orderId,
        chainId: SEPOLIA_CHAIN_ID_DECIMAL,
        contractAddress: paramContractAddr,
        receiver: inv.receiver,
        tokenOut: inv.tokenOut,
        tokenOutSymbol: findTokenByAddress(inv.tokenOut).symbol,
        exactAmountOut: cleanDisplayAmount,
        exactAmountOutWei: inv.exactAmountOut.toString(),
        rawExactAmountStr: exactAmountStr,
        createdAt: Number(inv.createdAt),
        deadline: Number(inv.deadline),
        feePolicyVersion: `v${Number(inv.feePolicyVersion || 1)}`,
        memo: decodedMeta.memo || cached?.memo || paramMemo || "Pembayaran Invoice V3",
        merchantName: decodedMeta.merchantName || cached?.merchantName || paramMerchant || "",
        supportedInputTokens: supportedTokens,
        lockedQuotes: mappedQuotes,
        settled: Boolean(inv.settled),
        cancelled: Boolean(inv.cancelled),
        settledTokenIn: inv.settledTokenIn,
        settledPrincipalIn: inv.settledPrincipalIn?.toString() || "0",
        settledFeeIn: inv.settledFeeIn?.toString() || "0",
        settledAt: Number(inv.settledAt || 0),
        status: inv.settled ? "PAID" : inv.cancelled ? "CANCELLED" : "ACTIVE",
      };

      setAuthoritativeInvoice(snapshot);
      setLockedQuotesMap(mappedQuotes);
      setTreasuryAddress(treasAddr || "");
      setIsAlreadySettledOnChain(Boolean(inv.settled));
      setTokenInAddr(inv.tokenOut);
      cacheCheckoutInvoiceSnapshot(snapshot);
      setInvoiceLoadState("LOCKED");
    } catch (err) {
      console.error("V3 invoice verification failed:", err);
      setInvoiceLoadState("ERROR");
      setInvoiceLoadError(
        "Gagal memverifikasi invoice dari jaringan Ethereum Sepolia. Coba muat ulang halaman."
      );
    }
  }, [
    isV3Link,
    orderId,
    paramChainId,
    paramContractAddr,
    legacyReceiver,
    legacyTokenOutAddr,
    legacyAmountOut,
    legacyDeadline,
    legacyChecksum,
    paramMemo,
    paramMerchant,
  ]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) loadAuthoritativeInvoice();
    });
    return () => {
      cancelled = true;
    };
  }, [loadAuthoritativeInvoice]);

  // 2. For Legacy V2 Links ONLY: fetch dynamic V2 contract quote (never used for V3 locked invoices)
  useEffect(() => {
    if (isV3Link) return;
    let active = true;
    const fetchLegacyQuote = async () => {
      try {
        const outWei = ethers.parseUnits(legacyAmountOut || "0", 18);
        if (outWei <= 0n) return;
        if (tokenInAddr.toLowerCase() === legacyTokenOutAddr.toLowerCase()) {
          if (active) setLegacyQuoteWei({ principalInWei: outWei, lockedRate: "10000", error: "" });
          return;
        }
        const provider = new ethers.JsonRpcProvider(SEPOLIA_RPC_URL);
        const v2 = new ethers.Contract(CONTRACT_ADDRESSES.CoinSwapPayment, SWAP_ABI, provider);
        const [reqInWei, rate] = await Promise.all([
          v2.quoteRequiredIn(tokenInAddr, legacyTokenOutAddr, outWei),
          v2.mockRates(tokenInAddr, legacyTokenOutAddr),
        ]);
        if (active) {
          setLegacyQuoteWei({
            principalInWei: BigInt(reqInWei),
            lockedRate: rate.toString(),
            error: "",
          });
        }
      } catch {
        if (active) {
          setLegacyQuoteWei((prev) => ({
            ...prev,
            error: "Rate kontrak V2 tidak tersedia untuk pasangan token ini.",
          }));
        }
      }
    };
    fetchLegacyQuote();
    return () => {
      active = false;
    };
  }, [isV3Link, tokenInAddr, legacyTokenOutAddr, legacyAmountOut]);

  // 3. Wallet Sync & Balances (pure Wei precision)
  const syncWalletBalancesAndAllowance = useCallback(
    async (addr, currentChain) => {
      if (!addr || !window.ethereum) return;
      try {
        const useBrowser =
          String(currentChain || "").toLowerCase() === SEPOLIA_CHAIN_ID.toLowerCase();
        const provider = useBrowser
          ? new ethers.BrowserProvider(window.ethereum)
          : new ethers.JsonRpcProvider(SEPOLIA_RPC_URL);

        const rawEth = await provider.getBalance(addr);
        setEthBalanceWei(BigInt(rawEth));

        const nextBals = {};
        await Promise.all(
          TOKENS.map(async (tok) => {
            try {
              const c = new ethers.Contract(tok.address, ERC20_ABI, provider);
              const bal = await c.balanceOf(addr);
              nextBals[tok.address.toLowerCase()] = BigInt(bal);
            } catch {
              nextBals[tok.address.toLowerCase()] = 0n;
            }
          })
        );
        setBalancesWei(nextBals);

        if (activeTotalDebitWei > 0n) {
          const targetSpender = isV3Link
            ? paramContractAddr
            : CONTRACT_ADDRESSES.CoinSwapPayment;
          if (ethers.isAddress(targetSpender)) {
            const tokenContract = new ethers.Contract(tokenInAddr, ERC20_ABI, provider);
            const allowance = await tokenContract.allowance(addr, targetSpender);
            if (BigInt(allowance) >= activeTotalDebitWei) {
              setIsApprovalRequired(false);
              setIsApproved(true);
            } else {
              setIsApprovalRequired(true);
              setIsApproved(false);
            }
          }
        }
      } catch (err) {
        console.warn("Balance/allowance sync warning:", err);
      }
    },
    [activeTotalDebitWei, isV3Link, paramContractAddr, tokenInAddr]
  );

  useEffect(() => {
    if (typeof window === "undefined" || !window.ethereum) return;
    const init = async () => {
      try {
        const accounts = await window.ethereum.request({ method: "eth_accounts" });
        const cid = await window.ethereum.request({ method: "eth_chainId" });
        setChainId(cid || "");
        if (accounts && accounts.length > 0) {
          setWalletAddress(accounts[0]);
          await syncWalletBalancesAndAllowance(accounts[0], cid);
        }
      } catch {
        // Ignore silent read restrictions
      }
    };
    init();

    const onAccChanged = (accs) => {
      if (accs && accs.length > 0) {
        setWalletAddress(accs[0]);
        syncWalletBalancesAndAllowance(accs[0], chainId);
      } else {
        setWalletAddress("");
      }
    };
    const onChainChanged = (cid) => {
      setChainId(cid || "");
      if (walletAddress) syncWalletBalancesAndAllowance(walletAddress, cid);
    };

    window.ethereum.on("accountsChanged", onAccChanged);
    window.ethereum.on("chainChanged", onChainChanged);
    return () => {
      window.ethereum.removeListener("accountsChanged", onAccChanged);
      window.ethereum.removeListener("chainChanged", onChainChanged);
    };
  }, [chainId, walletAddress, syncWalletBalancesAndAllowance]);

  const connectAndValidateNetwork = async () => {
    if (typeof window === "undefined" || !window.ethereum) {
      toast.error("MetaMask Diperlukan", "Pasang ekstensi MetaMask untuk melanjutkan.");
      return;
    }
    try {
      const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
      let cid = await window.ethereum.request({ method: "eth_chainId" });
      if (cid.toLowerCase() !== SEPOLIA_CHAIN_ID.toLowerCase()) {
        try {
          await window.ethereum.request({
            method: "wallet_switchEthereumChain",
            params: [{ chainId: SEPOLIA_CHAIN_ID }],
          });
          cid = SEPOLIA_CHAIN_ID;
        } catch {
          toast.error("Jaringan Salah", "Pindahkan MetaMask ke Ethereum Sepolia Testnet.");
          return;
        }
      }
      setChainId(cid);
      if (accounts && accounts.length > 0) {
        setWalletAddress(accounts[0]);
        await syncWalletBalancesAndAllowance(accounts[0], cid);
        toast.success("Wallet Terhubung", "Siap memproses pembayaran Sepolia.");
      }
    } catch (err) {
      toast.error("Koneksi Wallet Gagal", err.message || "Gagal menghubungkan wallet.");
    }
  };

  // 4. RPC Gas Estimation (separate from fixed platform fee, never fabricated constant)
  useEffect(() => {
    let active = true;
    const estimateGas = async () => {
      if (!walletAddress || isWrongNetwork || activeTotalDebitWei <= 0n || !orderId) {
        if (active) {
          setGasEstimateState({
            status: "UNAVAILABLE",
            gasCostWei: 0n,
            gasUnits: "",
            note: !walletAddress
              ? "Hubungkan wallet Sepolia untuk menghitung estimasi gas."
              : "Estimasi gas tersedia setelah jaringan Sepolia & invoice siap.",
          });
        }
        return;
      }

      if (isExpired || isAlreadySettledOnChain || isCancelled) {
        return;
      }

      if (isApprovalRequired && !isApproved) {
        if (active) {
          setGasEstimateState({
            status: "NEEDS_APPROVAL",
            gasCostWei: 0n,
            gasUnits: "",
            note: "Estimasi gas settlement dihitung penuh setelah langkah Approve token disetujui.",
          });
        }
        return;
      }

      setGasEstimateState((p) => ({ ...p, status: "ESTIMATING" }));
      try {
        const provider = new ethers.BrowserProvider(window.ethereum);
        const signer = await provider.getSigner();
        const feeData = await provider.getFeeData();
        const gasPrice = feeData.gasPrice ?? feeData.maxFeePerGas ?? 0n;

        let estimatedUnits = 0n;
        if (isV3Link) {
          const v3 = new ethers.Contract(paramContractAddr, V3_GATEWAY_ABI, signer);
          estimatedUnits = await v3.payRegisteredInvoice.estimateGas(orderId, tokenInAddr);
        } else {
          const v2 = new ethers.Contract(CONTRACT_ADDRESSES.CoinSwapPayment, SWAP_ABI, signer);
          estimatedUnits = await v2.payOrSwap.estimateGas(
            orderId,
            tokenInAddr,
            effectiveTokenOutAddr,
            effectiveReceiver,
            activeTotalDebitWei,
            effectiveAmountOutWei,
            effectiveDeadline
          );
        }

        const totalWei = computeGasCostWei(estimatedUnits, gasPrice);
        if (active) {
          setGasEstimateState({
            status: totalWei > 0n ? "READY" : "UNAVAILABLE",
            gasCostWei: totalWei,
            gasUnits: estimatedUnits.toString(),
            note: "",
          });
        }
      } catch {
        if (active) {
          setGasEstimateState({
            status: "UNAVAILABLE",
            gasCostWei: 0n,
            gasUnits: "",
            note: "Simulasi gas belum dapat dihitung (periksa saldo/likuiditas pool Sepolia).",
          });
        }
      }
    };
    estimateGas();
    return () => {
      active = false;
    };
  }, [
    walletAddress,
    isWrongNetwork,
    activeTotalDebitWei,
    orderId,
    isExpired,
    isAlreadySettledOnChain,
    isCancelled,
    isApprovalRequired,
    isApproved,
    isV3Link,
    paramContractAddr,
    tokenInAddr,
    effectiveTokenOutAddr,
    effectiveReceiver,
    effectiveAmountOutWei,
    effectiveDeadline,
  ]);

  const selectedBalanceWei = balancesWei[tokenInAddr.toLowerCase()] ?? 0n;
  const isBalanceSufficient = !walletAddress || selectedBalanceWei >= activeTotalDebitWei;
  const isGasSufficient =
    !walletAddress ||
    (ethBalanceWei > 0n &&
      (gasEstimateState.status !== "READY" || ethBalanceWei >= gasEstimateState.gasCostWei));

  // 5. Settlement Transaction Execution
  const handlePayment = async () => {
    setErrorMsg("");
    if (!walletAddress) {
      await connectAndValidateNetwork();
      return;
    }
    if (isWrongNetwork) {
      setErrorMsg("Pindahkan jaringan wallet ke Ethereum Sepolia Testnet terlebih dahulu.");
      return;
    }
    if (isV3Link && invoiceLoadState !== "LOCKED") {
      setErrorMsg("Invoice V3 belum terverifikasi aktif di Sepolia.");
      return;
    }
    if (!isV3Link && legacyIntegrity.isTampered) {
      setErrorMsg("Pembayaran dibatalkan: parameter checksum URL tidak cocok.");
      return;
    }
    if (isExpired || isCancelled || isAlreadySettledOnChain) {
      setErrorMsg("Invoice sudah tidak dapat dibayar (kedaluwarsa, dibatalkan, atau lunas).");
      return;
    }
    if (activeTotalDebitWei <= 0n) {
      setErrorMsg("Quote pembayaran tidak tersedia untuk token pilihan.");
      return;
    }

    try {
      const provider = new ethers.BrowserProvider(window.ethereum);
      const signer = await provider.getSigner();
      const targetSpender = isV3Link
        ? paramContractAddr
        : CONTRACT_ADDRESSES.CoinSwapPayment;
      const tokenContract = new ethers.Contract(tokenInAddr, ERC20_ABI, signer);

      const currentAllowance = await tokenContract.allowance(walletAddress, targetSpender);
      if (BigInt(currentAllowance) < activeTotalDebitWei) {
        setStatus("APPROVING");
        toast.info("Langkah 1/2: Persetujuan Token", "Konfirmasi Approve di MetaMask...");
        const appTx = await tokenContract.approve(targetSpender, activeTotalDebitWei);
        setApprovalTxHash(appTx.hash);
        await appTx.wait();
        setIsApprovalRequired(true);
        setIsApproved(true);
        toast.success("Allowance Disetujui", "Melanjutkan eksekusi settlement di Sepolia...");
      } else {
        setIsApproved(true);
      }

      setStatus("SWAPPING");
      let tx;
      if (isV3Link) {
        const v3Gateway = new ethers.Contract(paramContractAddr, V3_GATEWAY_ABI, signer);
        tx = await v3Gateway.payRegisteredInvoice(orderId, tokenInAddr);
      } else {
        const v2Gateway = new ethers.Contract(CONTRACT_ADDRESSES.CoinSwapPayment, SWAP_ABI, signer);
        tx = await v2Gateway.payOrSwap(
          orderId,
          tokenInAddr,
          effectiveTokenOutAddr,
          effectiveReceiver,
          activeTotalDebitWei,
          effectiveAmountOutWei,
          effectiveDeadline
        );
      }

      toast.info("Transaksi Terkirim", "Menunggu konfirmasi blok Sepolia...");
      const receipt = await tx.wait();
      if (receipt.status !== 1) {
        throw new Error("Transaksi gagal dieksekusi di blockchain.");
      }

      // Compute exact actual blockchain gas cost from receipt
      const gasPricePaid = receipt.gasPrice ?? receipt.effectiveGasPrice ?? 0n;
      const actualGasWei = computeGasCostWei(receipt.gasUsed, gasPricePaid);
      const actualGasEthStr =
        actualGasWei > 0n ? formatEthGasWei(actualGasWei, 6) : "Tercatat di Etherscan";

      // Parse authoritative settlement log event when V3
      let confirmedPrincipalWei = activePrincipalInWei;
      let confirmedFeeWei = activePlatformFeeWei;
      let confirmedTotalDebitWei = activeTotalDebitWei;
      let confirmedOutWei = effectiveAmountOutWei;

      if (isV3Link) {
        const iface = new ethers.Interface(V3_GATEWAY_ABI);
        for (const log of receipt.logs) {
          try {
            const parsed = iface.parseLog(log);
            if (parsed && parsed.name === "InvoiceSettled") {
              confirmedPrincipalWei = BigInt(parsed.args.principalIn);
              confirmedFeeWei = BigInt(parsed.args.platformFee);
              confirmedTotalDebitWei = BigInt(parsed.args.totalDebit);
              confirmedOutWei = BigInt(parsed.args.exactAmountOut);
              break;
            }
          } catch {
            // Skip ERC-20 Transfer logs
          }
        }
      }

      const settledPayload = {
        version: isV3Link ? 3 : 2,
        protocolVersion: isV3Link ? "V3" : "V2",
        txHash: receipt.hash,
        orderId,
        blockNumber: receipt.blockNumber,
        sender: walletAddress,
        receiver: effectiveReceiver,
        treasury: isV3Link ? treasuryAddress : "",
        contractAddress: targetSpender,
        pair: isSameToken
          ? tokenInInfo.symbol
          : `${tokenInInfo.symbol} -> ${tokenOutInfo.symbol}`,
        tokenInSymbol: tokenInInfo.symbol,
        tokenOutSymbol: tokenOutInfo.symbol,
        principalIn: formatWeiAmount(confirmedPrincipalWei, { maxFractionDigits: 6 }),
        platformFee: isV3Link
          ? formatWeiAmount(confirmedFeeWei, { maxFractionDigits: 6 })
          : "",
        feePolicyVersion: isV3Link
          ? authoritativeInvoice?.feePolicyVersion || FEE_POLICY_VERSION
          : "",
        amountIn: formatWeiAmount(confirmedTotalDebitWei, { maxFractionDigits: 6 }),
        amountOut: formatWeiAmount(confirmedOutWei, { maxFractionDigits: 6 }),
        gasCostEth: actualGasEthStr,
        gasUsed: receipt.gasUsed ? receipt.gasUsed.toString() : "",
        time: "Baru saja",
      };

      setTxHash(receipt.hash);
      setConfirmedReceipt(settledPayload);
      setIsAlreadySettledOnChain(true);
      setStatus("SUCCESS");

      updateInvoiceStatus(orderId, "PAID", {
        settledTxHash: receipt.hash,
        settledTokenInSymbol: tokenInInfo.symbol,
      });

      triggerConfetti();
      playPaymentSuccessChime();
      toast.success("Pembayaran Dikonfirmasi", "Settlement berhasil dicatat permanen di Sepolia.");
      await syncWalletBalancesAndAllowance(walletAddress, chainId);
    } catch (err) {
      console.error(err);
      setStatus("ERROR");
      const cleanErr =
        err.reason || err.shortMessage || err.message || "Transaksi dibatalkan atau gagal di blockchain.";
      setErrorMsg(cleanErr);
      toast.error("Transaksi Gagal", cleanErr);
    }
  };

  const formatTimer = (seconds) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  };

  const copyOrderId = () => {
    if (!orderId) return;
    navigator.clipboard.writeText(orderId);
    setCopiedOrder(true);
    toast.info("Order ID Tersalin", orderId);
    setTimeout(() => setCopiedOrder(false), 2000);
  };

  const formattedPrincipalIn = formatWeiAmount(activePrincipalInWei, { maxFractionDigits: 6 });
  const formattedFeeIn = formatWeiAmount(activePlatformFeeWei, { maxFractionDigits: 6 });
  const formattedTotalDebit = formatWeiAmount(activeTotalDebitWei, { maxFractionDigits: 6 });
  const formattedRate = formatScaledRate(activeRateScaled, 4);

  const canAttemptPayment =
    !isExpired &&
    !isCancelled &&
    !isAlreadySettledOnChain &&
    !isWrongNetwork &&
    (!isV3Link || (invoiceLoadState === "LOCKED" && Boolean(activeV3Quote?.available))) &&
    (isV3Link || !legacyIntegrity.isTampered) &&
    activeTotalDebitWei > 0n &&
    isBalanceSufficient &&
    isGasSufficient &&
    status !== "APPROVING" &&
    status !== "SWAPPING";

  return (
    <div className="min-h-screen text-[#0B192C] flex flex-col items-center p-3 sm:p-6 lg:p-8 relative selection:bg-blue-600/20 selection:text-blue-900">
      <OceanBackdrop variant="light" />

      <div className="w-full max-w-5xl space-y-4 sm:space-y-5">
        {/* Top Navbar */}
        <header className="glass-nav-light rounded-full px-3 sm:px-6 py-2 flex items-center justify-between gap-2 sm:gap-3">
          <Link href="/" className="btn-press flex items-center gap-2 hover:opacity-90 transition shrink-0">
            <IconBorderPayMark className="w-8 h-8 rounded-xl shadow-2xs" />
            <span className="font-extrabold text-sm sm:text-base tracking-tight text-[#0B192C] hidden sm:inline">
              BorderPay
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-1 p-1 rounded-full bg-slate-100/80 text-xs font-bold">
            <Link href="/" className="px-3.5 py-1.5 rounded-full text-slate-600 hover:text-[#0B192C]">
              Overview
            </Link>
            <span className="px-3.5 py-1.5 rounded-full bg-white text-[#1951FC] shadow-2xs">
              Checkout Sepolia
            </span>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <span className="hidden sm:flex text-[11px] font-extrabold px-3 py-1.5 rounded-full bg-blue-50 border border-blue-200 text-blue-700 items-center gap-1.5 shrink-0">
              <span>SEPOLIA TESTNET</span>
            </span>
            {walletAddress && (
              <span className="text-[11px] font-mono font-bold px-2.5 sm:px-3 py-1.5 rounded-full bg-[#0B192C] text-white truncate max-w-[115px] sm:max-w-none">
                {walletAddress.slice(0, 6)}..{walletAddress.slice(-4)}
              </span>
            )}
            <button
              type="button"
              onClick={() => setIsAssetModalOpen(true)}
              className="btn-press text-xs font-bold px-3 py-1.5 rounded-full bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 transition shadow-2xs cursor-pointer shrink-0"
            >
              Saldo Mock
            </button>
          </div>
        </header>

        {/* Network / Mode Banners */}
        {isWrongNetwork && (
          <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
            <span className="font-bold">
              Wallet terhubung di jaringan non-Sepolia. Pindahkan ke Ethereum Sepolia Testnet untuk membayar.
            </span>
            <button
              type="button"
              onClick={connectAndValidateNetwork}
              className="px-3 py-1.5 rounded-xl bg-[#1951FC] text-white font-bold cursor-pointer"
            >
              Pindah ke Sepolia
            </button>
          </div>
        )}

        {!isV3Link && (
          <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-xs text-amber-900 space-y-1">
            <p className="font-extrabold">Invoice Versi Lama (Legacy V2 — Quote Tidak Terkunci)</p>
            <p className="text-[11px] text-amber-800 leading-relaxed">
              Tautan ini menggunakan kontrak V2 lama tanpa quote lock on-chain dan tanpa biaya platform tetap V3. Nilai swap mengikuti rasio pool kontrak Sepolia saat transaksi dikirim.
            </p>
          </div>
        )}

        {isV3Link && (invoiceLoadState === "NOT_FOUND" || invoiceLoadState === "INVALID" || invoiceLoadState === "WRONG_CHAIN" || invoiceLoadState === "ERROR") && (
          <div className="p-4 rounded-2xl bg-rose-50 border border-rose-300 text-rose-900 text-xs space-y-1">
            <p className="font-extrabold text-sm">Verifikasi Invoice V3 Ditolak</p>
            <p className="text-rose-800 leading-relaxed">{invoiceLoadError}</p>
          </div>
        )}

        {!isV3Link && legacyIntegrity.isTampered && (
          <div className="p-4 rounded-2xl bg-rose-50 border border-rose-300 text-rose-900 text-xs space-y-1">
            <p className="font-extrabold text-sm">Peringatan Integritas URL Legacy</p>
            <p className="text-rose-800">{legacyIntegrity.message}</p>
          </div>
        )}

        {/* 2-Column Responsive Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
          {/* Left Column: Invoice Summary (5 cols) */}
          <div className="lg:col-span-5 min-w-0 rounded-3xl p-4 sm:p-6 surface-card space-y-5 text-slate-800">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <h1 className="text-base font-extrabold text-[#0B192C]">Ringkasan Tagihan</h1>
              <span
                className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full border ${
                  isAlreadySettledOnChain
                    ? "bg-blue-50 text-blue-700 border-blue-200"
                    : isExpired || isCancelled
                    ? "bg-rose-50 text-rose-700 border-rose-200"
                    : isV3Link && invoiceLoadState === "LOCKED"
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : "bg-amber-50 text-amber-800 border-amber-200"
                }`}
              >
                {isAlreadySettledOnChain
                  ? "Sudah Terbayar"
                  : isCancelled
                  ? "Dibatalkan"
                  : isExpired
                  ? "Kedaluwarsa"
                  : isV3Link
                  ? invoiceLoadState === "LOADING"
                    ? "Memverifikasi V3..."
                    : invoiceLoadState === "LOCKED"
                    ? "Terkunci On-Chain V3"
                    : "Tidak Valid"
                  : "Legacy V2 (Un-locked)"}
              </span>
            </div>

            {effectiveMerchantName && (
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center gap-3">
                <span className="w-9 h-9 rounded-xl bg-[#1951FC] text-white font-bold flex items-center justify-center text-sm shrink-0">
                  {effectiveMerchantName[0].toUpperCase()}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-[#0B192C] truncate">{effectiveMerchantName}</p>
                  <p className="text-[11px] text-slate-500">
                    {isV3Link
                      ? "Nama tampilan terdaftar di metadata invoice V3"
                      : "Label merchant dari parameter URL"}
                  </p>
                </div>
              </div>
            )}

            <div className="space-y-1">
              <span className="text-[10px] uppercase tracking-wider text-slate-500 font-extrabold block">
                NOMINAL BERSIH DITERIMA MERCHANT
              </span>
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-3xl font-extrabold text-[#0B192C]">{effectiveAmountOut}</span>
                <span className="text-sm font-extrabold text-[#1951FC]">
                  {tokenOutInfo.symbol}
                </span>
                <span className="text-xs font-semibold text-slate-500">
                  ({tokenOutInfo.displayAlias})
                </span>
              </div>
              {effectiveMemo && (
                <p className="text-xs text-slate-600 pt-1 font-medium">{effectiveMemo}</p>
              )}
            </div>

            <div className="space-y-2.5 text-xs border-t border-slate-100 pt-3">
              <div className="flex justify-between items-center gap-2 py-1 border-b border-slate-100">
                <span className="text-slate-500 font-medium">Penerima</span>
                <span className="font-mono font-bold text-slate-800">
                  {effectiveReceiver
                    ? `${effectiveReceiver.slice(0, 6)}...${effectiveReceiver.slice(-4)}`
                    : "-"}
                </span>
              </div>

              <div className="flex justify-between items-center gap-2 py-1 border-b border-slate-100">
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">
                    BATAS WAKTU
                  </span>
                  <span
                    className={`font-bold text-xs ${
                      isExpired ? "text-rose-700" : "text-emerald-700"
                    }`}
                  >
                    {isAlreadySettledOnChain
                      ? "Settlement selesai"
                      : isExpired
                      ? "Invoice kedaluwarsa"
                      : "Aktif & dapat dibayar"}
                  </span>
                </div>
                <span className="font-mono font-extrabold text-xs text-[#0B192C] bg-slate-100 px-2.5 py-1 rounded-lg">
                  {timeRemaining > 0 ? formatTimer(timeRemaining) : "00:00"}
                </span>
              </div>

              <div className="flex justify-between items-center gap-2 py-1 border-b border-slate-100">
                <span className="text-slate-500 font-medium">Gateway Kontrak</span>
                <span className="font-mono font-bold text-slate-800">
                  {paramContractAddr
                    ? `${paramContractAddr.slice(0, 6)}...${paramContractAddr.slice(-4)}`
                    : "-"}
                </span>
              </div>

              {isV3Link && treasuryAddress && (
                <div className="flex justify-between items-center gap-2 py-1 border-b border-slate-100">
                  <span className="text-slate-500 font-medium">Demo Treasury</span>
                  <span className="font-mono font-bold text-slate-800">
                    {treasuryAddress.slice(0, 6)}...{treasuryAddress.slice(-4)}
                  </span>
                </div>
              )}

              <div className="flex justify-between items-center gap-2 py-1 border-b border-slate-100">
                <span className="text-slate-500 font-medium">Lingkungan</span>
                <span className="text-slate-800 font-bold">Sepolia Testnet (Mock ERC-20)</span>
              </div>

              <div className="space-y-1 pt-1">
                <span className="text-slate-500 block text-[11px] font-medium">Order ID</span>
                <button
                  type="button"
                  onClick={copyOrderId}
                  className="w-full text-left font-mono text-[11px] text-slate-700 break-all bg-slate-50 p-2.5 rounded-xl border border-slate-200 hover:border-blue-400 transition flex items-center justify-between cursor-pointer"
                >
                  <span className="truncate">{orderId || "-"}</span>
                  {copiedOrder ? (
                    <IconCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0 ml-1" />
                  ) : (
                    <IconCopy className="w-3.5 h-3.5 text-slate-400 shrink-0 ml-1" />
                  )}
                </button>
              </div>
            </div>

            <Link
              href="/"
              className="text-xs text-blue-700 hover:text-blue-900 font-bold transition flex items-center justify-center pt-1"
            >
              ← Kembali ke Dashboard Merchant
            </Link>
          </div>

          {/* Right Column: Payment Token Selection & Cost Breakdown (7 cols) */}
          <div className="lg:col-span-7 min-w-0 space-y-5 text-slate-800">
            {/* Token Selector */}
            <div className="rounded-3xl p-4 sm:p-6 bg-gradient-to-br from-[#0e86b8] via-[#1951FC] to-[#0b35c4] text-white shadow-xl shadow-blue-900/15 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-extrabold tracking-wide">
                  Pilih Token Pembayaran (Sepolia Mock)
                </h2>
                <span className="text-[10px] bg-white/15 px-2.5 py-0.5 rounded-full font-semibold">
                  {isV3Link ? "Quote Terkunci per Token" : "Estimasi Pool V2"}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {TOKENS.map((t) => {
                  const isSelected = tokenInAddr.toLowerCase() === t.address.toLowerCase();
                  const lockedTokQuote = lockedQuotesMap[t.address.toLowerCase()];
                  const quotePreviewLabel = isV3Link
                    ? lockedTokQuote?.available
                      ? `${formatWeiAmount(lockedTokQuote.totalDebitWei, { maxFractionDigits: 4 })} ${t.symbol}`
                      : "—"
                    : t.isMockGasWarning
                    ? `${t.contractSymbol} (ERC-20 Mock)`
                    : `Kontrak ${t.contractSymbol}`;

                  return (
                    <button
                      key={t.address}
                      type="button"
                      disabled={
                        status === "APPROVING" || status === "SWAPPING" || status === "SUCCESS"
                      }
                      onClick={() => setTokenInAddr(t.address)}
                      className={`btn-press p-3 rounded-2xl border transition text-left cursor-pointer flex items-center justify-between gap-2 ${
                        isSelected
                          ? "bg-white text-[#0B192C] border-white shadow-md"
                          : "bg-white/15 hover:bg-white/25 text-white border-white/30"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <TokenIcon symbol={t.symbol} size="w-6 h-6" />
                        <div className="min-w-0">
                          <span className="font-extrabold text-xs block truncate">
                            {t.displayAlias}
                          </span>
                          <span
                            className={`text-[10px] font-mono block truncate ${
                              isSelected ? "text-slate-600 font-bold" : "text-blue-100"
                            }`}
                          >
                            {quotePreviewLabel}
                          </span>
                        </div>
                      </div>
                      {isSelected && (
                        <span className="w-4 h-4 rounded-full bg-[#1951FC] text-white flex items-center justify-center text-[10px] shrink-0">
                          ✓
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-blue-100">
                <span>
                  Saldo {tokenInInfo.displayName}:{" "}
                  <strong className="text-white font-mono">
                    {walletAddress
                      ? `${formatWeiAmount(selectedBalanceWei, { maxFractionDigits: 4 })} ${tokenInInfo.symbol}`
                      : "Hubungkan wallet"}
                  </strong>
                </span>
                {tokenInInfo.isMockGasWarning && (
                  <span className="text-[10px] bg-white/15 px-2.5 py-0.5 rounded-full text-blue-50 font-semibold">
                    ERC-20 Mock mEUR — Bukan ETH Gas
                  </span>
                )}
              </div>
            </div>

            {/* Rincian Biaya Pembayar (Principal + Platform Fee + Network Gas terpisah) */}
            <div className="rounded-3xl p-4 sm:p-6 surface-card space-y-5">
              {/* Dominant Total Debit Banner */}
              <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 block">
                      Total Token Didebit Dari Wallet Anda
                    </span>
                    <div className="flex flex-wrap items-baseline gap-2 mt-1">
                      <span className="text-2xl sm:text-3xl font-extrabold font-mono text-[#0B192C]">
                        {formattedTotalDebit}
                      </span>
                      <span className="text-sm font-extrabold text-[#1951FC]">
                        {tokenInInfo.symbol}
                      </span>
                      <span className="text-xs font-semibold text-slate-500">
                        ({tokenInInfo.displayAlias})
                      </span>
                    </div>
                  </div>
                  <span className="px-3 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-800 text-[10px] font-extrabold">
                    {isV3Link ? "KURS & FEE TERKUNCI" : "LEGACY V2"}
                  </span>
                </div>

                {/* Explicit Cost Component Breakdown */}
                <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2.5 text-xs">
                  <div className="flex flex-wrap justify-between items-center gap-2">
                    <span className="text-slate-600 font-medium">
                      Pokok Tagihan (Diterima Merchant Utuh):
                    </span>
                    <span className="font-mono font-bold text-[#0B192C]">
                      {formattedPrincipalIn} {tokenInInfo.symbol} → {effectiveAmountOut}{" "}
                      {tokenOutInfo.symbol}
                    </span>
                  </div>

                  {isV3Link ? (
                    <div className="flex flex-wrap justify-between items-center gap-2">
                      <span className="text-slate-600 font-medium">
                        Biaya Platform Tetap (Ke Demo Treasury · {authoritativeInvoice?.feePolicyVersion || FEE_POLICY_VERSION}):
                      </span>
                      <span className="font-mono font-bold text-slate-800">
                        +{formattedFeeIn} {tokenInInfo.symbol}{" "}
                        <span className="text-slate-500 font-sans">
                          ({isSameToken ? "Transfer 0.05 mUSD-eq" : "Swap 0.10 mUSD-eq"})
                        </span>
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-wrap justify-between items-center gap-2 text-amber-800">
                      <span>Biaya Platform Tetap:</span>
                      <span className="font-bold">Tidak aktif pada kontrak V2 Legacy</span>
                    </div>
                  )}

                  <div className="flex flex-wrap justify-between items-center gap-2 border-t border-slate-100 pt-2">
                    <span className="text-slate-500 font-medium">
                      {isV3Link ? "Kurs Terkunci Smart Contract:" : "Kurs Pool V2 Saat Ini:"}
                    </span>
                    <span className="font-mono font-bold text-blue-700">
                      1 {tokenInInfo.symbol} = {formattedRate} {tokenOutInfo.symbol}
                    </span>
                  </div>
                </div>

                {/* Separated Native Sepolia ETH Gas Fee Block */}
                <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-1.5 text-xs">
                  <div className="flex flex-wrap justify-between items-center gap-2">
                    <span className="font-bold text-slate-700">
                      Biaya Gas Jaringan (Sepolia ETH — ke Validator)
                    </span>
                    <span className="font-mono font-bold text-[#0B192C]">
                      {gasEstimateState.status === "READY"
                        ? `~${formatEthGasWei(gasEstimateState.gasCostWei, 6)} ETH (${gasEstimateState.gasUnits} gas)`
                        : gasEstimateState.status === "ESTIMATING"
                        ? "Menghitung RPC..."
                        : "Belum dihitung"}
                    </span>
                  </div>
                  {gasEstimateState.note && (
                    <p className="text-[11px] text-slate-500">{gasEstimateState.note}</p>
                  )}
                  <div className="flex justify-between items-center pt-1 text-[11px] font-mono">
                    <span className="text-slate-500 font-sans">Saldo Gas Sepolia ETH Anda:</span>
                    <span
                      className={`font-bold ${
                        isGasSufficient ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {walletAddress ? `${formatEthGasWei(ethBalanceWei, 4)} ETH` : "—"}
                    </span>
                  </div>
                </div>

                {walletAddress && !isBalanceSufficient && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Saldo {tokenInInfo.displayName} kurang dari total debit {formattedTotalDebit}{" "}
                      {tokenInInfo.symbol}.
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsAssetModalOpen(true)}
                      className="underline font-bold cursor-pointer"
                    >
                      Cek Saldo Mock
                    </button>
                  </div>
                )}

                {walletAddress && !isGasSufficient && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs flex flex-wrap items-center justify-between gap-2">
                    <span>Saldo Sepolia ETH Anda tidak mencukupi untuk membayar gas jaringan.</span>
                    <a
                      href="https://cloud.google.com/application/web3/faucet/ethereum/sepolia"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline font-bold shrink-0"
                    >
                      Faucet Sepolia ETH
                    </a>
                  </div>
                )}
              </div>

              {errorMsg && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-xs leading-relaxed font-medium">
                  {errorMsg}
                </div>
              )}

              {walletAddress && (
                <PaymentTimeline
                  status={status}
                  invoiceMode={isV3Link ? "V3_LOCKED" : "LEGACY_V2"}
                  isApprovalRequired={isApprovalRequired}
                  isApproved={isApproved}
                  isTampered={
                    isV3Link
                      ? invoiceLoadState !== "LOCKED" && invoiceLoadState !== "LOADING"
                      : legacyIntegrity.isTampered
                  }
                  isExpired={isExpired}
                  txHash={txHash}
                  approvalTxHash={approvalTxHash}
                />
              )}

              {/* Primary CTA / Success State */}
              {!walletAddress ? (
                <button
                  type="button"
                  onClick={connectAndValidateNetwork}
                  className="btn-press w-full py-4 rounded-2xl bg-[#1951FC] hover:bg-blue-600 text-white font-bold text-sm shadow-md shadow-blue-500/20 transition cursor-pointer flex items-center justify-center gap-2"
                >
                  <IconWallet className="w-4 h-4" />
                  <span>Hubungkan Wallet Sepolia untuk Membayar</span>
                </button>
              ) : status === "SUCCESS" && confirmedReceipt ? (
                <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-300 text-center space-y-4">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center mx-auto shadow-md shadow-emerald-600/25">
                    <IconCheck className="w-7 h-7" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-[#0B192C]">Settlement Dikonfirmasi</h3>
                    <p className="text-xs text-emerald-800 mt-1">
                      Pembayaran {confirmedReceipt.pair} telah diproses di Ethereum Sepolia Testnet.
                    </p>
                  </div>

                  <div className="bg-white p-3.5 rounded-xl border border-slate-200 text-left text-xs space-y-1.5 font-mono text-slate-700">
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Total Debit:</span>
                      <span className="font-bold text-slate-900">
                        {confirmedReceipt.amountIn} {confirmedReceipt.tokenInSymbol}
                      </span>
                    </div>
                    {confirmedReceipt.platformFee && (
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Biaya Platform:</span>
                        <span className="font-bold text-slate-800">
                          {confirmedReceipt.platformFee} {confirmedReceipt.tokenInSymbol}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Diterima Merchant:</span>
                      <span className="font-bold text-emerald-700">
                        {confirmedReceipt.amountOut} {confirmedReceipt.tokenOutSymbol}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Gas Aktual Sepolia:</span>
                      <span className="font-bold text-slate-800">{confirmedReceipt.gasCostEth} ETH</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setIsReceiptModalOpen(true)}
                      className="btn-press py-2.5 rounded-xl bg-[#1951FC] hover:bg-blue-600 text-white font-bold text-xs transition cursor-pointer"
                    >
                      Struk Lengkap
                    </button>
                    <a
                      href={`${SEPOLIA_EXPLORER_URL}/tx/${txHash}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-press py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-800 font-bold text-xs transition flex items-center justify-center gap-1.5 border border-slate-200"
                    >
                      <span>Etherscan</span>
                      <IconExternalLink className="w-3 h-3" />
                    </a>
                    <Link
                      href="/"
                      className="btn-press py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-800 font-bold text-xs transition flex items-center justify-center border border-slate-200"
                    >
                      Selesai
                    </Link>
                  </div>
                </div>
              ) : isAlreadySettledOnChain ? (
                <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 text-center space-y-2 text-xs text-blue-900">
                  <IconShieldCheck className="w-6 h-6 text-[#1951FC] mx-auto" />
                  <p className="font-extrabold">Invoice Ini Sudah Diselesaikan On-Chain</p>
                  <p className="text-blue-800">
                    Pembayaran untuk Order ID ini sudah tercatat selesai dan terlindungi dari pembayaran ganda.
                  </p>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handlePayment}
                  disabled={!canAttemptPayment}
                  className="btn-press w-full py-4 rounded-2xl bg-[#1951FC] hover:bg-blue-600 disabled:bg-slate-200 disabled:text-slate-500 text-white font-bold text-sm shadow-md shadow-blue-500/20 transition cursor-pointer flex items-center justify-center gap-2"
                >
                  {status === "APPROVING" ? (
                    <>
                      <IconRefresh className="w-4 h-4" isSpinning />
                      <span>Langkah 1/2: Menyetujui Allowance {tokenInInfo.symbol}...</span>
                    </>
                  ) : status === "SWAPPING" ? (
                    <>
                      <IconRefresh className="w-4 h-4" isSpinning />
                      <span>Langkah 2/2: Mengonfirmasi Settlement Sepolia...</span>
                    </>
                  ) : (
                    <>
                      <IconSwap className="w-4 h-4" />
                      <span>
                        {isSameToken
                          ? `Bayar ${formattedTotalDebit} ${tokenInInfo.symbol}`
                          : `Swap & Bayar ${formattedTotalDebit} ${tokenInInfo.symbol}`}
                      </span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <TokenBalancesModal
        isOpen={isAssetModalOpen}
        onClose={() => setIsAssetModalOpen(false)}
        walletAddress={walletAddress}
      />

      <TransactionReceiptModal
        isOpen={isReceiptModalOpen}
        onClose={() => setIsReceiptModalOpen(false)}
        tx={confirmedReceipt}
      />
    </div>
  );
}

export default function PayPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#eef4f8] text-[#0B192C] flex items-center justify-center">
          <div className="flex items-center gap-3">
            <div className="w-6 h-6 border-2 border-[#1951FC] border-t-transparent rounded-full animate-spin" />
            <span className="text-sm font-bold text-slate-700">Memuat Checkout BorderPay...</span>
          </div>
        </div>
      }
    >
      <PaymentContent />
    </Suspense>
  );
}
