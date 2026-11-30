"use client";
import { useState, useEffect, useCallback } from "react";
import { ethers } from "ethers";
import {
  SEPOLIA_CHAIN_ID,
  SEPOLIA_CHAIN_ID_DECIMAL,
  SEPOLIA_RPC_URL,
  TOKENS,
  CONTRACT_ADDRESSES,
  SWAP_ABI,
  V3_GATEWAY_ABI,
  ERC20_ABI,
  findTokenByAddress,
  findTokenBySymbol,
  isV3GatewayConfigured,
} from "../constants/contracts";
import TopNavbar from "../components/TopNavbar";
import OceanBackdrop from "../components/OceanBackdrop";
import OverviewView from "../components/OverviewView";
import CreateQrView from "../components/CreateQrView";
import LiveRatesCard from "../components/LiveRatesCard";
import LedgerView from "../components/LedgerView";
import SettingsView from "../components/SettingsView";
import AuthLandingView from "../components/AuthLandingView";
import TokenBalancesModal from "../components/TokenBalancesModal";
import AuthModal from "../components/AuthModal";
import QrScannerModal from "../components/QrScannerModal";
import InvoiceHistoryModal from "../components/InvoiceHistoryModal";
import OnboardingGuideModal from "../components/OnboardingGuideModal";
import TransactionReceiptModal from "../components/TransactionReceiptModal";
import { useToast } from "../components/ToastContext";
import { getActiveSession, findUserByAddress, logoutUser } from "../lib/auth";
import {
  buildV3MetadataDigest,
  encodeV3OnChainMetadataRef,
} from "../lib/invoiceIntegrity";
import {
  saveLocalInvoice,
  getLocalInvoices,
  buildImmutableInvoiceSnapshot,
} from "../lib/invoiceStore";
import {
  FEE_POLICY_VERSION,
  DEFAULT_MOCK_CONTRACT_RATES,
  buildAllLockedQuotes,
  parseTokenUnitsStrict,
  formatWeiAmount,
  computeGasCostWei,
  formatEthGasWei,
} from "../lib/feePolicy";
import {
  formatRelativeTimeId,
  buildBorderPayV3PaymentLink,
} from "../lib/activityUtils";

const EMPTY_BALANCES = {
  mUSD: "0.00",
  mEUR: "0.00",
  mJPY: "0.00",
};

