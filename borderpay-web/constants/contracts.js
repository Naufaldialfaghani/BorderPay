export const SEPOLIA_CHAIN_ID = "0xaa36a7";
export const SEPOLIA_CHAIN_ID_DECIMAL = 11155111;
export const SEPOLIA_RPC_URL = "https://ethereum-sepolia-rpc.publicnode.com";
export const SEPOLIA_EXPLORER_URL = "https://sepolia.etherscan.io";

export const CONTRACT_ADDRESSES = {
  // Funded active Sepolia gateway pool
  CoinSwapPayment: "0x236D5D12241808ba9AB716c0bB410cCa30eA6923",
  // Dedicated quote-lock & atomic fixed-fee gateway (optional env override when deployed separately)
  CoinSwapPaymentV3: process.env.NEXT_PUBLIC_V3_CONTRACT_ADDRESS || "",
  // Configurable Sepolia academic demo treasury (no private keys or real funds)
  DemoTreasury: process.env.NEXT_PUBLIC_DEMO_TREASURY_ADDRESS || "",
  // Deployed Sepolia mock ERC-20 contracts
  mUSD: "0xEF70d487Ee882e97a3F0A1Febd58d9f72e4859dd",
  mEUR: "0x4f895D138BE52f4926Cba27DDe85Fe9d67AeeCd5",
  mJPY: "0x1e6128D71cfbbF071FE21391460BE7191e92BDF0",
};

export const TOKENS = [
  {
    symbol: "mUSD",
    contractSymbol: "mUSD",
    legacySymbol: "USDC",
    displayAlias: "USDC Mock",
    displayName: "USDC Mock (mUSD)",
    name: "USDC Mock · Kontrak Sepolia mUSD (ERC-20 Simulasi)",
    decimals: 18,
    coingeckoId: "usd-coin",
    address: CONTRACT_ADDRESSES.mUSD,
    isMockGasWarning: false,
  },
  {
    symbol: "mEUR",
    contractSymbol: "mEUR",
    legacySymbol: "ETH",
    displayAlias: "ETH Mock",
    displayName: "ETH Mock (mEUR)",
    name: "ETH Mock · Kontrak Sepolia mEUR ERC-20 (Bukan Native Gas ETH)",
    decimals: 18,
    coingeckoId: "ethereum",
    address: CONTRACT_ADDRESSES.mEUR,
    isMockGasWarning: true,
  },
  {
    symbol: "mJPY",
    contractSymbol: "mJPY",
    legacySymbol: "LINK",
    displayAlias: "LINK Mock",
    displayName: "LINK Mock (mJPY)",
    name: "LINK Mock · Kontrak Sepolia mJPY (ERC-20 Simulasi)",
    decimals: 18,
    coingeckoId: "chainlink",
    address: CONTRACT_ADDRESSES.mJPY,
    isMockGasWarning: false,
  },
];

export function isValidDeployedAddress(addr) {
  return typeof addr === "string" && /^0x[a-fA-F0-9]{40}$/.test(addr) && !/^0x0{40}$/.test(addr);
}

export function isV3GatewayConfigured() {
  return isValidDeployedAddress(CONTRACT_ADDRESSES.CoinSwapPaymentV3);
}

export function getActiveGatewayAddress() {
  return isV3GatewayConfigured()
    ? CONTRACT_ADDRESSES.CoinSwapPaymentV3
    : CONTRACT_ADDRESSES.CoinSwapPayment;
}

export function findTokenByAddress(address) {
  if (!address) return TOKENS[0];
  const lower = String(address).toLowerCase();
  return TOKENS.find((t) => t.address.toLowerCase() === lower) || TOKENS[0];
}

export function findTokenBySymbol(symbolOrAlias) {
  if (!symbolOrAlias) return null;
  const normalized = String(symbolOrAlias).trim().toLowerCase();
  return (
    TOKENS.find(
      (t) =>
        t.symbol.toLowerCase() === normalized ||
        t.contractSymbol.toLowerCase() === normalized ||
        t.legacySymbol.toLowerCase() === normalized ||
        t.displayAlias.toLowerCase() === normalized
    ) || null
  );
}

export function formatTokenDualLabel(tokenOrAddress) {
  const token =
    typeof tokenOrAddress === "string"
      ? findTokenBySymbol(tokenOrAddress) || findTokenByAddress(tokenOrAddress)
      : tokenOrAddress || TOKENS[0];
  return `${token.displayAlias} (${token.contractSymbol})`;
}

