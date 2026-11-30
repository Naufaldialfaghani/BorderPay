# BorderPay — Quality Assurance & Testing Verification Report

**Document ID:** BP-QA-003 (Unified Locked Invoice & Fixed Fee Release)  
**Target Branch:** `feat/locked-invoice-fixed-fee`  
**Network Target:** Ethereum Sepolia Testnet (`0xaa36a7` / Chain ID `11155111`)  

---

## 1. Executive QA Summary

Automated unit/contract verification, Next.js production compilation, ESLint analysis, and headless Puppeteer end-to-end flow + responsive layout checks were executed after unifying the BorderPay interface (removing version labels and enabling direct Create QR + Checkout against the active Sepolia gateway pool).

| Verification Domain | Total | Passing | Failing | Outcome |
|---|---|---|---|---|
| **Hardhat Smart Contracts** | 34 | 34 | 0 | **PASS** |
| **Frontend Logic & Fee Policy (`node --test`)** | 13 | 13 | 0 | **PASS** |
| **Next.js Production Build (`npm run build`)** | 1 | 1 | 0 | **PASS** |
| **ESLint (`app components constants lib test`)** | 0 errors | 0 errors | 0 | **PASS** (8 pre-existing effect/font warnings) |
| **Puppeteer Flow, Overflow & Runtime Error Audit** | 7 viewports | 7 | 0 | **PASS** (`GENERATED_PAY_URL=true`, `scrollWidth == innerWidth`, `PAGE_ERRORS=[]`) |

> **Scope Note on Live Network Testing:** Live Sepolia transactions (`deployV3.js` execution and MetaMask wallet confirmation) were not triggered autonomously to avoid modifying live testnet state without explicit operator approval. Contract execution semantics are verified locally via Hardhat EVM fixtures (`CoinSwapPayment.test.js` & `CoinSwapPaymentV3.test.js`), and browser QR creation, quote encoding, and `/pay` checkout loading were verified end-to-end via Next.js production server + headless Chromium.

---

## 2. Smart Contract Test Suite (`borderpay-contracts`)

**Command:** `npx hardhat test`  
**Suites:** `test/CoinSwapPayment.test.js` (21 pool payment tests) & `test/CoinSwapPaymentV3.test.js` (13 quote-lock & fixed-fee tests)  
**Observed Result:** **`34 passing`**

### Fixed Fee & Quote-Lock Coverage (`CoinSwapPaymentV3.test.js`)
1. **Deployment, Treasury & Allowlist:** Rejects zero `treasury` constructor and `setTreasury` arguments; enforces fixed-fee constants (`SAME_TOKEN_FEE_USD = 5e16`, `CROSS_TOKEN_FEE_USD = 10e16`), and allowlisted mock token filtering.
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
- Deterministic `BigInt` fixed fee conversion & `ceilDivBigInt` matching Solidity down to the single wei.
- Immutable snapshot isolation (`buildImmutableInvoiceSnapshot` & `buildAllLockedQuotes`) immune to external mock-rate mutations.
- Compact locked-quote serialization (`encodeLockedQuotesParam` / `decodeLockedQuotesParam`) & checksum integrity (`verifyInvoiceIntegrity` verifying `lq` parameters and rejecting tampering).
- Isolated `sessionStorage` cache keys (`buildSessionInvoiceCacheKey`) by `chainId`, `contractAddress`, and `orderId`.
- On-chain routing link (`buildBorderPayV3PaymentLink`), locked-snapshot link (`buildLockedSnapshotPaymentLink`), and draft preview rejection (`parseBorderPayPaymentLink`).
- RPC gas calculation (`computeGasCostWei`) separated from token debit & fee aggregation.
- Per-token fee aggregation (`aggregatePlatformFeesByToken`) preserving separate `mUSD`, `mEUR`, `mJPY` balances.
- Hypothetical 3-year business projection schedule (`computeHypotheticalBusinessProjections`) checking Year 1–3 revenue (`65 / 195 / 325 USDC-eq/mo`), costs, and operating result at `IDR 18,347.76 / USDC`.

---

## 4. Production Build, Lint & Responsive Visual QA

### Production Build (`npm run build`)
- Uses `next build` (Turbopack) so `@tailwindcss/turbopack` defined in `next.config.mjs` compiles all Tailwind v4 utilities cleanly.
- Observed: `✓ Compiled successfully in 2.6s`, routes `/`, `/login`, `/pay`, `/_not-found` prerendered without error.

### ESLint (`node ./node_modules/eslint/bin/eslint.js app components constants lib test`)
- Observed: **`0 errors`, `8 warnings`** (effect/font warnings across existing UI components; zero errors across the entire frontend).

### Headless Chromium Flow & Responsive Audit (`qa_screenshots.mjs` at `1440x900` & `390x844`)
Verified end-to-end **Create QR** submission (`GENERATED_PAY_URL=true`), live **QR rendering + locked checkout navigation**, zero runtime JS `pageerror` exceptions (`PAGE_ERRORS=[]`), and zero horizontal overflow (`scrollWidth <= innerWidth`) across 7 screens saved in `docs/screenshots/`:
- `08_v3_overview_desktop.png` (`1440 == 1440`)
- `09_v3_create_qr_desktop.png` (`1440 == 1440`)
- `10_v3_rates_desktop.png` (`1440 == 1440`)
- `11_v3_ledger_desktop.png` (`1440 == 1440`)
- `12_v3_checkout_legacy_desktop.png` (`1440 == 1440`)
- `13_v3_overview_mobile.png` (`390 == 390`)
- `14_v3_checkout_mobile.png` (`390 == 390`)

---

## 5. Key Issues Resolved During Upgrade

1. **Unblocked Instant Sepolia Payments Without Manual Env Setup:** Replaced the disabled gateway blocker in Create QR so merchants generate checksummed locked-quote QR invoices directly against the live Sepolia gateway (`0x236D...6923`), while optionally supporting dedicated on-chain quote registration when configured.
2. **Removed Version Labeling & Nav Overlap:** Eliminated all visible `V1` / `V2` / `V3` / `Legacy` UI strings, switched top navbar positioning from sticky to relative so scrolled content never sits behind navbar pills, and added an SSR loading shell guard to eliminate React hydration mismatch overlays.
3. **Removed Live-Market Settlement Drift:** Eliminated 15-second CoinGecko polling and 0.5% slippage tolerance from `/pay` checkout so payers pay locked contract quotes only.
4. **Prevented Mutable QR Preview & PNG Mismatch:** Decoupled QR rendering and PNG canvas export from draft form inputs onto the confirmed `issuedInvoice` snapshot, with an explicit warning whenever the form diverges from an issued QR.
5. **Honest Trust & Fee Transparency:** Replaced unsupported "signature" labels on public URL checksums, isolated `ETH Mock (mEUR ERC-20)` from native Sepolia ETH gas, and separated per-token simulated Sepolia fees from hypothetical business projections.
