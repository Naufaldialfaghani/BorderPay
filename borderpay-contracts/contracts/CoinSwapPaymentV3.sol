// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title CoinSwapPaymentV3
 * @notice Academic Ethereum Sepolia Testnet multi-currency POS settlement gateway
 *         with immutable per-invoice quote locking and fixed atomic platform fees.
 * @dev Preserves existing V2 deployments at a separate address. Mock tokens only;
 *      not intended for real mainnet currency or real fee collection.
 */
contract CoinSwapPaymentV3 is Ownable, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant RATE_PRECISION = 10000;
    uint256 public constant FEE_POLICY_VERSION = 1;
    // Fixed platform fees denominated in USD-equivalent mock units (18 decimals)
    uint256 public constant SAME_TOKEN_FEE_USD = 5e16; // 0.05 mUSD-equivalent
    uint256 public constant CROSS_TOKEN_FEE_USD = 10e16; // 0.10 mUSD-equivalent

    address public immutable usdReferenceToken;
    address public treasury;

    struct RegisteredInvoice {
        bytes32 orderId;
        address creator;
        address receiver;
        address tokenOut;
        uint256 exactAmountOut;
        uint256 createdAt;
        uint256 deadline;
        uint256 feePolicyVersion;
        string metadataRef;
        bool exists;
        bool settled;
        bool cancelled;
        address settledTokenIn;
        uint256 settledPrincipalIn;
        uint256 settledFeeIn;
        uint256 settledAt;
    }

    struct LockedQuote {
        uint256 principalIn;
        uint256 platformFee;
        uint256 totalDebit;
        uint256 lockedRate;
        uint256 feeRateToUsd;
        bool available;
    }

    mapping(address => bool) public supportedTokens;
    address[] private supportedTokenList;
    mapping(address => bool) private tokenEverAdded;

    // mockRates[tokenIn][tokenOut] scaled by RATE_PRECISION (10000 = 1.0000)
    mapping(address => mapping(address => uint256)) public mockRates;

    // Recipient => Registrar => Authorized
    mapping(address => mapping(address => bool)) public authorizedRegistrars;

    mapping(bytes32 => RegisteredInvoice) private invoices;
    mapping(bytes32 => mapping(address => LockedQuote)) private lockedQuotes;
    mapping(bytes32 => address[]) private invoiceTokenList;

    event TreasuryUpdated(address indexed oldTreasury, address indexed newTreasury);
    event SupportedTokenUpdated(address indexed token, bool enabled);
    event MockRateUpdated(address indexed tokenIn, address indexed tokenOut, uint256 newRate);
    event RegistrarAuthorizationUpdated(
        address indexed receiver,
        address indexed registrar,
        bool allowed
    );
    event InvoiceRegistered(
        bytes32 indexed orderId,
        address indexed creator,
        address indexed receiver,
        address tokenOut,
        uint256 exactAmountOut,
        uint256 deadline,
        uint256 feePolicyVersion,
        string metadataRef
    );
    event InvoiceQuoteLocked(
        bytes32 indexed orderId,
        address indexed tokenIn,
        uint256 principalIn,
        uint256 platformFee,
        uint256 totalDebit,
        uint256 lockedRate,
        uint256 feeRateToUsd
    );
    event InvoiceCancelled(
        bytes32 indexed orderId,
        address indexed cancelledBy,
        uint256 timestamp
    );
    event InvoiceSettled(
        bytes32 indexed orderId,
        address indexed payer,
        address indexed receiver,
        address tokenIn,
        address tokenOut,
        uint256 principalIn,
        uint256 platformFee,
        uint256 totalDebit,
        uint256 exactAmountOut,
        uint256 timestamp
    );
    event LiquidityAllocated(address indexed token, address indexed sender, uint256 amount);
    event LiquidityRebalanced(address indexed token, address indexed to, uint256 amount);

    constructor(
        address initialOwner,
        address initialTreasury,
        address _usdReferenceToken,
        address[] memory initialSupportedTokens
    ) Ownable(initialOwner) {
        require(initialTreasury != address(0), "Invalid treasury address");
        require(_usdReferenceToken != address(0), "Invalid USD reference token");

        treasury = initialTreasury;
        usdReferenceToken = _usdReferenceToken;

        _setSupportedToken(_usdReferenceToken, true);
        for (uint256 i = 0; i < initialSupportedTokens.length; i++) {
            address tok = initialSupportedTokens[i];
            if (tok != address(0) && !supportedTokens[tok]) {
                _setSupportedToken(tok, true);
            }
        }
    }

    function setTreasury(address newTreasury) external onlyOwner {
        require(newTreasury != address(0), "Invalid treasury address");
        address prev = treasury;
        treasury = newTreasury;
        emit TreasuryUpdated(prev, newTreasury);
    }

    function setSupportedToken(address token, bool enabled) external onlyOwner {
        require(token != address(0), "Invalid token address");
        if (!enabled) {
            require(token != usdReferenceToken, "Cannot disable USD reference token");
        }
        _setSupportedToken(token, enabled);
    }

    function _setSupportedToken(address token, bool enabled) internal {
        supportedTokens[token] = enabled;
        if (!tokenEverAdded[token]) {
            tokenEverAdded[token] = true;
            supportedTokenList.push(token);
        }
        emit SupportedTokenUpdated(token, enabled);
    }

    function getSupportedTokens() external view returns (address[] memory) {
        uint256 count = 0;
        for (uint256 i = 0; i < supportedTokenList.length; i++) {
            if (supportedTokens[supportedTokenList[i]]) {
                count++;
            }
        }
        address[] memory active = new address[](count);
        uint256 idx = 0;
        for (uint256 i = 0; i < supportedTokenList.length; i++) {
            address tok = supportedTokenList[i];
            if (supportedTokens[tok]) {
                active[idx++] = tok;
            }
        }
        return active;
    }

    function setMockRate(address tokenIn, address tokenOut, uint256 rate) external onlyOwner {
        require(supportedTokens[tokenIn] && supportedTokens[tokenOut], "Unsupported token");
        require(tokenIn != tokenOut, "Cannot set rate for same token");
        require(rate > 0, "Rate must be positive");
        mockRates[tokenIn][tokenOut] = rate;
        emit MockRateUpdated(tokenIn, tokenOut, rate);
    }

    function setRegistrarAuthorization(address registrar, bool allowed) external {
        require(registrar != address(0), "Invalid registrar address");
        authorizedRegistrars[msg.sender][registrar] = allowed;
        emit RegistrarAuthorizationUpdated(msg.sender, registrar, allowed);
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    function quoteSwap(
        address tokenIn,
        address tokenOut,
        uint256 amountIn
    ) public view returns (uint256) {
        if (tokenIn == tokenOut) return amountIn;
        uint256 rate = mockRates[tokenIn][tokenOut];
        require(rate > 0, "Swap pair rate not configured");
        return (amountIn * rate) / RATE_PRECISION;
    }

    function quoteRequiredIn(
        address tokenIn,
        address tokenOut,
        uint256 amountOut
    ) public view returns (uint256) {
        if (tokenIn == tokenOut) return amountOut;
        uint256 rate = mockRates[tokenIn][tokenOut];
        require(rate > 0, "Swap pair rate not configured");
        return ((amountOut * RATE_PRECISION) + rate - 1) / rate;
    }

    /**
     * @notice Converts a fixed mUSD-equivalent fee into `tokenIn` using ceiling division.
     */
    function quotePlatformFee(
        address tokenIn,
        address tokenOut
    ) public view returns (uint256 feeAmount, uint256 feeRateToUsd) {
        require(supportedTokens[tokenIn] && supportedTokens[tokenOut], "Unsupported token");
        uint256 usdFee = tokenIn == tokenOut ? SAME_TOKEN_FEE_USD : CROSS_TOKEN_FEE_USD;

        if (tokenIn == usdReferenceToken) {
            return (usdFee, RATE_PRECISION);
        }

        uint256 rateToUsd = mockRates[tokenIn][usdReferenceToken];
        require(rateToUsd > 0, "Fee conversion rate to mUSD not configured");
        uint256 feeCeil = ((usdFee * RATE_PRECISION) + rateToUsd - 1) / rateToUsd;
        return (feeCeil, rateToUsd);
    }

    function _computeQuoteForPair(
        address tokenIn,
        address tokenOut,
        uint256 exactAmountOut
    ) internal view returns (LockedQuote memory) {
        bool sameToken = tokenIn == tokenOut;
        uint256 lockedRate = sameToken ? RATE_PRECISION : mockRates[tokenIn][tokenOut];
        if (!sameToken && lockedRate == 0) {
            return LockedQuote(0, 0, 0, 0, 0, false);
        }

        uint256 feeRateToUsd = tokenIn == usdReferenceToken
            ? RATE_PRECISION
            : mockRates[tokenIn][usdReferenceToken];
        if (feeRateToUsd == 0) {
            return LockedQuote(0, 0, 0, 0, 0, false);
        }

        uint256 principalIn = sameToken
            ? exactAmountOut
            : ((exactAmountOut * RATE_PRECISION) + lockedRate - 1) / lockedRate;
        uint256 usdFee = sameToken ? SAME_TOKEN_FEE_USD : CROSS_TOKEN_FEE_USD;
        uint256 platformFee = tokenIn == usdReferenceToken
            ? usdFee
            : ((usdFee * RATE_PRECISION) + feeRateToUsd - 1) / feeRateToUsd;

        return
            LockedQuote({
                principalIn: principalIn,
                platformFee: platformFee,
                totalDebit: principalIn + platformFee,
                lockedRate: lockedRate,
                feeRateToUsd: feeRateToUsd,
                available: true
            });
    }

    function previewRegistrationQuotes(
        address tokenOut,
        uint256 exactAmountOut
    ) external view returns (address[] memory tokens, LockedQuote[] memory quotes) {
        require(supportedTokens[tokenOut], "Unsupported output token");
        require(exactAmountOut > 0, "Amount must be greater than 0");

        uint256 activeCount = 0;
        for (uint256 i = 0; i < supportedTokenList.length; i++) {
            if (supportedTokens[supportedTokenList[i]]) {
                activeCount++;
            }
        }

        tokens = new address[](activeCount);
        quotes = new LockedQuote[](activeCount);
        uint256 idx = 0;
        for (uint256 i = 0; i < supportedTokenList.length; i++) {
            address tok = supportedTokenList[i];
            if (supportedTokens[tok]) {
                tokens[idx] = tok;
                quotes[idx] = _computeQuoteForPair(tok, tokenOut, exactAmountOut);
                idx++;
            }
        }
    }

    /**
     * @notice Registers an invoice and permanently locks quotes across all configured input tokens.
     *         Caller must be `receiver` or explicitly authorized via `setRegistrarAuthorization`.
     */
    function registerInvoice(
        bytes32 orderId,
        address receiver,
        address tokenOut,
        uint256 exactAmountOut,
        uint256 deadline,
        string calldata metadataRef
    ) external whenNotPaused nonReentrant {
        require(orderId != bytes32(0), "Invalid orderId");
        require(!invoices[orderId].exists, "Order already registered");
        require(receiver != address(0), "Invalid receiver address");
        require(
            msg.sender == receiver || authorizedRegistrars[receiver][msg.sender],
            "Unauthorized invoice registrar"
        );
        require(supportedTokens[tokenOut], "Unsupported output token");
        require(exactAmountOut > 0, "Amount must be greater than 0");
        require(deadline > block.timestamp, "Invalid expiration deadline");

        // Ensure the requested output token itself has a valid fee conversion path
        LockedQuote memory selfQuote = _computeQuoteForPair(tokenOut, tokenOut, exactAmountOut);
        require(selfQuote.available, "Missing fee rate for output token");

        invoices[orderId] = RegisteredInvoice({
            orderId: orderId,
            creator: msg.sender,
            receiver: receiver,
            tokenOut: tokenOut,
            exactAmountOut: exactAmountOut,
            createdAt: block.timestamp,
            deadline: deadline,
            feePolicyVersion: FEE_POLICY_VERSION,
            metadataRef: metadataRef,
            exists: true,
            settled: false,
            cancelled: false,
            settledTokenIn: address(0),
            settledPrincipalIn: 0,
            settledFeeIn: 0,
            settledAt: 0
        });

        emit InvoiceRegistered(
            orderId,
            msg.sender,
            receiver,
            tokenOut,
            exactAmountOut,
            deadline,
            FEE_POLICY_VERSION,
            metadataRef
        );

        for (uint256 i = 0; i < supportedTokenList.length; i++) {
            address tokIn = supportedTokenList[i];
            if (!supportedTokens[tokIn]) continue;

            LockedQuote memory q = _computeQuoteForPair(tokIn, tokenOut, exactAmountOut);
            if (!q.available) continue;

            lockedQuotes[orderId][tokIn] = q;
            invoiceTokenList[orderId].push(tokIn);

            emit InvoiceQuoteLocked(
                orderId,
                tokIn,
                q.principalIn,
                q.platformFee,
                q.totalDebit,
                q.lockedRate,
                q.feeRateToUsd
            );
        }
    }

    function cancelInvoice(bytes32 orderId) external {
        RegisteredInvoice storage inv = invoices[orderId];
        require(inv.exists, "Invoice not registered");
        require(
            msg.sender == inv.receiver || msg.sender == inv.creator,
            "Not authorized to cancel"
        );
        require(!inv.settled, "Order already settled");
        require(!inv.cancelled, "Invoice already cancelled");

        inv.cancelled = true;
        emit InvoiceCancelled(orderId, msg.sender, block.timestamp);
    }

    /**
     * @notice Settles an active registered invoice using the locked principal and fixed fee
     *         recorded at registration time, regardless of later mockRate changes.
     */
    function payRegisteredInvoice(
        bytes32 orderId,
        address tokenIn
    ) external whenNotPaused nonReentrant {
        RegisteredInvoice storage inv = invoices[orderId];
        require(inv.exists, "Invoice not registered");
        require(!inv.settled, "Order already processed");
        require(!inv.cancelled, "Invoice cancelled");
        require(block.timestamp <= inv.deadline, "Invoice expired");
        require(supportedTokens[tokenIn], "Unsupported input token");

        LockedQuote storage quote = lockedQuotes[orderId][tokenIn];
        require(quote.available && quote.totalDebit > 0, "Quote not locked for token");

        inv.settled = true;
        inv.settledTokenIn = tokenIn;
        inv.settledPrincipalIn = quote.principalIn;
        inv.settledFeeIn = quote.platformFee;
        inv.settledAt = block.timestamp;

        IERC20(tokenIn).safeTransferFrom(msg.sender, address(this), quote.totalDebit);

        if (tokenIn == inv.tokenOut) {
            IERC20(inv.tokenOut).safeTransfer(inv.receiver, inv.exactAmountOut);
            IERC20(tokenIn).safeTransfer(treasury, quote.platformFee);
        } else {
            uint256 poolBalance = IERC20(inv.tokenOut).balanceOf(address(this));
            require(poolBalance >= inv.exactAmountOut, "Insufficient mock pool liquidity");
            IERC20(inv.tokenOut).safeTransfer(inv.receiver, inv.exactAmountOut);
            IERC20(tokenIn).safeTransfer(treasury, quote.platformFee);
        }

        emit InvoiceSettled(
            orderId,
            msg.sender,
            inv.receiver,
            tokenIn,
            inv.tokenOut,
            quote.principalIn,
            quote.platformFee,
            quote.totalDebit,
            inv.exactAmountOut,
            block.timestamp
        );
    }

    function isOrderProcessed(bytes32 orderId) external view returns (bool) {
        return invoices[orderId].settled;
    }

    function getInvoice(bytes32 orderId) external view returns (RegisteredInvoice memory) {
        return invoices[orderId];
    }

    function getLockedQuote(
        bytes32 orderId,
        address tokenIn
    ) external view returns (LockedQuote memory) {
        return lockedQuotes[orderId][tokenIn];
    }

    function getLockedQuotesForInvoice(
        bytes32 orderId
    ) external view returns (address[] memory tokens, LockedQuote[] memory quotes) {
        address[] storage list = invoiceTokenList[orderId];
        uint256 len = list.length;
        tokens = new address[](len);
        quotes = new LockedQuote[](len);
        for (uint256 i = 0; i < len; i++) {
            address tok = list[i];
            tokens[i] = tok;
            quotes[i] = lockedQuotes[orderId][tok];
        }
    }

    function depositLiquidity(address token, uint256 amount) external onlyOwner {
        require(supportedTokens[token], "Unsupported token");
        require(amount > 0, "Amount must be greater than 0");
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        emit LiquidityAllocated(token, msg.sender, amount);
    }

    function rebalanceLiquidity(address token, uint256 amount, address to) external onlyOwner {
        require(to != address(0), "Invalid recipient");
        require(amount > 0, "Amount must be greater than 0");
        IERC20(token).safeTransfer(to, amount);
        emit LiquidityRebalanced(token, to, amount);
    }
}
