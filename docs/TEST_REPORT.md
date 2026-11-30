# BorderPay — Quality Assurance & Testing Verification Report

**Document ID:** BP-QA-002 (V3 Locked Invoice & Fixed Fee Release)  
**Target Branch:** `feat/locked-invoice-fixed-fee`  
**Network Target:** Ethereum Sepolia Testnet (`0xaa36a7` / Chain ID `11155111`)  

---

## 1. Executive QA Summary

Automated unit/contract verification, Next.js production compilation, ESLint analysis, and headless Puppeteer visual layout checks were executed after the V3 fixed-fee and locked QR invoice refactor.

| Verification Domain | Total | Passing | Failing | Outcome |
|---|---|---|---|---|
| **Hardhat Smart Contracts (V2 + V3)** | 34 | 34 | 0 | **PASS** |
| **Frontend Logic & Fee Policy (`node --test`)** | 13 | 13 | 0 | **PASS** |
| **Next.js Production Build (`npm run build`)** | 1 | 1 | 0 | **PASS** |
| **ESLint (`app components constants lib test`)** | 0 errors | 0 errors | 0 | **PASS** (7 pre-existing effect/font warnings) |
| **Puppeteer Overflow & Runtime Error Audit** | 7 viewports | 7 | 0 | **PASS** (`scrollWidth == innerWidth`, `PAGE_ERRORS=[]`) |

> **Scope Note on Live Network Testing:** Live Sepolia transactions (`deployV3.js` execution and live MetaMask browser confirmation) were intentionally not triggered autonomously to avoid deploying or modifying live testnet state without explicit operator approval. Contract execution semantics are verified locally via Hardhat EVM fixtures (`CoinSwapPaymentV3.test.js`), and browser UI rendering/checkout routing are verified via Next.js production server + headless Chromium.

---

## 2. Smart Contract Test Suite (`borderpay-contracts`)

**Command:** `npx hardhat test`  
**Suites:** `test/CoinSwapPayment.test.js` (21 V2 compatibility tests) & `test/CoinSwapPaymentV3.test.js` (13 V3 protocol tests)  
**Observed Result:** **`34 passing`**

### V3 Coverage Highlights (`CoinSwapPaymentV3.test.js`)
1. **Deployment, Treasury & Allowlist:** Rejects zero `treasury` constructor and `setTreasury` arguments; enforces `FEE_POLICY_VERSION = 1`, `SAME_TOKEN_FEE_USD = 5e16`, `CROSS_TOKEN_FEE_USD = 10e16`, and allowlisted mock token filtering.
2. **Fixed Fee Conversion & Ceiling Rounding:** Confirms exact `0.05` / `0.10 mUSD` fees for `mUSD` input and integer ceiling division (`ceil`) for `mEUR` and `mJPY` inputs via `quotePlatformFee`.
3. **Authoritative Quote Locking & Authorization:** Confirms merchant self-registration and delegated POS registrar registration via `setRegistrarAuthorization`; rejects unauthorized accounts and blocks overwriting existing `orderId`s; verifies locked quotes remain immutable after subsequent `setMockRate` mutations.
4. **Atomic Fee Collection:** Confirms exact delivery of `exactAmountOut` to merchant, exact transfer of `platformFee` to `treasury`, and pool accounting across same-token (`mUSD`) and cross-token (`mJPY -> mEUR`) settlements.
5. **Security Guards:** Verifies rejection of unregistered, cancelled, replayed, and expired orders, unsupported tokens, zero amounts, insufficient pool liquidity (atomic rollback with zero treasury fee credited), and `Pausable` enforcement.

---

## 3. Frontend Verification Suite (`borderpay-web`)

**Command:** `npm test` (`node --test test/frontend.test.mjs`)  
**Observed Result:** **`13 tests`, `6 suites`, `13 pass`, `0 fail`**

