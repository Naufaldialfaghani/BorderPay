import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ethers } from "ethers";
import { CONTRACT_ADDRESSES, TOKENS, findTokenBySymbol } from "../constants/contracts.js";
import {
  FEE_POLICY_VERSION,
  RATE_PRECISION,
  SAME_TOKEN_FEE_USD_WEI,
  CROSS_TOKEN_FEE_USD_WEI,
  DEFAULT_MOCK_CONTRACT_RATES,
  BUSINESS_PROJECTION_REFERENCE,
  ceilDivBigInt,
  calculatePlatformFeeWei,
  computeLockedQuoteForToken,
  buildAllLockedQuotes,
  encodeLockedQuotesParam,
  decodeLockedQuotesParam,
  formatWeiAmount,
  computeGasCostWei,
  formatEthGasWei,
  computeHypotheticalBusinessProjections,
} from "../lib/feePolicy.js";
import {
  computeInvoiceChecksum,
  verifyInvoiceIntegrity,
  buildV3MetadataDigest,
  encodeV3OnChainMetadataRef,
  decodeV3OnChainMetadataRef,
} from "../lib/invoiceIntegrity.js";
import {
  buildSessionInvoiceCacheKey,
  buildImmutableInvoiceSnapshot,
} from "../lib/invoiceStore.js";
import {
  isTxForAddress,
  summarizeInvoices,
  buildActivityBuckets,
  buildLiveNotifications,
  parseBorderPayPaymentLink,
  buildBorderPayV3PaymentLink,
  buildLockedSnapshotPaymentLink,
  aggregatePlatformFeesByToken,
} from "../lib/activityUtils.js";

