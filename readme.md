# BorderPay — Multi-Currency Web3 Payment Protocol (Locked QR Quotes & Fixed Fee)
**Branch:** `feat/locked-invoice-fixed-fee` • **Network:** Ethereum Sepolia Testnet (`0xaa36a7` / `11155111`)

> **Disclaimer Akademik:** Seluruh aset ERC-20 di aplikasi ini (`mUSD` / `USDC Mock`, `mEUR` / `ETH Mock`, `mJPY` / `LINK Mock`) bersifat mock token simulasi akademik tanpa nilai ekonomi riil. Proyek ini tidak memproses mata uang kripto nyata, settlement mainnet, atau pungutan biaya komersial sesungguhnya. Native Sepolia ETH hanya dipakai untuk biaya gas jaringan dan tidak disamakan dengan `mEUR (ETH Mock)`.

---

## 1. Overview & Arsitektur Pembayaran

BorderPay adalah gateway pembayaran QR multi-mata uang berbasis smart contract di **Ethereum Sepolia Testnet**. Pembaruan protokol dan antarmuka menghadirkan model bisnis biaya tetap, penguncian harga QR lintas-perangkat, serta transparansi penuh antara pokok tagihan, biaya platform tetap, dan gas jaringan Sepolia ETH:

1. **Siap Jalan Langsung di Sepolia:** Create QR & Checkout `/pay` beroperasi langsung menggunakan gateway pool Sepolia aktif (`0x236D5D12241808ba9AB716c0bB410cCa30eA6923`) dengan quote terkunci lintas-perangkat berchecksum (`lq` + `checksum`), serta secara opsional mendukung kontrak on-chain lock dedikasi (`CoinSwapPaymentV3.sol`) via `NEXT_PUBLIC_V3_CONTRACT_ADDRESS`.
2. **Kebijakan Fixed Platform Fee:**
   - **Transfer token sama (`tokenIn == tokenOut`):** tetap `0.05 mUSD-equivalent`.
   - **Swap lintas token (`tokenIn != tokenOut`):** tetap `0.10 mUSD-equivalent`.
   - Pembayaran dengan `mEUR` atau `mJPY` dikonversi menggunakan kurs kontrak Sepolia dan dibulatkan ke atas (`ceil`) per unit `wei` (18 desimal) secara deterministik di kontrak maupun `borderpay-web/lib/feePolicy.js`.
3. **Locked QR Invoice & Snapshot Imutabel:** Pratinjau QR hanya terbit dari snapshot terkonfirmasi, kebal terhadap edit form berikutnya maupun fluktuasi harga eksternal, dan membawa quote terkunci di tautan pembayaran `/pay`.
4. **Checkout Bebas Drift Harga Pasar:** Dihapusnya polling CoinGecko 15-detik dan toleransi slippage 0.5% dari `/pay`; checkout memisahkan jelas **Pokok Tagihan**, **Biaya Platform Tetap**, dan **Biaya Gas Sepolia ETH**.

---

## 2. Pemetaan Kontrak & Token Mock (Sepolia Testnet)

| Komponen / Token | Label Tampilan Frontend | Simbol Kontrak | Alamat Sepolia | Keterangan |
|---|---|---|---|---|
| **Gateway Pool Sepolia** | Gateway Sepolia Aktif | `CSP` | `0x236D5D12241808ba9AB716c0bB410cCa30eA6923` | Kontrak aktif terisi likuiditas mock pool |
| **Gateway Quote Lock** | Gateway On-Chain Dedikasi *(Opsional)* | `CSP3` | `NEXT_PUBLIC_V3_CONTRACT_ADDRESS` | Deploy opsional via `scripts/deployV3.js` |
| **Mock USD** | **USDC Mock (`mUSD`)** | `mUSD` | `0xEF70d487Ee882e97a3F0A1Febd58d9f72e4859dd` | Token referensi biaya (`1.00 mUSD`) |
| **Mock EUR** | **ETH Mock (`mEUR` ERC-20)** | `mEUR` | `0x4f895D138BE52f4926Cba27DDe85Fe9d67AeeCd5` | ERC-20 simulasi; **bukan** Sepolia gas ETH |
| **Mock JPY** | **LINK Mock (`mJPY`)** | `mJPY` | `0x1e6128D71cfbbF071FE21391460BE7191e92BDF0` | Token simulasi 18 desimal |

