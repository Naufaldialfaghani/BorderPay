# BorderPay — Fixed Transaction Fee Business Model, Locked QR Quotes & Sepolia Guide

**Branch:** `feat/locked-invoice-fixed-fee`  
**Network:** Ethereum Sepolia Testnet (`11155111` / `0xaa36a7`)  
**Scope:** Academic Non-Commercial Web3 POS Prototype (Mock ERC-20 Tokens Only)

---

## 1. Purpose & Academic Boundary

BorderPay operates strictly as an academic prototype on Ethereum Sepolia Testnet.
- **No real value transfers:** Settlement assets (`mUSD`, `mEUR`, `mJPY`) are mock 18-decimal ERC-20 contracts without economic value.
- **Native ETH separation:** Native Sepolia ETH pays Ethereum validator gas for contract registration, ERC-20 `approve`, and settlement execution. It is never swapped as a POS settlement coin or pooled with `ETH Mock (mEUR)`.

### Explicit Mock Token Mapping

| Contract Symbol | Frontend Display Label | Contract Address (Sepolia) |
|---|---|---|
| `mUSD` | **USDC Mock (`mUSD`)** | `0xEF70d487Ee882e97a3F0A1Febd58d9f72e4859dd` |
| `mEUR` | **ETH Mock (`mEUR` ERC-20)** | `0x4f895D138BE52f4926Cba27DDe85Fe9d67AeeCd5` |
| `mJPY` | **LINK Mock (`mJPY`)** | `0x1e6128D71cfbbF071FE21391460BE7191e92BDF0` |

CoinGecko market feeds on the **Kurs & Simulator** view remain informational read-only comparators and never alter mock contract rates or locked invoices.

---

## 2. Fixed Platform Fee Policy (`v1`)

Defined deterministically in [`borderpay-contracts/contracts/CoinSwapPaymentV3.sol`](../borderpay-contracts/contracts/CoinSwapPaymentV3.sol) and mirrored in BigInt in [`borderpay-web/lib/feePolicy.js`](../borderpay-web/lib/feePolicy.js):

1. **Same-token transfer (`tokenIn == tokenOut`):** Fixed simulated fee = **`0.05 mUSD-equivalent`** (`5e16` wei).
2. **Cross-token swap (`tokenIn != tokenOut`):** Fixed simulated fee = **`0.10 mUSD-equivalent`** (`10e16` wei).
3. **Zero percentage scaling:** Larger invoice principals do not pay higher percentage fees.
4. **Conversion & integer ceiling rounding:**
   - When payer selects `mUSD`, fee is exact (`0.05` or `0.10 mUSD`).
   - When payer selects `mEUR` or `mJPY`, `CoinSwapPaymentV3.quotePlatformFee` converts `feeUsd` using `mockRates[tokenIn][mUSD]` (`RATE_PRECISION = 10000`) and rounds **up** to the smallest `wei` unit:
     $$\text{platformFee} = \left\lceil \frac{\text{feeUsd} \times 10000}{\text{mockRates}[\text{tokenIn}][\text{mUSD}]} \right\rceil$$
5. **Atomic settlement collection:** During `payRegisteredInvoice`, `totalDebit = principalIn + platformFee` is pulled via `SafeERC20`. The merchant receives `exactAmountOut` untouched, `principalIn` replenishes the mock pool on swaps, and `platformFee` is transferred directly to the configured Sepolia Demo `treasury`. If pool liquidity is insufficient, the entire transaction reverts atomically with zero fee collection.

---

## 3. Quote Lock Architecture & Cross-Device Persistence

BorderPay supports two seamless execution modes on Sepolia Testnet under one unified interface:

