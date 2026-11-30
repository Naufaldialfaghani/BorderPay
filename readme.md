# BorderPay — Multi-Currency Web3 Payment Protocol (V3 Locked Quotes & Fixed Fee)
**Branch:** `feat/locked-invoice-fixed-fee` • **Network:** Ethereum Sepolia Testnet (`0xaa36a7` / `11155111`)

> **Disclaimer Akademik:** Seluruh aset ERC-20 di aplikasi ini (`mUSD` / `USDC Mock`, `mEUR` / `ETH Mock`, `mJPY` / `LINK Mock`) bersifat mock token simulasi akademik tanpa nilai ekonomi riil. Proyek ini tidak memproses mata uang kripto nyata, settlement mainnet, atau pungutan biaya komersial sesungguhnya. Native Sepolia ETH hanya dipakai untuk biaya gas jaringan dan tidak disamakan dengan `mEUR (ETH Mock)`.

---

## 1. Overview & Pembaruan Arsitektur V3

BorderPay adalah gateway pembayaran QR multi-mata uang berbasis smart contract di **Ethereum Sepolia Testnet**. Refactor V3 menghadirkan model bisnis biaya tetap, penguncian harga QR lintas-perangkat, serta transparansi biaya penuh antara biaya platform tetap dan gas blockchain:

1. **Smart Contract `CoinSwapPaymentV3.sol`:** Mengunci quote pembayaran di blockchain per invoice (`registerInvoice`), menagih biaya tetap per transaksi secara atomik ke Demo Treasury, menegakkan token allowlist, anti-replay, validasi kedaluwarsa, otorisasi merchant/registrar, serta pembatalan transaksi bila likuiditas pool tidak memadai.
2. **Kebijakan Fixed Platform Fee (`v1`):**
   - **Transfer token sama (`tokenIn == tokenOut`):** tetap `0.05 mUSD-equivalent`.
   - **Swap lintas token (`tokenIn != tokenOut`):** tetap `0.10 mUSD-equivalent`.
   - Pembayaran dengan `mEUR` atau `mJPY` dikonversi menggunakan kurs mock kontrak Sepolia dan dibulatkan ke atas (`ceil`) per unit `wei` (18 desimal) secara deterministik di kontrak maupun `borderpay-web/lib/feePolicy.js`.
3. **Locked QR Invoice & Snapshot Imutabel:** Pratinjau QR hanya terbit setelah registrasi on-chain dikonfirmasi, membaca snapshot yang tidak berubah oleh editan form berikutnya, dan memakai tautan ringkas `/pay?v=3&chainId=11155111&contract=<V3>&orderId=<bytes32>` untuk pengambilan data otoritatif langsung dari RPC Sepolia pada perangkat apa pun.
4. **Checkout Bebas Drift Harga Pasar:** Dihapusnya polling CoinGecko 15-detik dan toleransi slippage 0.5% dari `/pay`; checkout memisahkan jelas **Pokok Tagihan**, **Biaya Platform Tetap**, dan **Biaya Gas Sepolia ETH**.

---

## 2. Pemetaan Kontrak & Token Mock (Sepolia Testnet)

| Komponen / Token | Label Tampilan Frontend | Simbol Kontrak | Alamat Sepolia | Keterangan |
|---|---|---|---|---|
| **CoinSwapPayment V3** | Gateway V3 (`Locked`) | `CSP3` | `NEXT_PUBLIC_V3_CONTRACT_ADDRESS` | Kontrak baru via `scripts/deployV3.js` |
| **CoinSwapPayment V2** | Legacy V2 (`Un-locked`) | `CSP` | `0x236D5D12241808ba9AB716c0bB410cCa30eA6923` | Dipertahankan untuk kompatibilitas backward |
| **Mock USD** | **USDC Mock (`mUSD`)** | `mUSD` | `0xEF70d487Ee882e97a3F0A1Febd58d9f72e4859dd` | Token referensi biaya (`1.00 mUSD`) |
| **Mock EUR** | **ETH Mock (`mEUR` ERC-20)** | `mEUR` | `0x4f895D138BE52f4926Cba27DDe85Fe9d67AeeCd5` | ERC-20 simulasi; **bukan** Sepolia gas ETH |
| **Mock JPY** | **LINK Mock (`mJPY`)** | `mJPY` | `0x1e6128D71cfbbF071FE21391460BE7191e92BDF0` | Token simulasi 18 desimal |