describe("BorderPay Frontend Logic, Locked Invoice & Fixed Fee Suite", () => {
  const sampleInvoice = {
    orderId: ethers.id("BP-TEST-ORDER-12345"),
    receiver: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    tokenOut: CONTRACT_ADDRESSES.mUSD,
    amount: "25.5",
    deadline: 1893456000,
  };

  describe("1. Token Architecture Mapping Verification", () => {
    it("Should resolve both contract symbols and explicit mock aliases cleanly", () => {
      assert.equal(findTokenBySymbol("mUSD")?.symbol, "mUSD");
      assert.equal(findTokenBySymbol("USDC")?.symbol, "mUSD");
      assert.equal(findTokenBySymbol("USDC Mock")?.symbol, "mUSD");

      assert.equal(findTokenBySymbol("mEUR")?.symbol, "mEUR");
      assert.equal(findTokenBySymbol("ETH Mock")?.symbol, "mEUR");
      assert.equal(findTokenBySymbol("mEUR")?.isMockGasWarning, true);

      assert.equal(findTokenBySymbol("mJPY")?.symbol, "mJPY");
      assert.equal(findTokenBySymbol("LINK Mock")?.symbol, "mJPY");
    });
  });

  describe("2. Fixed Fee Policy v1 & Ceiling Integer Arithmetic", () => {
    it("Should enforce 0.05 mUSD transfer and 0.10 mUSD swap fee for mUSD input", () => {
      const sameFee = calculatePlatformFeeWei({
        tokenInAddress: CONTRACT_ADDRESSES.mUSD,
        tokenOutAddress: CONTRACT_ADDRESSES.mUSD,
        rateInToUsd: RATE_PRECISION,
      });
      assert.equal(sameFee.isSameToken, true);
      assert.equal(sameFee.platformFeeWei, SAME_TOKEN_FEE_USD_WEI);
      assert.equal(formatWeiAmount(sameFee.platformFeeWei), "0.05");

      const swapFee = calculatePlatformFeeWei({
        tokenInAddress: CONTRACT_ADDRESSES.mUSD,
        tokenOutAddress: CONTRACT_ADDRESSES.mEUR,
        rateInToUsd: RATE_PRECISION,
      });
      assert.equal(swapFee.isSameToken, false);
      assert.equal(swapFee.platformFeeWei, CROSS_TOKEN_FEE_USD_WEI);
      assert.equal(formatWeiAmount(swapFee.platformFeeWei), "0.10");
    });

    it("Should convert fixed mUSD fees into mEUR and mJPY with integer ceiling rounding", () => {
      const rateMeurToUsd = DEFAULT_MOCK_CONTRACT_RATES[`${CONTRACT_ADDRESSES.mEUR.toLowerCase()}->${CONTRACT_ADDRESSES.mUSD.toLowerCase()}`];
      const rateMjpyToUsd = DEFAULT_MOCK_CONTRACT_RATES[`${CONTRACT_ADDRESSES.mJPY.toLowerCase()}->${CONTRACT_ADDRESSES.mUSD.toLowerCase()}`];

      const eurSwapFee = calculatePlatformFeeWei({
        tokenInAddress: CONTRACT_ADDRESSES.mEUR,
        tokenOutAddress: CONTRACT_ADDRESSES.mUSD,
        rateInToUsd: rateMeurToUsd,
      });
      const expectedEurWei = ceilDivBigInt(CROSS_TOKEN_FEE_USD_WEI * RATE_PRECISION, rateMeurToUsd);
      assert.equal(eurSwapFee.platformFeeWei, expectedEurWei);
      assert.equal(eurSwapFee.platformFeeWei * rateMeurToUsd >= CROSS_TOKEN_FEE_USD_WEI * RATE_PRECISION, true);

      const jpySwapFee = calculatePlatformFeeWei({
        tokenInAddress: CONTRACT_ADDRESSES.mJPY,
        tokenOutAddress: CONTRACT_ADDRESSES.mUSD,
        rateInToUsd: rateMjpyToUsd,
      });
      const expectedJpyWei = ceilDivBigInt(CROSS_TOKEN_FEE_USD_WEI * RATE_PRECISION, rateMjpyToUsd);
      assert.equal(jpySwapFee.platformFeeWei, expectedJpyWei);
      assert.equal(jpySwapFee.platformFeeWei * rateMjpyToUsd >= CROSS_TOKEN_FEE_USD_WEI * RATE_PRECISION, true);
    });

    it("Should build immutable all-token locked quotes unaffected by subsequent rate edits", () => {
      const exactAmountOutWei = ethers.parseUnits("100", 18);
      const mutableRates = { ...DEFAULT_MOCK_CONTRACT_RATES };

      const built = buildAllLockedQuotes({
        tokens: TOKENS,
        tokenOutAddress: CONTRACT_ADDRESSES.mUSD,
        exactAmountOutWei,
        rateMap: mutableRates,
      });

      const snapshot = buildImmutableInvoiceSnapshot({
        version: 3,
        orderId: sampleInvoice.orderId,
        chainId: 11155111,
        contractAddress: "0x1111111111111111111111111111111111111111",
        receiver: sampleInvoice.receiver,
        tokenOut: CONTRACT_ADDRESSES.mUSD,
        tokenOutSymbol: "mUSD",
        exactAmountOut: "100.00",
        exactAmountOutWei: exactAmountOutWei.toString(),
        createdAt: 1700000000,
        deadline: 1700000900,
        feePolicyVersion: FEE_POLICY_VERSION,
        memo: "Espresso",
        merchantName: "Kopi Nusantara",
        supportedInputTokens: built.supportedInputTokens,
        lockedQuotes: built.quotesByToken,
      });

      const initialEurTotal = snapshot.lockedQuotes[CONTRACT_ADDRESSES.mEUR.toLowerCase()].totalDebitWei;

      // Mutate external rates afterward; snapshot quote remains permanently frozen
      mutableRates[`${CONTRACT_ADDRESSES.mEUR.toLowerCase()}->${CONTRACT_ADDRESSES.mUSD.toLowerCase()}`] = 5000n;
      const quoteAfterMutation = computeLockedQuoteForToken({
        tokenInAddress: CONTRACT_ADDRESSES.mEUR,
        tokenOutAddress: CONTRACT_ADDRESSES.mUSD,
        exactAmountOutWei,
        rateInToOut: mutableRates[`${CONTRACT_ADDRESSES.mEUR.toLowerCase()}->${CONTRACT_ADDRESSES.mUSD.toLowerCase()}`],
        rateInToUsd: mutableRates[`${CONTRACT_ADDRESSES.mEUR.toLowerCase()}->${CONTRACT_ADDRESSES.mUSD.toLowerCase()}`],
      });

      assert.notEqual(snapshot.lockedQuotes[CONTRACT_ADDRESSES.mEUR.toLowerCase()].totalDebitWei, quoteAfterMutation.totalDebitWei);
      assert.equal(snapshot.lockedQuotes[CONTRACT_ADDRESSES.mEUR.toLowerCase()].totalDebitWei, initialEurTotal);
    });
  });

  describe("3. Invoice Integrity, Locked Quote Encoding & Session Cache Keys", () => {
    it("Should generate and verify deterministic URL checksums including locked quotes", () => {
      const exactOut = ethers.parseUnits("25.5", 18);
      const built = buildAllLockedQuotes({
        tokens: TOKENS,
        tokenOutAddress: CONTRACT_ADDRESSES.mUSD,
        exactAmountOutWei: exactOut,
        rateMap: DEFAULT_MOCK_CONTRACT_RATES,
      });
      const lq = encodeLockedQuotesParam(built.quotesByToken, CONTRACT_ADDRESSES.mUSD);
      const decoded = decodeLockedQuotesParam(lq, CONTRACT_ADDRESSES.mUSD);
      assert.equal(
        decoded[CONTRACT_ADDRESSES.mEUR.toLowerCase()]?.totalDebitWei,
        built.quotesByToken[CONTRACT_ADDRESSES.mEUR.toLowerCase()]?.totalDebitWei
      );

      const checksum = computeInvoiceChecksum({ ...sampleInvoice, lq });
      assert.equal(checksum.length, 16);

      const valid = verifyInvoiceIntegrity({ ...sampleInvoice, lq, checksum });
      assert.equal(valid.status, "VERIFIED");
      assert.equal(valid.isPublicChecksumOnly, true);
      assert.doesNotMatch(valid.message, /tanda tangan digital merchant valid/i);

      const tamperedLq = verifyInvoiceIntegrity({
        ...sampleInvoice,
        lq: lq.replace(":50000000000000000:", ":1:"),
        checksum,
      });
      assert.equal(tamperedLq.isTampered, true);

      const tamperedAmt = verifyInvoiceIntegrity({ ...sampleInvoice, amount: "999", lq, checksum });
      assert.equal(tamperedAmt.isTampered, true);

      const tamperedRecv = verifyInvoiceIntegrity({
        ...sampleInvoice,
        receiver: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
        lq,
        checksum,
      });
      assert.equal(tamperedRecv.isTampered, true);

      const unverified = verifyInvoiceIntegrity({ ...sampleInvoice, lq, checksum: "" });
      assert.equal(unverified.status, "UNVERIFIED");
    });

    it("Should encode/decode compact V3 metadata refs and compute deterministic digests", () => {
      const encoded = encodeV3OnChainMetadataRef({
        merchantName: "Toko Kopi",
        memo: "Order #42",
      });
      const decoded = decodeV3OnChainMetadataRef(encoded);
      assert.equal(decoded.merchantName, "Toko Kopi");
      assert.equal(decoded.memo, "Order #42");

      const d1 = buildV3MetadataDigest({
        orderId: sampleInvoice.orderId,
        chainId: 11155111,
        contractAddress: "0x1111111111111111111111111111111111111111",
        receiver: sampleInvoice.receiver,
        tokenOut: CONTRACT_ADDRESSES.mUSD,
        exactAmountOutWei: "100000000000000000000",
        deadline: 1893456000,
        memo: "Order #42",
        merchantName: "Toko Kopi",
      });
      const d2 = buildV3MetadataDigest({
        orderId: sampleInvoice.orderId,
        chainId: 11155111,
        contractAddress: "0x1111111111111111111111111111111111111111",
        receiver: sampleInvoice.receiver,
        tokenOut: CONTRACT_ADDRESSES.mUSD,
        exactAmountOutWei: "100000000000000000001",
        deadline: 1893456000,
        memo: "Order #42",
        merchantName: "Toko Kopi",
      });
      assert.notEqual(d1, d2);
    });

    it("Should isolate session cache keys across chainId, contract address, and orderId", () => {
      const k1 = buildSessionInvoiceCacheKey(11155111, "0xAAAA", "0xORDER1");
      const k2 = buildSessionInvoiceCacheKey(11155111, "0xBBBB", "0xORDER1");
      assert.notEqual(k1, k2);
      assert.ok(k1.startsWith("bp_inv_cache_11155111_0xaaaa_0xorder1"));
    });
  });

  describe("4. Compact V3 & Legacy QR Link Validation", () => {
    it("Should build and parse compact V3 cross-device routing links cleanly", () => {
      const v3Gateway = "0x1111111111111111111111111111111111111111";
      const link = buildBorderPayV3PaymentLink({
        origin: "https://borderpay.vercel.app",
        orderId: sampleInvoice.orderId,
        chainId: 11155111,
        contractAddress: v3Gateway,
        merchantName: "Kafe Sepolia",
      });

      const parsedPath = parseBorderPayPaymentLink(link, "http://localhost:3000");
      assert.ok(parsedPath.startsWith("/pay?v=3"));
      assert.match(parsedPath, new RegExp(sampleInvoice.orderId));

      // Reject tampered or incomplete dedicated contract links
      assert.throws(
        () =>
          parseBorderPayPaymentLink(
            `https://borderpay.vercel.app/pay?v=3&chainId=11155111&contract=${v3Gateway}&orderId=short`,
            "http://localhost:3000"
          ),
        /Order ID invoice pada QR tidak valid/
      );
      assert.throws(
        () =>
          parseBorderPayPaymentLink(
            `https://borderpay.vercel.app/pay?v=3&chainId=11155111&contract=0xbad&orderId=${sampleInvoice.orderId}`,
            "http://localhost:3000"
          ),
        /Alamat gateway pada QR/
      );
    });

    it("Should build locked snapshot payment URLs and block draft /preview strings", () => {
      const snapLink = buildLockedSnapshotPaymentLink({
        origin: "https://borderpay.vercel.app",
        orderId: sampleInvoice.orderId,
        chainId: 11155111,
        contractAddress: CONTRACT_ADDRESSES.CoinSwapPayment,
        receiver: sampleInvoice.receiver,
        tokenOut: CONTRACT_ADDRESSES.mUSD,
        amount: "25.50",
        deadline: sampleInvoice.deadline,
        lq: "mUSD:25500000000000000000:50000000000000000:10000",
        checksum: "abcdef0123456789",
      });
      const parsed = parseBorderPayPaymentLink(snapLink, "http://localhost:3000");
      assert.ok(parsed.startsWith("/pay?orderId="));
      assert.ok(parsed.includes("lq="));

      assert.throws(() => parseBorderPayPaymentLink("https://borderpay.finance/preview"), /QR belum diterbitkan/);
      assert.throws(() => parseBorderPayPaymentLink("https://example.com/other"), /bukan halaman pembayaran/);
    });
  });

  describe("5. Gas Fee Separation, Per-Token Fee Totals & Financial Projections", () => {
    it("Should calculate actual blockchain gas cost in wei separately from token settlement", () => {
      const gasCostWei = computeGasCostWei(145000n, 2_000_000_000n); // 2 gwei
      assert.equal(gasCostWei, 290_000_000_000_000n); // 0.00029 ETH
      assert.equal(formatEthGasWei(gasCostWei, 6), "0.00029");
    });

    it("Should aggregate V3 simulated fees strictly per token without cross-currency addition", () => {
      const history = [
        {
          version: 3,
          protocolVersion: "V3",
          tokenInAddress: CONTRACT_ADDRESSES.mUSD,
          tokenInSymbol: "mUSD",
          platformFeeWei: ethers.parseUnits("0.05", 18).toString(),
        },
        {
          version: 3,
          protocolVersion: "V3",
          tokenInAddress: CONTRACT_ADDRESSES.mUSD,
          tokenInSymbol: "mUSD",
          platformFeeWei: ethers.parseUnits("0.10", 18).toString(),
        },
        {
          version: 3,
          protocolVersion: "V3",
          tokenInAddress: CONTRACT_ADDRESSES.mEUR,
          tokenInSymbol: "mEUR",
          platformFeeWei: "91996320147194114",
        },
        {
          version: 2,
          protocolVersion: "V2",
          tokenInAddress: CONTRACT_ADDRESSES.mJPY,
          tokenInSymbol: "mJPY",
          platformFeeWei: "0",
        },
      ];

      const agg = aggregatePlatformFeesByToken(history);
      assert.equal(agg.v3SettledCount, 3);
      assert.equal(agg.legacyV2Count, 1);
      assert.equal(agg.byToken.mUSD.formatted, "0.15");
      assert.equal(agg.byToken.mUSD.txCount, 2);
      assert.equal(agg.byToken.mEUR.txCount, 1);
      assert.equal(agg.byToken.mJPY.formatted, "0.00");
    });

    it("Should match hypothetical 3-year business projection schedule from academic model", () => {
      const rows = computeHypotheticalBusinessProjections(BUSINESS_PROJECTION_REFERENCE);
      assert.equal(rows.length, 3);

      // Year 1: 1000 tx (700 same @ 0.05 = 35, 300 swap @ 0.10 = 30 -> 65 USDC/mo)
      assert.equal(rows[0].monthlyTx, 1000);
      assert.ok(Math.abs(rows[0].grossRevenueUsdMonthly - 65) < 1e-9);
      assert.equal(rows[0].variableCostIdrMonthly, 50_000);
      assert.equal(rows[0].fixedCostIdrMonthly, 3_000_000);
      assert.ok(rows[0].netOperatingIdrMonthly < 0);

      // Year 2: 3000 tx -> 195 USDC/mo
      assert.equal(rows[1].monthlyTx, 3000);
      assert.ok(Math.abs(rows[1].grossRevenueUsdMonthly - 195) < 1e-9);
      assert.equal(rows[1].fixedCostIdrMonthly, 4_000_000);

      // Year 3: 5000 tx -> 325 USDC/mo = Rp 5,963,022 > Rp 5,250,000 cost -> profitable!
      assert.equal(rows[2].monthlyTx, 5000);
      assert.ok(Math.abs(rows[2].grossRevenueUsdMonthly - 325) < 1e-9);
      assert.equal(rows[2].variableCostIdrMonthly, 250_000);
      assert.equal(rows[2].fixedCostIdrMonthly, 5_000_000);
      assert.ok(rows[2].netOperatingIdrMonthly > 0);
    });

    it("Should reconcile local DB invoices and build real activity series cleanly", () => {
      const nowSec = 1_700_001_000;
      const alice = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
      const summary = summarizeInvoices(
        [
          { orderId: "0xORDER1", deadline: nowSec + 900, amount: "25", tokenOutSymbol: "mUSD", createdAt: nowSec - 60 },
          { orderId: "0xORDER2", deadline: nowSec - 100, amount: "10", tokenOutSymbol: "mEUR", createdAt: nowSec - 900 },
        ],
        [{ orderId: "0xorder1", txHash: "0xhash1", sender: alice, receiver: sampleInvoice.receiver, type: "Swap", timestamp: nowSec * 1000 }],
        nowSec
      );
      assert.equal(summary.paidCount, 1);
      assert.equal(summary.expiredCount, 1);
      assert.equal(isTxForAddress({ sender: alice, receiver: sampleInvoice.receiver }, alice), true);

      const empty = buildActivityBuckets({ history: [], filter: "7d", nowMs: nowSec * 1000 });
      assert.equal(empty.total, 0);

      const notifs = buildLiveNotifications({ walletAddress: alice });
      assert.equal(notifs.length, 1);
    });
  });
});