---

## 3. Cara Menjalankan & Menguji Secara Lokal

### Prasyarat
- Node.js v18+ / v20+
- Ekstensi MetaMask di jaringan **Ethereum Sepolia Testnet** (`Chain ID: 11155111`)

### 1. Menjalankan Smart Contract Tests (Hardhat)
```bash
cd borderpay-contracts
npx hardhat test
```
*Hasil terverifikasi:* **34 tests passing** (`21` pool payment tests + `13` atomic fixed-fee & quote-lock tests).

### 2. Menjalankan Frontend Unit & Integration Tests
```bash
cd borderpay-web
npm test
```
*Hasil terverifikasi:* **13 tests passing** across 6 suites (`token mapping`, `fixed fee ceil math`, `immutable snapshots & lq checksums`, `QR URL validation`, `gas separation`, `per-token fee aggregation`, and `hypothetical business projections`).

### 3. Menjalankan Production Build & Lint
```bash
cd borderpay-web
npm run build
npm run lint
```
*Hasil terverifikasi:* `next build` (Turbopack) sukses dengan kompilasi penuh CSS Tailwind v4 + ESLint `0 errors` (`8 warnings`).

### 4. Menjalankan Server Pengembangan Lokal
```bash
cd borderpay-web
npm run dev
```
*(Di Windows PowerShell bila execution policy aktif, gunakan `npm.cmd run dev`.)*  
Buka `http://localhost:3000`. Create QR dan Checkout Sepolia langsung berfungsi tanpa konfigurasi tambahan. Panduan opsional deploy kontrak dedikasi & Demo Treasury tersedia di [`docs/FIXED_FEE_BUSINESS_MODEL.md`](docs/FIXED_FEE_BUSINESS_MODEL.md).

---

## 4. Tampilan Antarmuka (Desktop & Mobile QA)

- **Overview & Proyeksi Hipotetis (Desktop):** [`docs/screenshots/08_v3_overview_desktop.png`](docs/screenshots/08_v3_overview_desktop.png)
- **Create QR Terkunci & Fee Policy (Desktop):** [`docs/screenshots/09_v3_create_qr_desktop.png`](docs/screenshots/09_v3_create_qr_desktop.png)
- **Kurs Kontrak Mock & Referensi Read-Only (Desktop):** [`docs/screenshots/10_v3_rates_desktop.png`](docs/screenshots/10_v3_rates_desktop.png)
- **Ledger On-Chain & Fee per Token (Desktop):** [`docs/screenshots/11_v3_ledger_desktop.png`](docs/screenshots/11_v3_ledger_desktop.png)
- **Checkout Quote Terkunci (Desktop):** [`docs/screenshots/12_v3_checkout_legacy_desktop.png`](docs/screenshots/12_v3_checkout_legacy_desktop.png)
- **Overview Responsive Mobile (390px):** [`docs/screenshots/13_v3_overview_mobile.png`](docs/screenshots/13_v3_overview_mobile.png)
- **Checkout Responsive Mobile (390px):** [`docs/screenshots/14_v3_checkout_mobile.png`](docs/screenshots/14_v3_checkout_mobile.png)

---

## 5. Dokumentasi Proyek

- [**Kebijakan Fixed Fee, Quote Lock & Panduan Sepolia (`docs/FIXED_FEE_BUSINESS_MODEL.md`)**](docs/FIXED_FEE_BUSINESS_MODEL.md)
- [**Laporan Pengujian & Bukti QA (`docs/TEST_REPORT.md`)**](docs/TEST_REPORT.md)
- [**Spesifikasi Design System (`docs/DESIGN_SYSTEM.md`)**](docs/DESIGN_SYSTEM.md)
- [Audit Teknis Awal (`docs/PROJECT_AUDIT.md`)](docs/PROJECT_AUDIT.md)
- [Laporan Keamanan (`docs/SECURITY_REPORT.md`)](docs/SECURITY_REPORT.md)
- [Matriks Fitur (`docs/FEATURE_MATRIX.md`)](docs/FEATURE_MATRIX.md)
- [Alur Pengguna (`docs/USER_FLOWS.md`)](docs/USER_FLOWS.md)

---
© 2026 BorderPay Protocol Team • Demonstrasi Akademik Blockchain TI-B Kelompok 8