Verified modules and invariants:
- Token dual mapping (`USDC Mock` / `mUSD`, `ETH Mock` / `mEUR ERC-20`, `LINK Mock` / `mJPY`) via `findTokenBySymbol`.
- Deterministic `BigInt` fixed fee conversion & `ceilDivBigInt` matching `CoinSwapPaymentV3.sol` down to the single wei.
- Immutable snapshot isolation (`buildImmutableInvoiceSnapshot` & `buildAllLockedQuotes`) immune to external mock-rate mutations.
- Honest legacy public URL checksum verification (`verifyInvoiceIntegrity`, explicitly marked non-signature) and deterministic V3 metadata digests (`buildV3MetadataDigest`).
- Isolated `sessionStorage` cache keys (`buildSessionInvoiceCacheKey`) by `chainId`, `contractAddress`, and `orderId`.
- Compact V3 (`/pay?v=3&chainId=...&contract=...&orderId=...`) and Legacy V2 QR URL parsing (`parseBorderPayPaymentLink`), plus draft preview rejection.
- RPC gas calculation (`computeGasCostWei`) separated from token debit & fee aggregation.
- Per-token fee aggregation (`aggregatePlatformFeesByToken`) preserving separate `mUSD`, `mEUR`, `mJPY` balances.
- Hypothetical 3-year business projection schedule (`computeHypotheticalBusinessProjections`) checking Year 1–3 revenue (`65 / 195 / 325 USDC-eq/mo`), costs, and operating result at `IDR 18,347.76 / USDC`.

---

## 4. Production Build, Lint & Responsive Visual QA

### Production Build (`npm run build`)
- Switched `"build"` script in `borderpay-web/package.json` from `next build --webpack` back to `next build` (Turbopack) so `@tailwindcss/turbopack` defined in `next.config.mjs` compiles all Tailwind v4 utilities cleanly in production output.
- Observed: `✓ Compiled successfully in 9.1s`, routes `/`, `/login`, `/pay`, `/_not-found` prerendered without error.

### ESLint (`npx eslint app components constants lib test`)
- Observed: **`0 errors`, `7 warnings`** (all 7 warnings reside in pre-existing files untouched for V3 effect hooks: `layout.js`, `AuthLandingView.js`, `AuthModal.js`, `QrScannerModal.js`, `SettingsView.js`, `SwapCalculatorWidget.js`, `TokenBalancesModal.js`). Zero warnings or errors across all V3 refactored modules.

### Headless Chromium Responsive Audit (`qa_screenshots.mjs` at `1440x900` & `390x844`)
Verified zero runtime JS `pageerror` exceptions and zero horizontal overflow (`scrollWidth <= innerWidth`) across 7 screens saved in `docs/screenshots/`:
- `08_v3_overview_desktop.png` (`1440 == 1440`)
- `09_v3_create_qr_desktop.png` (`1440 == 1440`)
- `10_v3_rates_desktop.png` (`1440 == 1440`)
- `11_v3_ledger_desktop.png` (`1440 == 1440`)
- `12_v3_checkout_legacy_desktop.png` (`1440 == 1440`)
- `13_v3_overview_mobile.png` (`390 == 390`)
- `14_v3_checkout_mobile.png` (`390 == 390`)

---

## 5. Key Issues Resolved During Upgrade

1. **Removed Live-Market Settlement Drift:** Eliminated 15-second CoinGecko polling and 0.5% slippage tolerance from `/pay` checkout so payers pay locked smart-contract quotes only.
2. **Closed Uncompiled Production CSS Bug:** Identified that `next build --webpack` bypassed `@tailwindcss/turbopack` in `next.config.mjs` and left `@tailwind utilities` raw in production CSS; restored `next build` so full Blue Glassmorphism styles bundle reliably.
3. **Prevented Mutable QR Preview & PNG Mismatch:** Decoupled QR rendering and PNG canvas export from draft form inputs onto the confirmed `issuedInvoice` snapshot, with an explicit warning whenever the form diverges from an issued QR.
4. **Honest Trust & Fee Transparency:** Replaced unsupported "Verified Profile" / "signature" labels on legacy public checksums, isolated `ETH Mock (mEUR ERC-20)` from native Sepolia ETH gas, and separated per-token simulated Sepolia fees from hypothetical business projections.