---

## 3. Cara Menjalankan & Menguji Secara Lokal

### Prasyarat
- Node.js v18+ / v20+
- Ekstensi MetaMask di jaringan **Ethereum Sepolia Testnet** (`Chain ID: 11155111`)

### 1. Menjalankan Smart Contract Tests V2 & V3 (Hardhat)
```bash
cd borderpay-contracts
npx hardhat test
```
*Hasil terverifikasi:* **34 tests passing** (`21` V2 compatibility tests + `13` V3 fixed-fee & quote-lock tests).

### 2. Menjalankan Frontend Unit & Integration Tests
```bash
cd borderpay-web
npm test
```
*Hasil terverifikasi:* **13 tests passing** across 6 suites (`token mapping`, `fee policy v1 ceil math`, `immutable snapshots & metadata digests`, `compact V3 & legacy QR URL validation`, `gas separation`, `per-token fee aggregation`, and `hypothetical business projections`).

### 3. Menjalankan Production Build & Lint
```bash
cd borderpay-web
npm run build
npm run lint
```
*Hasil terverifikasi:* `next build` (Turbopack) sukses dengan kompilasi penuh CSS Tailwind v4 + ESLint `0 errors`.

### 4. Menjalankan Server Pengembangan Lokal
```bash
cd borderpay-web
npm run dev
```
Buka `http://localhost:3000`. Untuk mengaktifkan registrasi on-chain V3, jalankan `borderpay-contracts/scripts/deployV3.js` terlebih dahulu sesuai panduan di [`docs/FIXED_FEE_BUSINESS_MODEL.md`](docs/FIXED_FEE_BUSINESS_MODEL.md).

---

## 4. Tampilan Antarmuka V3 (Desktop & Mobile QA)

- **Overview & Proyeksi Hipotetis (Desktop):** [`docs/screenshots/08_v3_overview_desktop.png`](docs/screenshots/08_v3_overview_desktop.png)
- **Create QR V3 & Fee Policy (Desktop):** [`docs/screenshots/09_v3_create_qr_desktop.png`](docs/screenshots/09_v3_create_qr_desktop.png)
- **Kurs Kontrak Mock & Referensi Read-Only (Desktop):** [`docs/screenshots/10_v3_rates_desktop.png`](docs/screenshots/10_v3_rates_desktop.png)
- **Ledger On-Chain V3 + V2 & Fee per Token (Desktop):** [`docs/screenshots/11_v3_ledger_desktop.png`](docs/screenshots/11_v3_ledger_desktop.png)
- **Checkout Legacy Guard Banner (Desktop):** [`docs/screenshots/12_v3_checkout_legacy_desktop.png`](docs/screenshots/12_v3_checkout_legacy_desktop.png)
- **Overview Responsive Mobile (390px):** [`docs/screenshots/13_v3_overview_mobile.png`](docs/screenshots/13_v3_overview_mobile.png)
- **Checkout Responsive Mobile (390px):** [`docs/screenshots/14_v3_checkout_mobile.png`](docs/screenshots/14_v3_checkout_mobile.png)

---

## 5. Dokumentasi Proyek

- [**Kebijakan Fixed Fee, Quote Lock & Panduan Migrasi V3 (`docs/FIXED_FEE_BUSINESS_MODEL.md`)**](docs/FIXED_FEE_BUSINESS_MODEL.md)
- [**Laporan Pengujian & Bukti QA (`docs/TEST_REPORT.md`)**](docs/TEST_REPORT.md)
- [**Spesifikasi Design System (`docs/DESIGN_SYSTEM.md`)**](docs/DESIGN_SYSTEM.md)
- [Audit Teknis Awal (`docs/PROJECT_AUDIT.md`)](docs/PROJECT_AUDIT.md)
- [Laporan Keamanan (`docs/SECURITY_REPORT.md`)](docs/SECURITY_REPORT.md)
- [Matriks Fitur (`docs/FEATURE_MATRIX.md`)](docs/FEATURE_MATRIX.md)
- [Alur Pengguna (`docs/USER_FLOWS.md`)](docs/USER_FLOWS.md)

---
© 2026 BorderPay Protocol Team • Demonstrasi Akademik Blockchain TI-B Kelompok 8
