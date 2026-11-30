const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

describe("BorderPay — CoinSwapPaymentV3 Locked Invoice & Fixed Fee Protocol", function () {
  let owner, treasury, merchant, customer, unauthorized, authorizedPos;
  let mUSD, mEUR, mJPY, unsupportedToken, gatewayV3;

  const INITIAL_POOL_LIQUIDITY = ethers.parseUnits("1000000", 18);
  const CUSTOMER_BALANCE = ethers.parseUnits("50000", 18);

  const RATE_PRECISION = 10000n;
  const SAME_TOKEN_FEE_USD = ethers.parseUnits("0.05", 18);
  const CROSS_TOKEN_FEE_USD = ethers.parseUnits("0.10", 18);

  const RATE_MUSD_TO_MEUR = 9200n;
  const RATE_MEUR_TO_MUSD = 10870n;
  const RATE_MUSD_TO_MJPY = 1500000n;
  const RATE_MJPY_TO_MUSD = 67n;
  const RATE_MEUR_TO_MJPY = 1630000n;
  const RATE_MJPY_TO_MEUR = 61n;

  function ceilDiv(a, b) {
    return (a + b - 1n) / b;
  }

  beforeEach(async function () {
    [owner, treasury, merchant, customer, unauthorized, authorizedPos] =
      await ethers.getSigners();

    const MockToken = await ethers.getContractFactory("MockToken");
    mUSD = await MockToken.deploy("Mock USD", "mUSD");
    mEUR = await MockToken.deploy("Mock EUR", "mEUR");
    mJPY = await MockToken.deploy("Mock JPY", "mJPY");
    unsupportedToken = await MockToken.deploy("Fake Token", "FAKE");

    const CoinSwapPaymentV3 = await ethers.getContractFactory("CoinSwapPaymentV3");
    gatewayV3 = await CoinSwapPaymentV3.deploy(
      owner.address,
      treasury.address,
      await mUSD.getAddress(),
      [await mUSD.getAddress(), await mEUR.getAddress(), await mJPY.getAddress()]
    );

    const addrUSD = await mUSD.getAddress();
    const addrEUR = await mEUR.getAddress();
    const addrJPY = await mJPY.getAddress();
    const gwAddr = await gatewayV3.getAddress();

    await gatewayV3.setMockRate(addrUSD, addrEUR, RATE_MUSD_TO_MEUR);
    await gatewayV3.setMockRate(addrEUR, addrUSD, RATE_MEUR_TO_MUSD);
    await gatewayV3.setMockRate(addrUSD, addrJPY, RATE_MUSD_TO_MJPY);
    await gatewayV3.setMockRate(addrJPY, addrUSD, RATE_MJPY_TO_MUSD);
    await gatewayV3.setMockRate(addrEUR, addrJPY, RATE_MEUR_TO_MJPY);
    await gatewayV3.setMockRate(addrJPY, addrEUR, RATE_MJPY_TO_MEUR);

    await mUSD.mint(gwAddr, INITIAL_POOL_LIQUIDITY);
    await mEUR.mint(gwAddr, INITIAL_POOL_LIQUIDITY);
    await mJPY.mint(gwAddr, INITIAL_POOL_LIQUIDITY);

    await mUSD.mint(customer.address, CUSTOMER_BALANCE);
    await mEUR.mint(customer.address, CUSTOMER_BALANCE);
    await mJPY.mint(customer.address, CUSTOMER_BALANCE);
    await unsupportedToken.mint(customer.address, CUSTOMER_BALANCE);
  });

  describe("1. Deployment, Treasury & Allowlist Validation", function () {
    it("Should reject zero treasury address on deployment and setTreasury", async function () {
      const CoinSwapPaymentV3 = await ethers.getContractFactory("CoinSwapPaymentV3");
      await expect(
        CoinSwapPaymentV3.deploy(
          owner.address,
          ethers.ZeroAddress,
          await mUSD.getAddress(),
          [await mUSD.getAddress()]
        )
      ).to.be.revertedWith("Invalid treasury address");

      await expect(gatewayV3.setTreasury(ethers.ZeroAddress)).to.be.revertedWith(
        "Invalid treasury address"
      );
    });

    it("Should configure fixed fee policy v1 constants, allowlist, and treasury", async function () {
      expect(await gatewayV3.FEE_POLICY_VERSION()).to.equal(1n);
      expect(await gatewayV3.SAME_TOKEN_FEE_USD()).to.equal(SAME_TOKEN_FEE_USD);
      expect(await gatewayV3.CROSS_TOKEN_FEE_USD()).to.equal(CROSS_TOKEN_FEE_USD);
      expect(await gatewayV3.treasury()).to.equal(treasury.address);

      const list = await gatewayV3.getSupportedTokens();
      expect(list.length).to.equal(3);
      expect(await gatewayV3.supportedTokens(await mUSD.getAddress())).to.equal(true);
      expect(await gatewayV3.supportedTokens(await unsupportedToken.getAddress())).to.equal(false);
    });
  });

  describe("2. Fixed Fee Policy Conversion & Ceiling Arithmetic", function () {
    it("Should enforce exact 0.05 mUSD transfer fee and 0.10 mUSD swap fee for mUSD input", async function () {
      const [transferFee, transferRate] = await gatewayV3.quotePlatformFee(
        await mUSD.getAddress(),
        await mUSD.getAddress()
      );
      expect(transferFee).to.equal(SAME_TOKEN_FEE_USD);
      expect(transferRate).to.equal(RATE_PRECISION);

      const [swapFee, swapRate] = await gatewayV3.quotePlatformFee(
        await mUSD.getAddress(),
        await mEUR.getAddress()
      );
      expect(swapFee).to.equal(CROSS_TOKEN_FEE_USD);
      expect(swapRate).to.equal(RATE_PRECISION);
    });

    it("Should convert fixed mUSD fees into mEUR and mJPY with integer ceiling rounding", async function () {
      const expectedMeurTransferFee = ceilDiv(
        SAME_TOKEN_FEE_USD * RATE_PRECISION,
        RATE_MEUR_TO_MUSD
      );
      const expectedMeurSwapFee = ceilDiv(
        CROSS_TOKEN_FEE_USD * RATE_PRECISION,
        RATE_MEUR_TO_MUSD
      );
      const [meurTxFee] = await gatewayV3.quotePlatformFee(
        await mEUR.getAddress(),
        await mEUR.getAddress()
      );
      const [meurSwapFee] = await gatewayV3.quotePlatformFee(
        await mEUR.getAddress(),
        await mUSD.getAddress()
      );
      expect(meurTxFee).to.equal(expectedMeurTransferFee);
      expect(meurSwapFee).to.equal(expectedMeurSwapFee);

      const expectedMjpySwapFee = ceilDiv(
        CROSS_TOKEN_FEE_USD * RATE_PRECISION,
        RATE_MJPY_TO_MUSD
      );
      const [mjpySwapFee] = await gatewayV3.quotePlatformFee(
        await mJPY.getAddress(),
        await mUSD.getAddress()
      );
      expect(mjpySwapFee).to.equal(expectedMjpySwapFee);
      // Confirm ceiling division guarantees fee in USD equivalent >= 0.10 mUSD
      expect((mjpySwapFee * RATE_MJPY_TO_MUSD) / RATE_PRECISION).to.be.gte(CROSS_TOKEN_FEE_USD);
    });
  });

  describe("3. Authoritative Invoice Registration & Quote Locking", function () {
    it("Should allow merchant to register and lock quotes across all allowlisted tokens", async function () {
      const orderId = ethers.id("BP-V3-REG-001");
      const exactAmountOut = ethers.parseUnits("100", 18);
      const deadline = (await time.latest()) + 900;

      await expect(
        gatewayV3
          .connect(merchant)
          .registerInvoice(
            orderId,
            merchant.address,
            await mUSD.getAddress(),
            exactAmountOut,
            deadline,
            "Coffee #101"
          )
      ).to.emit(gatewayV3, "InvoiceRegistered");

      const inv = await gatewayV3.getInvoice(orderId);
      expect(inv.exists).to.equal(true);
      expect(inv.settled).to.equal(false);
      expect(inv.receiver).to.equal(merchant.address);
      expect(inv.exactAmountOut).to.equal(exactAmountOut);

      const usdQuote = await gatewayV3.getLockedQuote(orderId, await mUSD.getAddress());
      expect(usdQuote.principalIn).to.equal(exactAmountOut);
      expect(usdQuote.platformFee).to.equal(SAME_TOKEN_FEE_USD);
      expect(usdQuote.totalDebit).to.equal(exactAmountOut + SAME_TOKEN_FEE_USD);

      const eurQuote = await gatewayV3.getLockedQuote(orderId, await mEUR.getAddress());
      const expectedEurPrincipal = ceilDiv(exactAmountOut * RATE_PRECISION, RATE_MEUR_TO_MUSD);
      const expectedEurFee = ceilDiv(CROSS_TOKEN_FEE_USD * RATE_PRECISION, RATE_MEUR_TO_MUSD);
      expect(eurQuote.principalIn).to.equal(expectedEurPrincipal);
      expect(eurQuote.platformFee).to.equal(expectedEurFee);
      expect(eurQuote.totalDebit).to.equal(expectedEurPrincipal + expectedEurFee);
    });

    it("Should allow delegated POS registrar authorized by merchant, while blocking unauthorized creators & overwrites", async function () {
      const orderId = ethers.id("BP-V3-AUTH-001");
      const deadline = (await time.latest()) + 900;

      await expect(
        gatewayV3
          .connect(unauthorized)
          .registerInvoice(
            orderId,
            merchant.address,
            await mUSD.getAddress(),
            ethers.parseUnits("10", 18),
            deadline,
            "Unauthorized"
          )
      ).to.be.revertedWith("Unauthorized invoice registrar");

      await gatewayV3.connect(merchant).setRegistrarAuthorization(authorizedPos.address, true);

      await expect(
        gatewayV3
          .connect(authorizedPos)
          .registerInvoice(
            orderId,
            merchant.address,
            await mUSD.getAddress(),
            ethers.parseUnits("10", 18),
            deadline,
            "POS Terminal"
          )
      ).to.emit(gatewayV3, "InvoiceRegistered");

      // Prevent overwrite of existing orderId even by the merchant
      await expect(
        gatewayV3
          .connect(merchant)
          .registerInvoice(
            orderId,
            merchant.address,
            await mUSD.getAddress(),
            ethers.parseUnits("999", 18),
            deadline,
            "Overwrite Attempt"
          )
      ).to.be.revertedWith("Order already registered");
    });

    it("Should keep locked quotes immutable even after admin mutates mockRates", async function () {
      const orderId = ethers.id("BP-V3-LOCK-IMMUTABLE");
      const exactAmountOut = ethers.parseUnits("100", 18);
      const deadline = (await time.latest()) + 900;

      await gatewayV3
        .connect(merchant)
        .registerInvoice(
          orderId,
          merchant.address,
          await mUSD.getAddress(),
          exactAmountOut,
          deadline,
          "Locked Quote Test"
        );

      const quoteBefore = await gatewayV3.getLockedQuote(orderId, await mEUR.getAddress());

      // Admin dramatically changes mock rate mEUR -> mUSD (e.g., halves value)
      await gatewayV3.setMockRate(await mEUR.getAddress(), await mUSD.getAddress(), 5000);

      const quoteAfter = await gatewayV3.getLockedQuote(orderId, await mEUR.getAddress());
      expect(quoteAfter.totalDebit).to.equal(quoteBefore.totalDebit);

      // Customer pays using ORIGINAL locked quote amount (ignores post-registration rate drop)
      const gwAddr = await gatewayV3.getAddress();
      await mEUR.connect(customer).approve(gwAddr, quoteBefore.totalDebit);

      const treasuryEurBefore = await mEUR.balanceOf(treasury.address);
      const merchantUsdBefore = await mUSD.balanceOf(merchant.address);

      await expect(
        gatewayV3.connect(customer).payRegisteredInvoice(orderId, await mEUR.getAddress())
      ).to.emit(gatewayV3, "InvoiceSettled");

      expect((await mUSD.balanceOf(merchant.address)) - merchantUsdBefore).to.equal(exactAmountOut);
      expect((await mEUR.balanceOf(treasury.address)) - treasuryEurBefore).to.equal(
        quoteBefore.platformFee
      );
    });
  });

  describe("4. Atomic Fee Collection Across Same-Token & Cross-Token Payments", function () {
    it("Should settle same-token transfer and transfer exact 0.05 mUSD fee to treasury", async function () {
      const orderId = ethers.id("BP-V3-SAME-MUSD");
      const exactAmountOut = ethers.parseUnits("250", 18);
      const deadline = (await time.latest()) + 900;
      const addrUSD = await mUSD.getAddress();

      await gatewayV3
        .connect(merchant)
        .registerInvoice(orderId, merchant.address, addrUSD, exactAmountOut, deadline, "Transfer");

      const q = await gatewayV3.getLockedQuote(orderId, addrUSD);
      await mUSD.connect(customer).approve(await gatewayV3.getAddress(), q.totalDebit);

      const custBefore = await mUSD.balanceOf(customer.address);
      const merchBefore = await mUSD.balanceOf(merchant.address);
      const treasBefore = await mUSD.balanceOf(treasury.address);

      await gatewayV3.connect(customer).payRegisteredInvoice(orderId, addrUSD);

      expect(custBefore - (await mUSD.balanceOf(customer.address))).to.equal(
        exactAmountOut + SAME_TOKEN_FEE_USD
      );
      expect((await mUSD.balanceOf(merchant.address)) - merchBefore).to.equal(exactAmountOut);
      expect((await mUSD.balanceOf(treasury.address)) - treasBefore).to.equal(SAME_TOKEN_FEE_USD);
    });

    it("Should settle cross-token swap (mJPY -> mEUR) and credit locked principal + treasury fee", async function () {
      const orderId = ethers.id("BP-V3-CROSS-JPY-EUR");
      const exactAmountOut = ethers.parseUnits("50", 18);
      const deadline = (await time.latest()) + 900;
      const addrJPY = await mJPY.getAddress();
      const addrEUR = await mEUR.getAddress();

      await gatewayV3
        .connect(merchant)
        .registerInvoice(orderId, merchant.address, addrEUR, exactAmountOut, deadline, "Cross Swap");

      const q = await gatewayV3.getLockedQuote(orderId, addrJPY);
      await mJPY.connect(customer).approve(await gatewayV3.getAddress(), q.totalDebit);

      const custJpyBefore = await mJPY.balanceOf(customer.address);
      const merchEurBefore = await mEUR.balanceOf(merchant.address);
      const treasJpyBefore = await mJPY.balanceOf(treasury.address);

      await gatewayV3.connect(customer).payRegisteredInvoice(orderId, addrJPY);

      expect(custJpyBefore - (await mJPY.balanceOf(customer.address))).to.equal(q.totalDebit);
      expect((await mEUR.balanceOf(merchant.address)) - merchEurBefore).to.equal(exactAmountOut);
      expect((await mJPY.balanceOf(treasury.address)) - treasJpyBefore).to.equal(q.platformFee);
    });
  });

  describe("5. Replay, Expiry, Liquidity, Unsupported Token & Pause Guards", function () {
    it("Should reject settlement of unregistered, replayed, cancelled, or expired invoices", async function () {
      const unknownOrder = ethers.id("BP-UNKNOWN");
      await expect(
        gatewayV3.connect(customer).payRegisteredInvoice(unknownOrder, await mUSD.getAddress())
      ).to.be.revertedWith("Invoice not registered");

      const orderId = ethers.id("BP-REPLAY");
      const deadline = (await time.latest()) + 600;
      const addrUSD = await mUSD.getAddress();
      await gatewayV3
        .connect(merchant)
        .registerInvoice(orderId, merchant.address, addrUSD, ethers.parseUnits("10", 18), deadline, "");

      const q = await gatewayV3.getLockedQuote(orderId, addrUSD);
      await mUSD.connect(customer).approve(await gatewayV3.getAddress(), q.totalDebit * 2n);
      await gatewayV3.connect(customer).payRegisteredInvoice(orderId, addrUSD);

      await expect(
        gatewayV3.connect(customer).payRegisteredInvoice(orderId, addrUSD)
      ).to.be.revertedWith("Order already processed");

      const cancelledOrder = ethers.id("BP-CANCELLED");
      await gatewayV3
        .connect(merchant)
        .registerInvoice(cancelledOrder, merchant.address, addrUSD, ethers.parseUnits("10", 18), deadline, "");
      await gatewayV3.connect(merchant).cancelInvoice(cancelledOrder);
      await expect(
        gatewayV3.connect(customer).payRegisteredInvoice(cancelledOrder, addrUSD)
      ).to.be.revertedWith("Invoice cancelled");

      const expiringOrder = ethers.id("BP-EXPIRING");
      await gatewayV3
        .connect(merchant)
        .registerInvoice(expiringOrder, merchant.address, addrUSD, ethers.parseUnits("10", 18), deadline, "");
      await time.increaseTo(deadline + 1);
      await expect(
        gatewayV3.connect(customer).payRegisteredInvoice(expiringOrder, addrUSD)
      ).to.be.revertedWith("Invoice expired");
    });

    it("Should reject unsupported tokens and zero amounts cleanly", async function () {
      const orderId = ethers.id("BP-UNSUP");
      const deadline = (await time.latest()) + 900;

      await expect(
        gatewayV3
          .connect(merchant)
          .registerInvoice(
            orderId,
            merchant.address,
            await unsupportedToken.getAddress(),
            ethers.parseUnits("10", 18),
            deadline,
            ""
          )
      ).to.be.revertedWith("Unsupported output token");

      await expect(
        gatewayV3
          .connect(merchant)
          .registerInvoice(orderId, merchant.address, await mUSD.getAddress(), 0, deadline, "")
      ).to.be.revertedWith("Amount must be greater than 0");

      await gatewayV3
        .connect(merchant)
        .registerInvoice(
          orderId,
          merchant.address,
          await mUSD.getAddress(),
          ethers.parseUnits("10", 18),
          deadline,
          ""
        );

      await expect(
        gatewayV3
          .connect(customer)
          .payRegisteredInvoice(orderId, await unsupportedToken.getAddress())
      ).to.be.revertedWith("Unsupported input token");
    });

    it("Should revert atomically with zero fee collection when pool liquidity is insufficient", async function () {
      const CoinSwapPaymentV3 = await ethers.getContractFactory("CoinSwapPaymentV3");
      const thinGateway = await CoinSwapPaymentV3.deploy(
        owner.address,
        treasury.address,
        await mUSD.getAddress(),
        [await mUSD.getAddress(), await mEUR.getAddress()]
      );
      await thinGateway.setMockRate(await mUSD.getAddress(), await mEUR.getAddress(), RATE_MUSD_TO_MEUR);
      await thinGateway.setMockRate(await mEUR.getAddress(), await mUSD.getAddress(), RATE_MEUR_TO_MUSD);

      const orderId = ethers.id("BP-THIN-LIQUIDITY");
      const deadline = (await time.latest()) + 900;
      await thinGateway
        .connect(merchant)
        .registerInvoice(
          orderId,
          merchant.address,
          await mEUR.getAddress(),
          ethers.parseUnits("500", 18),
          deadline,
          "No Liquidity"
        );

      const q = await thinGateway.getLockedQuote(orderId, await mUSD.getAddress());
      await mUSD.connect(customer).approve(await thinGateway.getAddress(), q.totalDebit);

      const treasBefore = await mUSD.balanceOf(treasury.address);
      const custBefore = await mUSD.balanceOf(customer.address);

      await expect(
        thinGateway.connect(customer).payRegisteredInvoice(orderId, await mUSD.getAddress())
      ).to.be.revertedWith("Insufficient mock pool liquidity");

      expect(await mUSD.balanceOf(treasury.address)).to.equal(treasBefore);
      expect(await mUSD.balanceOf(customer.address)).to.equal(custBefore);
      expect(await thinGateway.isOrderProcessed(orderId)).to.equal(false);
    });

    it("Should honor owner pause/unpause controls for both registration and payment", async function () {
      const orderId = ethers.id("BP-PAUSE");
      const deadline = (await time.latest()) + 900;
      await gatewayV3.pause();

      await expect(
        gatewayV3
          .connect(merchant)
          .registerInvoice(
            orderId,
            merchant.address,
            await mUSD.getAddress(),
            ethers.parseUnits("10", 18),
            deadline,
            ""
          )
      ).to.be.revertedWithCustomError(gatewayV3, "EnforcedPause");

      await gatewayV3.unpause();
      await gatewayV3
        .connect(merchant)
        .registerInvoice(
          orderId,
          merchant.address,
          await mUSD.getAddress(),
          ethers.parseUnits("10", 18),
          deadline,
          ""
        );

      await gatewayV3.pause();
      await expect(
        gatewayV3.connect(customer).payRegisteredInvoice(orderId, await mUSD.getAddress())
      ).to.be.revertedWithCustomError(gatewayV3, "EnforcedPause");
    });
  });
});