1. **Default Active Sepolia Pool (`0x236D5D12241808ba9AB716c0bB410cCa30eA6923`)**: Reads live `mockRates` from Sepolia, computes immutable integer quotes across `mUSD`, `mEUR`, and `mJPY`, embeds them cleanly via `lq` (`encodeLockedQuotesParam`), covers them under `checksum`, and settles via `payOrSwap` with zero slippage tolerance (`minAmountOut = exactAmountOutWei`).
2. **Optional On-Chain Registration Gateway (`CoinSwapPaymentV3.sol`)**: When `NEXT_PUBLIC_V3_CONTRACT_ADDRESS` is configured, `registerInvoice` locks `LockedQuote` structs directly in Sepolia storage and collects `platformFee` atomically into the configured Demo `treasury`.
3. **Immutable Snapshots & QR Separation**: QR rendering and PNG export read solely from the confirmed `issuedInvoice` snapshot. Editing draft form inputs shows a warning without mutating the issued QR or PNG.
4. **Session Cache Hygiene**: `sessionStorage` caches (keyed by `chainId_contract_orderId`) are treated solely as untrusted loading hints alongside on-chain status verification (`isOrderProcessed` / `getInvoice`).

---

## 4. Hypothetical Business Financial Model (Academic Simulation)

> **Important Notice:** Figures below model a **hypothetical commercial scenario** matching the reference project report. They are strictly separated in code (`computeHypotheticalBusinessProjections` in `lib/feePolicy.js`) and UI (**Simulasi Proyeksi Bisnis (Hipotetis)**) from real Sepolia mock-token event telemetry.

**Assumptions:**
- **Transaction mix:** 70% same-token transfers (`0.05` USDC-eq) / 30% cross-token swaps (`0.10` USDC-eq) → blended **`0.065` USDC-eq / tx**.
- **Reference FX rate:** `1 USDC = IDR 18,347.76` (reference snapshot `29 November 2026`).
- **Variable cost:** `IDR 50 / transaction`.
- **Fixed operating cost (monthly):** `IDR 3,000,000` (Year 1), `IDR 4,000,000` (Year 2), `IDR 5,000,000` (Year 3).

| Period | Monthly Volume | Annual Volume | Gross Fee / Month | Variable Cost / Month | Fixed Cost / Month | Net Operating / Month (IDR) |
|---|---|---|---|---|---|---|
| **Tahun 1** | 1,000 tx | 12,000 tx | 65.0 USDC-eq (Rp 1,192,604) | Rp 50,000 | Rp 3,000,000 | **-Rp 1,857,396** |
| **Tahun 2** | 3,000 tx | 36,000 tx | 195.0 USDC-eq (Rp 3,577,813) | Rp 150,000 | Rp 4,000,000 | **-Rp 572,187** |
| **Tahun 3** | 5,000 tx | 60,000 tx | 325.0 USDC-eq (Rp 5,963,022) | Rp 250,000 | Rp 5,000,000 | **+Rp 713,022** |

*(Break-even monthly volume at blended fee ~Rp 1,192.60 gross/tx and Rp 50 var cost ≈ `~3,501 tx/month` under Year 2 Rp 4M fixed cost, and `~4,376 tx/month` under Year 3 Rp 5M fixed cost.)*

---

## 5. Optional Dedicated Gateway Deployment & Demo Treasury Setup

The active funded pool (`0x236D5D12241808ba9AB716c0bB410cCa30eA6923`) works out-of-the-box for Create QR and Checkout. If deploying a dedicated atomic fixed-fee contract instance to Sepolia:

1. Set explicit Sepolia deployment environment variables inside `borderpay-contracts/.env`:
   ```bash
   SEPOLIA_RPC_URL="https://ethereum-sepolia-rpc.publicnode.com"
   PRIVATE_KEY="<sepolia_deployer_test_key>"
   DEMO_TREASURY_ADDRESS="<explicit_non_zero_sepolia_demo_treasury>"
   ```
2. Run the Hardhat deployment script:
   ```bash
   cd borderpay-contracts
   npx hardhat run scripts/deployV3.js --network sepolia
   ```
   *(Pass `FUND_MOCK_LIQUIDITY=1` only if the deployer wallet holds mint rights on existing `MockToken` contracts; otherwise mint/deposit liquidity separately into the newly deployed contract address.)*
3. Configure `borderpay-web/.env.local` using the printed addresses:
   ```bash
   NEXT_PUBLIC_V3_CONTRACT_ADDRESS="<deployed_contract_address>"
   NEXT_PUBLIC_DEMO_TREASURY_ADDRESS="<explicit_sepolia_demo_treasury>"
   ```
4. Rebuild `borderpay-web` (`npm run build`) and restart hosting.
