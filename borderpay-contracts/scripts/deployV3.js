const hre = require("hardhat");

/**
 * Deployment & Migration Script for CoinSwapPaymentV3 (Ethereum Sepolia Testnet)
 *
 * Preserves the existing V2 deployment at:
 *   0x236D5D12241808ba9AB716c0bB410cCa30eA6923
 *
 * Required environment variables for Sepolia live deployment:
 *   - DEMO_TREASURY_ADDRESS (explicit non-zero Sepolia demo treasury address)
 */
async function main() {
  const [deployer] = await hre.ethers.getSigners();
  const networkName = hre.network.name;

  const treasuryAddress =
    process.env.DEMO_TREASURY_ADDRESS ||
    (networkName === "hardhat" || networkName === "localhost" ? deployer.address : "");

  if (!treasuryAddress || !hre.ethers.isAddress(treasuryAddress) || treasuryAddress === hre.ethers.ZeroAddress) {
    throw new Error(
      "Set a valid non-zero DEMO_TREASURY_ADDRESS environment variable before deploying CoinSwapPaymentV3."
    );
  }

  console.log(`Deploying CoinSwapPaymentV3 on [${networkName}] with deployer:`, deployer.address);
  console.log("Academic Demo Treasury address:", treasuryAddress);

  // Existing Sepolia MockERC20 addresses (or override via env on fresh local chain)
  const MUSD = process.env.MUSD_ADDRESS || "0xEF70d487Ee882e97a3F0A1Febd58d9f72e4859dd";
  const MEUR = process.env.MEUR_ADDRESS || "0x4f895D138BE52f4926Cba27DDe85Fe9d67AeeCd5";
  const MJPY = process.env.MJPY_ADDRESS || "0x1e6128D71cfbbF071FE21391460BE7191e92BDF0";

  const CoinSwapV3 = await hre.ethers.getContractFactory("CoinSwapPaymentV3");
  const gatewayV3 = await CoinSwapV3.deploy(
    deployer.address,
    treasuryAddress,
    MUSD,
    [MUSD, MEUR, MJPY]
  );
  await gatewayV3.waitForDeployment();
  const v3Address = await gatewayV3.getAddress();

  console.log("Deployed CoinSwapPaymentV3 at:", v3Address);
  console.log("Configuring 6 mock pool exchange rates (RATE_PRECISION = 10000)...");

  await (await gatewayV3.setMockRate(MUSD, MEUR, 9200)).wait();
  await (await gatewayV3.setMockRate(MEUR, MUSD, 10870)).wait();
  await (await gatewayV3.setMockRate(MUSD, MJPY, 1500000)).wait();
  await (await gatewayV3.setMockRate(MJPY, MUSD, 67)).wait();
  await (await gatewayV3.setMockRate(MEUR, MJPY, 1630000)).wait();
  await (await gatewayV3.setMockRate(MJPY, MEUR, 61)).wait();

  if (process.env.FUND_MOCK_LIQUIDITY === "1") {
    console.log("Minting initial mock liquidity to V3 contract...");
    const mUSD = await hre.ethers.getContractAt("MockToken", MUSD);
    const mEUR = await hre.ethers.getContractAt("MockToken", MEUR);
    const mJPY = await hre.ethers.getContractAt("MockToken", MJPY);

    await (await mUSD.mint(v3Address, hre.ethers.parseUnits("100000", 18))).wait();
    await (await mEUR.mint(v3Address, hre.ethers.parseUnits("100000", 18))).wait();
    await (await mJPY.mint(v3Address, hre.ethers.parseUnits("15000000", 18))).wait();
  } else {
    console.log("Skipping minting (pass FUND_MOCK_LIQUIDITY=1 if deployer owns MockToken contracts).");
  }

  console.log("\n=== Frontend Environment Variables (borderpay-web/.env.local) ===");
  console.log(`NEXT_PUBLIC_V3_CONTRACT_ADDRESS=${v3Address}`);
  console.log(`NEXT_PUBLIC_DEMO_TREASURY_ADDRESS=${treasuryAddress}`);
  console.log("Legacy V2 contract remains preserved at: 0x236D5D12241808ba9AB716c0bB410cCa30eA6923");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