export default function Home() {
  const toast = useToast();

  const [activeTab, setActiveTab] = useState("overview");
  const [walletAddress, setWalletAddress] = useState("");
  const [chainId, setChainId] = useState(SEPOLIA_CHAIN_ID);
  const [currentUser, setCurrentUser] = useState(null);
  const [isGuest, setIsGuest] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);

  const [tokenBalances, setTokenBalances] = useState(EMPTY_BALANCES);
  const [ethBalance, setEthBalance] = useState("0.000");

  const [receiver, setReceiver] = useState("");
  const [merchantName, setMerchantName] = useState("");
  const [tokenOut, setTokenOut] = useState(TOKENS[0].address);
  const [amount, setAmount] = useState("250.00");
  const [expiryMinutes, setExpiryMinutes] = useState("15");
  const [memo, setMemo] = useState("Pembayaran pesanan #A-024");

  const [issuedInvoice, setIssuedInvoice] = useState(null);
  const [isRegistering, setIsRegistering] = useState(false);
  const [registrationError, setRegistrationError] = useState("");
  const [registrationGasEstimate, setRegistrationGasEstimate] = useState({
    status: "IDLE",
    gasCostEth: "",
    gasUnits: "",
    reason: "",
  });
  const [previewQuotes, setPreviewQuotes] = useState([]);
  const [timeRemaining, setTimeRemaining] = useState(0);

  const [isAssetModalOpen, setIsAssetModalOpen] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [selectedTx, setSelectedTx] = useState(null);

  const [copiedLink, setCopiedLink] = useState(false);
  const [history, setHistory] = useState([]);
  const [historyError, setHistoryError] = useState("");
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [localInvoices, setLocalInvoices] = useState([]);

  const effectiveAddress = walletAddress || currentUser?.address || "";

  const refreshLocalInvoices = useCallback(() => {
    setLocalInvoices(getLocalInvoices());
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      const session = getActiveSession();
      if (session) {
        setCurrentUser(session);
        setReceiver(session.address);
        if (session.storeName) setMerchantName(session.storeName);
        if (session.preferredCurrency) {
          const found = findTokenBySymbol(session.preferredCurrency);
          if (found) setTokenOut(found.address);
        }
      } else if (typeof window !== "undefined" && sessionStorage.getItem("borderpay_guest_mode") === "1") {
        setIsGuest(true);
      }

      try {
        const savedPrefs = localStorage.getItem("borderpay_settings_v1");
        if (savedPrefs) {
          const parsed = JSON.parse(savedPrefs);
          if (parsed.defaultToken) {
            const found = findTokenBySymbol(parsed.defaultToken);
            if (found) setTokenOut(found.address);
          }
          if (typeof parsed.reducedMotion === "boolean") {
            document.documentElement.dataset.reducedMotion = parsed.reducedMotion ? "true" : "false";
          }
        }
      } catch {
        // Ignore malformed prefs
      }

      setLocalInvoices(getLocalInvoices());
      setIsLoaded(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !window.ethereum) return;

    const syncAuthorizedWallet = async () => {
      try {
        const accounts = await window.ethereum.request({ method: "eth_accounts" });
        if (accounts && accounts.length > 0) {
          const addr = accounts[0];
          setWalletAddress(addr);
          setReceiver((prev) => prev || addr);
          const existing = findUserByAddress(addr);
          if (existing) {
            setCurrentUser((prev) => prev || existing);
            if (existing.storeName) setMerchantName((prev) => prev || existing.storeName);
          }
        }
        const cid = await window.ethereum.request({ method: "eth_chainId" });
        if (cid) setChainId(cid);
      } catch {
        // Ignore wallet read restrictions
      }
    };

    const handleAccountsChanged = (accounts) => {
      if (accounts && accounts.length > 0) {
        const addr = accounts[0];
        setWalletAddress(addr);
        setReceiver(addr);
        const existing = findUserByAddress(addr);
        if (existing) {
          setCurrentUser(existing);
          if (existing.storeName) setMerchantName(existing.storeName);
        }
      } else {
        setWalletAddress("");
      }
    };

    const handleChainChanged = (cid) => {
      if (cid) setChainId(cid);
    };

    syncAuthorizedWallet();
    window.ethereum.on("accountsChanged", handleAccountsChanged);
    window.ethereum.on("chainChanged", handleChainChanged);

    return () => {
      window.ethereum.removeListener("accountsChanged", handleAccountsChanged);
      window.ethereum.removeListener("chainChanged", handleChainChanged);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleSync = () => setLocalInvoices(getLocalInvoices());
    window.addEventListener("focus", handleSync);
    window.addEventListener("storage", handleSync);
    return () => {
      window.removeEventListener("focus", handleSync);
      window.removeEventListener("storage", handleSync);
    };
  }, []);

  const connectWallet = async () => {
    if (typeof window === "undefined" || !window.ethereum) {
      toast.error("Wallet Tidak Terdeteksi", "Pastikan ekstensi MetaMask terpasang di browser.");
      return;
    }
    try {
      const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
      if (accounts && accounts.length > 0) {
        const addr = accounts[0];
        setWalletAddress(addr);
        const cid = await window.ethereum.request({ method: "eth_chainId" });
        if (cid) setChainId(cid);

        const existing = findUserByAddress(addr);
        if (existing) {
          setCurrentUser(existing);
          setReceiver(existing.address);
          if (existing.storeName) setMerchantName(existing.storeName);
        } else if (!receiver) {
          setReceiver(addr);
        }
        toast.success("Wallet Terhubung", `${addr.slice(0, 6)}...${addr.slice(-4)}`);
      }
    } catch (err) {
      toast.error("Gagal Terhubung ke Wallet", err.message || "Periksa koneksi wallet.");
    }
  };

  const handleLogout = () => {
    logoutUser();
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("borderpay_guest_mode");
    }
    setCurrentUser(null);
    setIsGuest(false);
    setWalletAddress("");
    setEthBalance("0.000");
    setTokenBalances(EMPTY_BALANCES);
    toast.info("Logout", "Sesi telah dihentikan.");
  };

  const handleRecreateInvoice = (inv) => {
    if (inv.receiver) setReceiver(inv.receiver);
    if (inv.exactAmountOut || inv.amount) setAmount(inv.exactAmountOut || inv.amount);
    if (inv.tokenOut) setTokenOut(inv.tokenOut);
    if (inv.memo) setMemo(inv.memo);
    if (inv.merchantName) setMerchantName(inv.merchantName);
    setIssuedInvoice(null);
    setRegistrationError("");
    setActiveTab("terminal");
    toast.info("Data Invoice Dimuat", "Sesuaikan lalu daftarkan ulang di Sepolia V3.");
  };

  const isV3Configured = isV3GatewayConfigured();
  const isSepoliaNetwork =
    Boolean(walletAddress) && chainId.toLowerCase() === SEPOLIA_CHAIN_ID.toLowerCase();

  // Compute live preview quotes + pre-signature Sepolia registration gas estimate
  useEffect(() => {
    let active = true;
    const refreshDraftPreview = async () => {
      try {
        const exactOutWei = parseTokenUnitsStrict(amount);
        if (exactOutWei > parseTokenUnitsStrict("10000")) {
          if (active) setPreviewQuotes([]);
          return;
        }

        if (isV3Configured) {
          try {
            const rpc = new ethers.JsonRpcProvider(SEPOLIA_RPC_URL);
            const v3Read = new ethers.Contract(
              CONTRACT_ADDRESSES.CoinSwapPaymentV3,
              V3_GATEWAY_ABI,
              rpc
            );
            const [tokAddrs, structs] = await v3Read.previewRegistrationQuotes(
              tokenOut,
              exactOutWei
            );
            if (active) {
              const mapped = tokAddrs
                .map((addr, idx) => ({
                  tokenInAddress: addr,
                  isSameToken: addr.toLowerCase() === tokenOut.toLowerCase(),
                  principalInWei: structs[idx].principalIn.toString(),
                  platformFeeWei: structs[idx].platformFee.toString(),
                  totalDebitWei: structs[idx].totalDebit.toString(),
                  lockedRate: structs[idx].lockedRate.toString(),
                  feeRateToUsd: structs[idx].feeRateToUsd.toString(),
                  available: Boolean(structs[idx].available),
                }))
                .filter((q) => q.available);
              setPreviewQuotes(mapped);
            }
          } catch {
            // Fallback cleanly to deterministic baseline rate preview while V3 RPC unavailable
            const offline = buildAllLockedQuotes({
              tokens: TOKENS,
              tokenOutAddress: tokenOut,
              exactAmountOutWei: exactOutWei,
              rateMap: DEFAULT_MOCK_CONTRACT_RATES,
            });
            if (active) setPreviewQuotes(Object.values(offline.quotesByToken));
          }
        } else {
          const offline = buildAllLockedQuotes({
            tokens: TOKENS,
            tokenOutAddress: tokenOut,
            exactAmountOutWei: exactOutWei,
            rateMap: DEFAULT_MOCK_CONTRACT_RATES,
          });
          if (active) setPreviewQuotes(Object.values(offline.quotesByToken));
        }

        if (!isV3Configured) {
          if (active) {
            setRegistrationGasEstimate({
              status: "UNAVAILABLE",
              gasCostEth: "",
              gasUnits: "",
              reason: "Gateway V3 belum dikonfigurasi",
            });
          }
          return;
        }
        if (!walletAddress || !isSepoliaNetwork) {
          if (active) {
            setRegistrationGasEstimate({
              status: "UNAVAILABLE",
              gasCostEth: "",
              gasUnits: "",
              reason: "Hubungkan wallet Sepolia untuk estimasi gas",
            });
          }
          return;
        }
        const targetReceiver = receiver || walletAddress;
        if (!ethers.isAddress(targetReceiver)) {
          return;
        }
        if (targetReceiver.toLowerCase() !== walletAddress.toLowerCase()) {
          if (active) {
            setRegistrationGasEstimate({
              status: "UNAVAILABLE",
              gasCostEth: "",
              gasUnits: "",
              reason: "Estimasi membutuhkan wallet penerima / registrar resmi",
            });
          }
          return;
        }

        if (active) {
          setRegistrationGasEstimate((p) => ({ ...p, status: "ESTIMATING" }));
        }
        const browserProvider = new ethers.BrowserProvider(window.ethereum);
        const signer = await browserProvider.getSigner();
        const v3Signer = new ethers.Contract(
          CONTRACT_ADDRESSES.CoinSwapPaymentV3,
          V3_GATEWAY_ABI,
          signer
        );
        const feeData = await browserProvider.getFeeData();
        const gasPrice = feeData.gasPrice ?? feeData.maxFeePerGas ?? 0n;
        const dummyOrder = ethers.id(`EST-${Date.now()}`);
        const dummyDeadline = Math.floor(Date.now() / 1000) + (parseInt(expiryMinutes, 10) || 15) * 60;
        const metaRef = encodeV3OnChainMetadataRef({ memo, merchantName });

        const units = await v3Signer.registerInvoice.estimateGas(
          dummyOrder,
          targetReceiver,
          tokenOut,
          exactOutWei,
          dummyDeadline,
          metaRef
        );
        const costWei = computeGasCostWei(units, gasPrice);
        if (active) {
          setRegistrationGasEstimate({
            status: costWei > 0n ? "READY" : "UNAVAILABLE",
            gasCostEth: formatEthGasWei(costWei, 6),
            gasUnits: units.toString(),
            reason: costWei > 0n ? "" : "Estimasi gas tidak tersedia",
          });
        }
      } catch {
        if (active) {
          setPreviewQuotes([]);
          setRegistrationGasEstimate({
            status: "UNAVAILABLE",
            gasCostEth: "",
            gasUnits: "",
            reason: "Tidak dapat mengestimasi gas saat ini",
          });
        }
      }
    };

    refreshDraftPreview();
    return () => {
      active = false;
    };
  }, [
    amount,
    tokenOut,
    receiver,
    memo,
    merchantName,
    expiryMinutes,
    walletAddress,
    isSepoliaNetwork,
    isV3Configured,
  ]);

  const fetchLiveBalances = useCallback(async () => {
    if (!effectiveAddress) {
      await Promise.resolve();
      setEthBalance("0.000");
      setTokenBalances(EMPTY_BALANCES);
      return;
    }

    try {
      const useBrowserProvider =
        Boolean(walletAddress) &&
        typeof window !== "undefined" &&
        Boolean(window.ethereum) &&
        chainId.toLowerCase() === SEPOLIA_CHAIN_ID.toLowerCase();

      const provider = useBrowserProvider
        ? new ethers.BrowserProvider(window.ethereum)
        : new ethers.JsonRpcProvider(SEPOLIA_RPC_URL);

      try {
        const rawEth = await provider.getBalance(effectiveAddress);
        setEthBalance(parseFloat(ethers.formatEther(rawEth)).toFixed(3));
      } catch {
        setEthBalance("0.000");
      }

      const newBals = {};
      await Promise.all(
        TOKENS.map(async (t) => {
          try {
            const c = new ethers.Contract(t.address, ERC20_ABI, provider);
            const raw = await c.balanceOf(effectiveAddress);
            newBals[t.symbol] = parseFloat(ethers.formatUnits(raw, 18)).toLocaleString("en-US", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 3,
            });
          } catch {
            newBals[t.symbol] = "0.00";
          }
        })
      );
      setTokenBalances(newBals);
    } catch {
      // Preserve last fetched balances
    }
  }, [effectiveAddress, walletAddress, chainId]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) fetchLiveBalances();
    });
    return () => {
      cancelled = true;
    };
  }, [fetchLiveBalances]);

  const generateInvoice = async (e) => {
    if (e) e.preventDefault();
    setRegistrationError("");

    if (!isV3Configured) {
      const msg =
        "Kontrak CoinSwapPaymentV3 belum dikonfigurasi (NEXT_PUBLIC_V3_CONTRACT_ADDRESS).";
      setRegistrationError(msg);
      toast.error("Gateway V3 Belum Siap", msg);
      return;
    }

    if (!walletAddress || typeof window === "undefined" || !window.ethereum) {
      toast.error("Wallet Diperlukan", "Hubungkan MetaMask untuk mendaftarkan invoice on-chain.");
      return;
    }

    if (!isSepoliaNetwork) {
      toast.error("Jaringan Salah", "Pindahkan MetaMask ke Ethereum Sepolia Testnet.");
      return;
    }

    const targetReceiver = (receiver || walletAddress || "").trim();
    if (!ethers.isAddress(targetReceiver)) {
      toast.error("Alamat Penerima Tidak Valid", "Masukkan alamat wallet 0x yang valid.");
      return;
    }

    let exactOutWei;
    try {
      exactOutWei = parseTokenUnitsStrict(amount);
      if (exactOutWei > parseTokenUnitsStrict("10000")) {
        throw new Error("Nominal mock maksimal adalah 10,000 token.");
      }
    } catch (err) {
      setRegistrationError(err.message);
      toast.error("Nominal Tidak Valid", err.message);
      return;
    }

    setIsRegistering(true);
    try {
      const provider = new ethers.BrowserProvider(window.ethereum);
      const signer = await provider.getSigner();
      const v3Gateway = new ethers.Contract(
        CONTRACT_ADDRESSES.CoinSwapPaymentV3,
        V3_GATEWAY_ABI,
        signer
      );

      const rawOrderKey = `BP3-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
      const orderIdHash = ethers.id(rawOrderKey);
      const durationSec = Math.max(60, (parseInt(expiryMinutes, 10) || 15) * 60);
      const deadline = Math.floor(Date.now() / 1000) + durationSec;
      const metaRef = encodeV3OnChainMetadataRef({ memo, merchantName });

      toast.info("Konfirmasi Wallet", "Menunggu tanda tangan registrasi invoice di MetaMask...");
      const regTx = await v3Gateway.registerInvoice(
        orderIdHash,
        targetReceiver,
        tokenOut,
        exactOutWei,
        deadline,
        metaRef
      );

      toast.info("Transaksi Terkirim", "Menunggu konfirmasi blok Sepolia V3...");
      const receipt = await regTx.wait();
      if (receipt.status !== 1) {
        throw new Error("Transaksi registrasi invoice gagal dikonfirmasi di blockchain.");
      }

      const [invData, quotesTuple] = await Promise.all([
        v3Gateway.getInvoice(orderIdHash),
        v3Gateway.getLockedQuotesForInvoice(orderIdHash),
      ]);

      const [tokAddrs, quoteStructs] = quotesTuple;
      const lockedQuotesMap = {};
      const supportedTokens = [];
      for (let i = 0; i < tokAddrs.length; i++) {
        const lower = tokAddrs[i].toLowerCase();
        lockedQuotesMap[lower] = {
          tokenInAddress: tokAddrs[i],
          isSameToken: lower === tokenOut.toLowerCase(),
          principalInWei: quoteStructs[i].principalIn.toString(),
          platformFeeWei: quoteStructs[i].platformFee.toString(),
          totalDebitWei: quoteStructs[i].totalDebit.toString(),
          lockedRate: quoteStructs[i].lockedRate.toString(),
          feeRateToUsd: quoteStructs[i].feeRateToUsd.toString(),
          available: Boolean(quoteStructs[i].available),
        };
        if (quoteStructs[i].available) supportedTokens.push(tokAddrs[i]);
      }

      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const fullLink = buildBorderPayV3PaymentLink({
        origin,
        orderId: orderIdHash,
        chainId: SEPOLIA_CHAIN_ID_DECIMAL,
        contractAddress: CONTRACT_ADDRESSES.CoinSwapPaymentV3,
        merchantName,
      });

      const selTok = findTokenByAddress(tokenOut);
      const digest = buildV3MetadataDigest({
        orderId: orderIdHash,
        chainId: SEPOLIA_CHAIN_ID_DECIMAL,
        contractAddress: CONTRACT_ADDRESSES.CoinSwapPaymentV3,
        receiver: invData.receiver,
        tokenOut: invData.tokenOut,
        exactAmountOutWei: invData.exactAmountOut.toString(),
        deadline: Number(invData.deadline),
        feePolicyVersion: FEE_POLICY_VERSION,
        memo,
        merchantName,
      });

      const formattedExactOut = formatWeiAmount(invData.exactAmountOut, {
        maxFractionDigits: 6,
        minFractionDigits: 2,
        groupThousands: false,
      });

      const snapshot = buildImmutableInvoiceSnapshot({
        version: 3,
        orderId: orderIdHash,
        chainId: SEPOLIA_CHAIN_ID_DECIMAL,
        contractAddress: CONTRACT_ADDRESSES.CoinSwapPaymentV3,
        receiver: invData.receiver,
        tokenOut: invData.tokenOut,
        tokenOutSymbol: selTok.symbol,
        exactAmountOut: formattedExactOut,
        exactAmountOutWei: invData.exactAmountOut.toString(),
        createdAt: Number(invData.createdAt),
        deadline: Number(invData.deadline),
        feePolicyVersion: FEE_POLICY_VERSION,
        memo: memo || "Pembayaran BorderPay V3",
        merchantName: merchantName || currentUser?.storeName || "",
        supportedInputTokens: supportedTokens,
        lockedQuotes: lockedQuotesMap,
        integrityDigest: digest,
        registrationTxHash: receipt.hash,
        blockNumber: receipt.blockNumber,
        status: "ACTIVE",
        link: fullLink,
      });

      setIssuedInvoice(snapshot);
      setTimeRemaining(Math.max(0, Number(invData.deadline) - Math.floor(Date.now() / 1000)));
      saveLocalInvoice(snapshot);
      refreshLocalInvoices();
      toast.success("Invoice V3 Terkunci!", `${formattedExactOut} ${selTok.symbol} terdaftar di Sepolia.`);
    } catch (err) {
      const msg =
        err.reason ||
        err.shortMessage ||
        err.message ||
        "Gagal mendaftarkan invoice ke CoinSwapPaymentV3.";
      setRegistrationError(msg);
      toast.error("Registrasi Invoice Gagal", msg);
    } finally {
      setIsRegistering(false);
    }
  };

  const issuedDeadline = issuedInvoice?.deadline || 0;
  useEffect(() => {
    if (!issuedDeadline) return;
    const interval = setInterval(() => {
      const now = Math.floor(Date.now() / 1000);
      const diff = issuedDeadline - now;
      if (diff <= 0) {
        setTimeRemaining(0);
        clearInterval(interval);
      } else {
        setTimeRemaining(diff);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [issuedDeadline]);

  const fetchOnChainHistory = useCallback(async () => {
    await Promise.resolve();
    setIsLoadingHistory(true);
    setHistoryError("");
    try {
      const provider = new ethers.JsonRpcProvider(SEPOLIA_RPC_URL);
      const currentBlock = await provider.getBlockNumber();
      const fromBlock = Math.max(0, currentBlock - 45000);

      const v2Contract = new ethers.Contract(CONTRACT_ADDRESSES.CoinSwapPayment, SWAP_ABI, provider);
      const queries = [v2Contract.queryFilter("PaymentProcessed", fromBlock, currentBlock)];

      let v3Contract = null;
      if (isV3GatewayConfigured()) {
        v3Contract = new ethers.Contract(
          CONTRACT_ADDRESSES.CoinSwapPaymentV3,
          V3_GATEWAY_ABI,
          provider
        );
        queries.push(v3Contract.queryFilter("InvoiceSettled", fromBlock, currentBlock));
      }

      const [v2Result, v3Result] = await Promise.allSettled(queries);
      const v2Events = v2Result?.status === "fulfilled" ? v2Result.value : [];
      const v3Events = v3Result?.status === "fulfilled" ? v3Result.value : [];

      const allRaw = [
        ...v3Events.map((ev) => ({ ev, kind: "V3" })),
        ...v2Events.map((ev) => ({ ev, kind: "V2" })),
      ].sort((a, b) => Number(b.ev.blockNumber) - Number(a.ev.blockNumber));

      if (allRaw.length > 0) {
        const blockTimestampMap = {};
        const uniqueBlocks = [...new Set(allRaw.slice(0, 25).map((entry) => entry.ev.blockNumber))];
        await Promise.allSettled(
          uniqueBlocks.map(async (blkNum) => {
            const blk = await provider.getBlock(blkNum);
            if (blk?.timestamp) {
              blockTimestampMap[blkNum] = Number(blk.timestamp) * 1000;
            }
          })
        );

        const formatted = allRaw.map(({ ev, kind }) => {
          const isV3 = kind === "V3";
          const tInAddr = ev.args.tokenIn;
          const tOutAddr = ev.args.tokenOut;
          const tIn = findTokenByAddress(tInAddr)?.symbol || "TOKEN";
          const tOut = findTokenByAddress(tOutAddr)?.symbol || "TOKEN";
          const isSwap = tIn !== tOut;
          const tsMs = isV3 && ev.args.timestamp
            ? Number(ev.args.timestamp) * 1000
            : blockTimestampMap[ev.blockNumber] || 0;

          const amountInWei = isV3 ? ev.args.totalDebit : ev.args.amountIn;
          const amountOutWei = isV3 ? ev.args.exactAmountOut : ev.args.amountOut;
          const principalWei = isV3 ? ev.args.principalIn : ev.args.amountIn;
          const feeWei = isV3 ? ev.args.platformFee : 0n;

          return {
            id: `${ev.transactionHash}-${ev.index ?? 0}`,
            version: isV3 ? 3 : 2,
            protocolVersion: isV3 ? "V3" : "V2",
            contractAddress: isV3
              ? CONTRACT_ADDRESSES.CoinSwapPaymentV3
              : CONTRACT_ADDRESSES.CoinSwapPayment,
            timestamp: tsMs,
            time: tsMs ? formatRelativeTimeId(tsMs) : `Blok #${ev.blockNumber}`,
            type: isSwap ? "Swap" : "Transfer",
            txHash: ev.transactionHash,
            orderId: ev.args.orderId,
            sender: isV3 ? ev.args.payer : ev.args.sender,
            receiver: ev.args.receiver,
            tokenInAddress: tInAddr,
            tokenOutAddress: tOutAddr,
            tokenInSymbol: tIn,
            tokenOutSymbol: tOut,
            pair: isSwap ? `${tIn}/${tOut}` : tIn,
            principalIn: isV3 ? formatWeiAmount(principalWei, { maxFractionDigits: 4 }) : "",
            platformFeeWei: isV3 ? feeWei.toString() : "0",
            platformFeeFormatted: isV3
              ? formatWeiAmount(feeWei, { maxFractionDigits: 6 })
              : "",
            platformFee: isV3 ? formatWeiAmount(feeWei, { maxFractionDigits: 6 }) : "",
            feePolicyVersion: isV3 ? FEE_POLICY_VERSION : "",
            amountIn: formatWeiAmount(amountInWei, { maxFractionDigits: 4 }),
            amountOut: formatWeiAmount(amountOutWei, { maxFractionDigits: 4 }),
            blockNumber: ev.blockNumber,
          };
        });
        setHistory(formatted);
      } else {
        setHistory([]);
      }
    } catch {
      setHistoryError("Tidak dapat memuat log transaksi dari RPC Sepolia saat ini.");
    } finally {
      setIsLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) fetchOnChainHistory();
    });
    return () => {
      cancelled = true;
    };
  }, [fetchOnChainHistory]);

  const formatTimer = (seconds) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  };

  const copyPaymentLink = () => {
    if (!issuedInvoice?.link) return;
    navigator.clipboard.writeText(issuedInvoice.link);
    setCopiedLink(true);
    toast.info("Link Tersalin", "Link invoice terkunci V3 disalin ke clipboard.");
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const downloadQrCode = () => {
    if (!issuedInvoice) {
      toast.error("QR Belum Terdaftar", "Daftarkan invoice di Sepolia V3 terlebih dahulu.");
      return;
    }
    const svg = document.getElementById("borderpay-qr-code");
    if (!svg) return;
    const svgData = new XMLSerializer().serializeToString(svg);
    const svgBlob = new Blob([svgData], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    const img = new Image();
    img.onload = () => {
      const qrSize = 360;
      canvas.width = qrSize + 80;
      canvas.height = qrSize + 170;

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.strokeStyle = "#1951FC";
      ctx.lineWidth = 3;
      ctx.strokeRect(12, 12, canvas.width - 24, canvas.height - 24);

      ctx.fillStyle = "#0B192C";
      ctx.font = "bold 20px sans-serif";
      ctx.fillText("BorderPay V3 Locked QR Invoice", 40, 52);

      const snapshotTok = findTokenByAddress(issuedInvoice.tokenOut);
      ctx.fillStyle = "#1951FC";
      ctx.font = "bold 15px sans-serif";
      ctx.fillText(
        `Total Bersih: ${issuedInvoice.exactAmountOut} ${snapshotTok.symbol} (${snapshotTok.displayAlias})`,
        40,
        78
      );

      ctx.fillStyle = "#475569";
      ctx.font = "12px monospace";
      ctx.fillText(`Order: ${issuedInvoice.orderId.slice(0, 18)}...`, 40, 98);

      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 40, 114, qrSize, qrSize);
      URL.revokeObjectURL(url);

      const pngFile = canvas.toDataURL("image/png");
      const downloadLink = document.createElement("a");
      downloadLink.download = `BorderPay-V3-QR-${issuedInvoice.orderId.slice(0, 10)}.png`;
      downloadLink.href = pngFile;
      downloadLink.click();
      toast.success("QR Terkunci Diunduh", "Gambar PNG membaca snapshot invoice yang terdaftar.");
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      toast.error("Gagal Mengunduh", "Tidak dapat merender gambar QR.");
    };
    img.src = url;
  };

  const exportLedgerCsv = () => {
    if (history.length === 0) {
      toast.warning("Tidak Ada Data", "Tidak ada catatan untuk diekspor.");
      return;
    }
    const headers = [
      "Protocol Version",
      "Tx Hash",
      "Order ID",
      "Block Number",
      "Sender",
      "Receiver",
      "Token In",
      "Amount Paid (Total)",
      "Platform Fee",
      "Token Out",
      "Amount Delivered",
    ];
    const rows = history.map((item) => [
      item.protocolVersion || "V2",
      `"${item.txHash}"`,
      `"${item.orderId || ""}"`,
      item.blockNumber || "",
      `"${item.sender || ""}"`,
      `"${item.receiver || ""}"`,
      item.tokenInSymbol,
      item.amountIn,
      item.platformFeeFormatted || "0",
      item.tokenOutSymbol,
      item.amountOut,
    ]);

    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "BorderPay-Ledger.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("CSV Diunduh", `${history.length} transaksi diekspor.`);
  };

  if (isLoaded && !currentUser && !isGuest) {
    return (
      <AuthLandingView
        walletAddress={walletAddress}
        onConnectWallet={connectWallet}
        onAuthSuccess={(user) => {
          setCurrentUser(user);
          if (user) {
            setReceiver(user.address);
            if (user.storeName) setMerchantName(user.storeName);
            if (user.preferredCurrency) {
              const found = findTokenBySymbol(user.preferredCurrency);
              if (found) setTokenOut(found.address);
            }
            toast.success("Login Berhasil", `Selamat datang, ${user.storeName || user.name}!`);
          }
        }}
        onContinueAsGuest={() => {
          setIsGuest(true);
          toast.info("Mode Eksplorasi", "Melanjutkan sebagai tamu ke Overview Panel");
        }}
      />
    );
  }

  const isOceanHero =
    activeTab === "overview" ||
    activeTab === "dashboard" ||
    activeTab === "terminal" ||
    activeTab === "create" ||
    activeTab === "settings";

  return (
    <div className="min-h-screen text-[#0B192C] flex flex-col relative selection:bg-blue-600 selection:text-white">
      <OceanBackdrop variant={isOceanHero ? "ocean" : "light"} />

      <TopNavbar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        isOceanHeader={isOceanHero}
        walletAddress={walletAddress}
        effectiveAddress={effectiveAddress}
        onConnectWallet={connectWallet}
        onDisconnectWallet={handleLogout}
        currentUser={currentUser}
        history={history}
        localInvoices={localInvoices}
        onOpenScanner={() => setIsScannerOpen(true)}
        onOpenHistory={() => setIsHistoryOpen(true)}
        onOpenAssetModal={() => setIsAssetModalOpen(true)}
        onOpenAuthModal={() => setIsAuthModalOpen(true)}
        onOpenGuide={() => setIsGuideOpen(true)}
      />

      <main className="flex-1 max-w-[1560px] w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 overflow-x-clip">
        <div key={activeTab} className="animate-view-enter">
          {activeTab === "terminal" || activeTab === "create" ? (
            <CreateQrView
              receiver={receiver}
              setReceiver={setReceiver}
              amount={amount}
              setAmount={setAmount}
              tokenOut={tokenOut}
              setTokenOut={setTokenOut}
              memo={memo}
              setMemo={setMemo}
              expiryMinutes={expiryMinutes}
              setExpiryMinutes={setExpiryMinutes}
              merchantName={merchantName}
              setMerchantName={setMerchantName}
              onGenerate={generateInvoice}
              walletAddress={effectiveAddress}
              isSepoliaNetwork={isSepoliaNetwork}
              isV3Configured={isV3Configured}
              isRegistering={isRegistering}
              registrationError={registrationError}
              registrationGasEstimate={registrationGasEstimate}
              previewQuotes={previewQuotes}
              issuedInvoice={issuedInvoice}
              timeRemaining={timeRemaining}
              formatTimer={formatTimer}
              downloadQrCode={downloadQrCode}
              copyPaymentLink={copyPaymentLink}
              copiedLink={copiedLink}
            />
          ) : activeTab === "rates" ? (
            <LiveRatesCard />
          ) : activeTab === "ledger" ? (
            <LedgerView
              history={history}
              isLoading={isLoadingHistory}
              historyError={historyError}
              walletAddress={effectiveAddress}
              onRefresh={fetchOnChainHistory}
              onExportCsv={exportLedgerCsv}
              onOpenReceipt={(tx) => setSelectedTx(tx)}
            />
          ) : activeTab === "settings" ? (
            <SettingsView
              currentUser={currentUser}
              walletAddress={walletAddress}
              onDefaultTokenChange={(sym) => {
                const found = findTokenBySymbol(sym);
                if (found) setTokenOut(found.address);
              }}
              onUserUpdated={(user) => {
                setCurrentUser(user);
                if (user?.storeName) setMerchantName(user.storeName);
              }}
            />
          ) : (
            <OverviewView
              walletAddress={walletAddress}
              effectiveAddress={effectiveAddress}
              currentUser={currentUser}
              tokenBalances={tokenBalances}
              ethBalance={ethBalance}
              history={history}
              localInvoices={localInvoices}
              isLoadingHistory={isLoadingHistory}
              historyError={historyError}
              onRefreshActivity={() => {
                fetchLiveBalances();
                fetchOnChainHistory();
                refreshLocalInvoices();
              }}
              onConnectWallet={connectWallet}
              onSelectTab={setActiveTab}
              onOpenScanner={() => setIsScannerOpen(true)}
              onOpenAssetModal={() => setIsAssetModalOpen(true)}
              onOpenHistory={() => setIsHistoryOpen(true)}
              onOpenGuide={() => setIsGuideOpen(true)}
              onOpenReceipt={(tx) => setSelectedTx(tx)}
              onQuickCreateInvoice={(sym) => {
                const found = findTokenBySymbol(sym);
                if (found) setTokenOut(found.address);
                setActiveTab("terminal");
              }}
            />
          )}
        </div>
      </main>

      <TokenBalancesModal
        isOpen={isAssetModalOpen}
        onClose={() => setIsAssetModalOpen(false)}
        walletAddress={walletAddress}
        currentUser={currentUser}
      />

      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        walletAddress={walletAddress}
        onConnectWallet={connectWallet}
        currentUser={currentUser}
        onAuthSuccess={(user) => {
          setCurrentUser(user);
          if (user) {
            setReceiver(user.address);
            if (user.storeName) setMerchantName(user.storeName);
          } else {
            setIsGuest(false);
          }
        }}
      />

      <QrScannerModal isOpen={isScannerOpen} onClose={() => setIsScannerOpen(false)} />
      <InvoiceHistoryModal
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        onRecreateInvoice={handleRecreateInvoice}
        history={history}
        onInvoicesChanged={refreshLocalInvoices}
      />
      <OnboardingGuideModal isOpen={isGuideOpen} onClose={() => setIsGuideOpen(false)} />

      <TransactionReceiptModal
        isOpen={!!selectedTx}
        onClose={() => setSelectedTx(null)}
        tx={selectedTx}
      />
    </div>
  );
}