export const ERC20_ABI = [
  "function balanceOf(address owner) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
];

export const SWAP_ABI = [
  "function payOrSwap(bytes32 orderId, address tokenIn, address tokenOut, address receiver, uint256 amountIn, uint256 minAmountOut, uint256 deadline) external",
  "function isOrderProcessed(bytes32 orderId) view returns (bool)",
  "function quoteSwap(address tokenIn, address tokenOut, uint256 amountIn) view returns (uint256)",
  "function quoteRequiredIn(address tokenIn, address tokenOut, uint256 amountOut) view returns (uint256)",
  "function mockRates(address tokenIn, address tokenOut) view returns (uint256)",
  "event PaymentProcessed(bytes32 indexed orderId, address indexed sender, address indexed receiver, address tokenIn, address tokenOut, uint256 amountIn, uint256 amountOut)",
];

export const V3_GATEWAY_ABI = [
  "function RATE_PRECISION() view returns (uint256)",
  "function FEE_POLICY_VERSION() view returns (uint256)",
  "function SAME_TOKEN_FEE_USD() view returns (uint256)",
  "function CROSS_TOKEN_FEE_USD() view returns (uint256)",
  "function treasury() view returns (address)",
  "function usdReferenceToken() view returns (address)",
  "function supportedTokens(address token) view returns (bool)",
  "function getSupportedTokens() view returns (address[])",
  "function mockRates(address tokenIn, address tokenOut) view returns (uint256)",
  "function authorizedRegistrars(address receiver, address registrar) view returns (bool)",
  "function setRegistrarAuthorization(address registrar, bool allowed) external",
  "function quoteSwap(address tokenIn, address tokenOut, uint256 amountIn) view returns (uint256)",
  "function quoteRequiredIn(address tokenIn, address tokenOut, uint256 amountOut) view returns (uint256)",
  "function quotePlatformFee(address tokenIn, address tokenOut) view returns (uint256 feeAmount, uint256 feeRateToUsd)",
  "function previewRegistrationQuotes(address tokenOut, uint256 exactAmountOut) view returns (address[] tokens, tuple(uint256 principalIn, uint256 platformFee, uint256 totalDebit, uint256 lockedRate, uint256 feeRateToUsd, bool available)[] quotes)",
  "function registerInvoice(bytes32 orderId, address receiver, address tokenOut, uint256 exactAmountOut, uint256 deadline, string metadataRef) external",
  "function cancelInvoice(bytes32 orderId) external",
  "function payRegisteredInvoice(bytes32 orderId, address tokenIn) external",
  "function isOrderProcessed(bytes32 orderId) view returns (bool)",
  "function getInvoice(bytes32 orderId) view returns (tuple(bytes32 orderId, address creator, address receiver, address tokenOut, uint256 exactAmountOut, uint256 createdAt, uint256 deadline, uint256 feePolicyVersion, string metadataRef, bool exists, bool settled, bool cancelled, address settledTokenIn, uint256 settledPrincipalIn, uint256 settledFeeIn, uint256 settledAt))",
  "function getLockedQuote(bytes32 orderId, address tokenIn) view returns (tuple(uint256 principalIn, uint256 platformFee, uint256 totalDebit, uint256 lockedRate, uint256 feeRateToUsd, bool available))",
  "function getLockedQuotesForInvoice(bytes32 orderId) view returns (address[] tokens, tuple(uint256 principalIn, uint256 platformFee, uint256 totalDebit, uint256 lockedRate, uint256 feeRateToUsd, bool available)[] quotes)",
  "event InvoiceRegistered(bytes32 indexed orderId, address indexed creator, address indexed receiver, address tokenOut, uint256 exactAmountOut, uint256 deadline, uint256 feePolicyVersion, string metadataRef)",
  "event InvoiceQuoteLocked(bytes32 indexed orderId, address indexed tokenIn, uint256 principalIn, uint256 platformFee, uint256 totalDebit, uint256 lockedRate, uint256 feeRateToUsd)",
  "event InvoiceCancelled(bytes32 indexed orderId, address indexed cancelledBy, uint256 timestamp)",
  "event InvoiceSettled(bytes32 indexed orderId, address indexed payer, address indexed receiver, address tokenIn, address tokenOut, uint256 principalIn, uint256 platformFee, uint256 totalDebit, uint256 exactAmountOut, uint256 timestamp)",
];
