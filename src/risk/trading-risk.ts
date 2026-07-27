import {
  Decimal,
} from "decimal.js";

type NumericInput =
  | string
  | number
  | Decimal;

type OptionalNumericInput =
  | NumericInput
  | null
  | undefined;

export type TradingRiskLimits = {
  allowedSymbols:
    readonly string[];

  allowedOrderTypes:
    readonly string[];

  allowedTimeInForce:
    readonly string[];

  allowedLeverage:
    readonly number[];

  minAvailableBalance:
    NumericInput;

  maxOrderNotional:
    NumericInput;

  maxGrossNotional:
    NumericInput;

  maxOpenOrders:
    number;

  maxPositionCount:
    number;

  maxMarketDataAgeMs:
    number;

  minDistanceBps:
    NumericInput;

  maxDistanceBps:
    NumericInput;

  maxOrderMarginPct:
    NumericInput;

  maxTotalMarginPct:
    NumericInput;

  minLongLiquidationDistancePct:
    NumericInput;

  minShortLiquidationDistancePct:
    NumericInput;

  maxDailyLossPct:
    NumericInput;

  maxConsecutiveLosses:
    number;

  requireFlatAccount:
    boolean;

  requireStopLoss:
    boolean;

  requireSelfTradePrevention:
    boolean;
};

export type TradingRiskInput = {
  symbol: string;

  side:
    | "BUY"
    | "SELL";

  orderType: string;

  timeInForce: string;

  reduceOnly: boolean;

  price:
    NumericInput;

  size:
    NumericInput;

  orderNotional:
    NumericInput;

  distanceBps:
    NumericInput;

  marketDataAgeMs:
    number;

  leverage?:
    OptionalNumericInput;

  stopLoss?: {
    present: boolean;

    price?:
      OptionalNumericInput;
  } | null;

  liquidationPrice?:
    OptionalNumericInput;

  flatEntryLiquidationProtection?:
    boolean;

  selfTradePrevention?:
    boolean;

  performance?: {
    dailyRealizedPnl?:
      OptionalNumericInput;

    consecutiveLosses?:
      number |
      null;
  } | null;

  account: {
    availableBalance:
      NumericInput;

    grossNotional:
      NumericInput;

    marginUsed:
      NumericInput;

    positionCount:
      number;

    openOrderCount:
      number;

    agentAuthorized:
      boolean;
  };
};

export type TradingRiskDecision = {
  allowed: boolean;

  violations:
    string[];

  metrics: {
    symbol: string;

    side:
      | "BUY"
      | "SELL";

    orderNotional:
      string;

    existingGrossNotional:
      string;

    projectedGrossNotional:
      string;

    availableBalance:
      string;

    marginUsed:
      string;

    leverage:
      string |
      null;

    proposedOrderMargin:
      string |
      null;

    maxOrderMargin:
      string;

    projectedMarginUsed:
      string |
      null;

    maxTotalMargin:
      string;

    openOrderCount:
      number;

    positionCount:
      number;

    marketDataAgeMs:
      number;

    distanceBps:
      string;

    stopLossPresent:
      boolean;

    stopLossPrice:
      string |
      null;

    liquidationPrice:
      string |
      null;

    liquidationDistancePct:
      string |
      null;

    liquidationMode:
      | "actual"
      | "flat-entry"
      | "unavailable";

    selfTradePrevention:
      boolean;

    dailyRealizedPnl:
      string |
      null;

    dailyLossPct:
      string |
      null;

    consecutiveLosses:
      number |
      null;
  };
};

export const DEFAULT_TESTNET_RISK_LIMITS:
  TradingRiskLimits = {
    allowedSymbols: [
      "BTC-USD",
    ],

    allowedOrderTypes: [
      "LIMIT",
    ],

    allowedTimeInForce: [
      "ALO",
    ],

    allowedLeverage: [
      2,
      3,
    ],

    minAvailableBalance:
      "100",

    maxOrderNotional:
      "3",

    maxGrossNotional:
      "10",

    maxOpenOrders:
      1,

    maxPositionCount:
      2,

    maxMarketDataAgeMs:
      15_000,

    minDistanceBps:
      "10",

    maxDistanceBps:
      "200",

    maxOrderMarginPct:
      "2",

    maxTotalMarginPct:
      "10",

    minLongLiquidationDistancePct:
      "30",

    minShortLiquidationDistancePct:
      "50",

    maxDailyLossPct:
      "2",

    maxConsecutiveLosses:
      3,

    requireFlatAccount:
      false,

    requireStopLoss:
      true,

    requireSelfTradePrevention:
      true,
  };

function decimal(
  value: NumericInput
): Decimal {
  return new Decimal(
    value
  );
}

function optionalDecimal(
  value: OptionalNumericInput
): Decimal | null {
  if (
    value ===
      null ||
    value ===
      undefined
  ) {
    return null;
  }

  try {
    const result =
      new Decimal(
        value
      );

    return result.isFinite()
      ? result
      : null;
  } catch {
    return null;
  }
}

function addViolation(
  violations: string[],
  condition: boolean,
  code: string
): void {
  if (
    condition
  ) {
    violations.push(
      code
    );
  }
}

function isAllowedLeverage(
  leverage: Decimal | null,
  allowedLeverage:
    readonly number[]
): boolean {
  if (
    leverage ===
      null ||
    !leverage.isInteger() ||
    leverage.lte(0)
  ) {
    return false;
  }

  return allowedLeverage.some(
    (allowed) =>
      leverage.eq(
        allowed
      )
  );
}

export function evaluateTradingRisk(
  input: TradingRiskInput,
  limits:
    TradingRiskLimits =
      DEFAULT_TESTNET_RISK_LIMITS
): TradingRiskDecision {
  const violations:
    string[] = [];

  const price =
    decimal(
      input.price
    );

  const size =
    decimal(
      input.size
    );

  const orderNotional =
    decimal(
      input.orderNotional
    );

  const calculatedNotional =
    price.mul(
      size
    );

  const availableBalance =
    decimal(
      input.account
        .availableBalance
    );

  const existingGrossNotional =
    decimal(
      input.account
        .grossNotional
    ).abs();

  const projectedGrossNotional =
    existingGrossNotional
      .plus(
        orderNotional.abs()
      );

  const marginUsed =
    decimal(
      input.account
        .marginUsed
    );

  const distanceBps =
    decimal(
      input.distanceBps
    );

  const leverage =
    optionalDecimal(
      input.leverage
    );

  const stopLossPresent =
    input.stopLoss
      ?.present ===
    true;

  const stopLossPrice =
    optionalDecimal(
      input.stopLoss
        ?.price
    );

  const liquidationPrice =
    optionalDecimal(
      input
        .liquidationPrice
    );

  const flatEntryLiquidationProtectionRequested =
    input
      .flatEntryLiquidationProtection ===
    true;

  const dailyRealizedPnl =
    optionalDecimal(
      input.performance
        ?.dailyRealizedPnl
    );

  const consecutiveLosses =
    input.performance
      ?.consecutiveLosses ??
    null;

  const minAvailableBalance =
    decimal(
      limits
        .minAvailableBalance
    );

  const maxOrderNotional =
    decimal(
      limits
        .maxOrderNotional
    );

  const maxGrossNotional =
    decimal(
      limits
        .maxGrossNotional
    );

  const minDistanceBps =
    decimal(
      limits
        .minDistanceBps
    );

  const maxDistanceBps =
    decimal(
      limits
        .maxDistanceBps
    );

  const maxOrderMarginPct =
    decimal(
      limits
        .maxOrderMarginPct
    );

  const maxTotalMarginPct =
    decimal(
      limits
        .maxTotalMarginPct
    );

  const maxOrderMargin =
    availableBalance
      .mul(
        maxOrderMarginPct
      )
      .div(
        100
      );

  const maxTotalMargin =
    availableBalance
      .mul(
        maxTotalMarginPct
      )
      .div(
        100
      );

  const leverageAllowed =
    isAllowedLeverage(
      leverage,
      limits
        .allowedLeverage
    );

  const proposedOrderMargin =
    leverageAllowed &&
    leverage !==
      null
      ? orderNotional
          .abs()
          .div(
            leverage
          )
      : null;

  const projectedMarginUsed =
    proposedOrderMargin ===
      null
      ? null
      : marginUsed.plus(
          proposedOrderMargin
        );

  const accountFlatForFirstEntry =
    input.account
      .positionCount ===
      0 &&
    input.account
      .openOrderCount ===
      0 &&
    existingGrossNotional.eq(
      0
    ) &&
    marginUsed.eq(
      0
    );

  const flatEntryLiquidationProtectionValid =
    flatEntryLiquidationProtectionRequested &&
    accountFlatForFirstEntry &&
    !input.reduceOnly &&
    leverageAllowed &&
    proposedOrderMargin !==
      null &&
    proposedOrderMargin.lte(
      maxOrderMargin
    ) &&
    projectedMarginUsed !==
      null &&
    projectedMarginUsed.lte(
      maxTotalMargin
    );

  const liquidationMode:
    | "actual"
    | "flat-entry"
    | "unavailable" =
      liquidationPrice !==
        null
        ? "actual"
        : flatEntryLiquidationProtectionValid
          ? "flat-entry"
          : "unavailable";

  let liquidationDistancePct:
    Decimal | null =
      null;

  if (
    liquidationPrice !==
      null &&
    price.isFinite() &&
    price.gt(0)
  ) {
    liquidationDistancePct =
      input.side ===
      "BUY"
        ? price
            .minus(
              liquidationPrice
            )
            .div(
              price
            )
            .mul(
              100
            )
        : liquidationPrice
            .minus(
              price
            )
            .div(
              price
            )
            .mul(
              100
            );
  }

  let dailyLossPct:
    Decimal | null =
      null;

  if (
    dailyRealizedPnl !==
      null &&
    availableBalance
      .isFinite() &&
    availableBalance.gt(
      0
    )
  ) {
    dailyLossPct =
      Decimal.min(
        dailyRealizedPnl,
        0
      )
        .abs()
        .div(
          availableBalance
        )
        .mul(
          100
        );
  }

  addViolation(
    violations,
    !limits
      .allowedSymbols
      .includes(
        input.symbol
      ),
    "symbol-not-allowed"
  );

  addViolation(
    violations,
    !limits
      .allowedOrderTypes
      .includes(
        input.orderType
      ),
    "order-type-not-allowed"
  );

  addViolation(
    violations,
    !limits
      .allowedTimeInForce
      .includes(
        input.timeInForce
      ),
    "time-in-force-not-allowed"
  );

  addViolation(
    violations,
    !price.isFinite() ||
    price.lte(
      0
    ),
    "invalid-price"
  );

  addViolation(
    violations,
    !size.isFinite() ||
    size.lte(
      0
    ),
    "invalid-size"
  );

  addViolation(
    violations,
    !orderNotional
      .isFinite() ||
    orderNotional.lte(
      0
    ),
    "invalid-order-notional"
  );

  addViolation(
    violations,
    calculatedNotional
      .minus(
        orderNotional
      )
      .abs()
      .gt(
        "0.00000001"
      ),
    "notional-mismatch"
  );

  addViolation(
    violations,
    orderNotional.gt(
      maxOrderNotional
    ),
    "max-order-notional-exceeded"
  );

  addViolation(
    violations,
    projectedGrossNotional
      .gt(
        maxGrossNotional
      ),
    "max-gross-notional-exceeded"
  );

  addViolation(
    violations,
    !availableBalance
      .isFinite() ||
    availableBalance.lt(
      minAvailableBalance
    ),
    "available-balance-too-low"
  );

  addViolation(
    violations,
    !Number.isInteger(
      input.account
        .openOrderCount
    ) ||
    input.account
      .openOrderCount <
      0,
    "invalid-open-order-count"
  );

  addViolation(
    violations,
    !input.reduceOnly &&
    input.account
      .openOrderCount >=
      limits.maxOpenOrders,
    "max-open-orders-reached"
  );

  addViolation(
    violations,
    !Number.isInteger(
      input.account
        .positionCount
    ) ||
    input.account
      .positionCount <
      0,
    "invalid-position-count"
  );

  addViolation(
    violations,
    !input.reduceOnly &&
    input.account
      .positionCount >=
      limits.maxPositionCount,
    "max-position-count-reached"
  );

  addViolation(
    violations,
    limits
      .requireFlatAccount &&
    !input.reduceOnly &&
    input.account
      .positionCount !==
      0,
    "account-not-flat"
  );

  addViolation(
    violations,
    input.reduceOnly &&
    input.account
      .positionCount ===
      0,
    "reduce-only-without-position"
  );

  addViolation(
    violations,
    !input.account
      .agentAuthorized,
    "agent-not-authorized"
  );

  addViolation(
    violations,
    !Number.isInteger(
      input.marketDataAgeMs
    ) ||
    input.marketDataAgeMs <
      0,
    "invalid-market-data-age"
  );

  addViolation(
    violations,
    input.marketDataAgeMs >
      limits
        .maxMarketDataAgeMs,
    "market-data-stale"
  );

  addViolation(
    violations,
    !distanceBps
      .isFinite() ||
    distanceBps.lt(
      minDistanceBps
    ),
    "order-too-close-to-market"
  );

  addViolation(
    violations,
    distanceBps.gt(
      maxDistanceBps
    ),
    "order-too-far-from-market"
  );

  addViolation(
    violations,
    !marginUsed
      .isFinite() ||
    marginUsed.lt(
      0
    ),
    "invalid-margin-used"
  );

  addViolation(
    violations,
    leverage ===
      null,
    "leverage-unavailable"
  );

  addViolation(
    violations,
    leverage !==
      null &&
    !leverageAllowed,
    "leverage-not-allowed"
  );

  addViolation(
    violations,
    proposedOrderMargin !==
      null &&
    proposedOrderMargin.gt(
      maxOrderMargin
    ),
    "max-order-margin-percent-exceeded"
  );

  addViolation(
    violations,
    projectedMarginUsed !==
      null &&
    projectedMarginUsed.gt(
      maxTotalMargin
    ),
    "max-total-margin-percent-exceeded"
  );

  addViolation(
    violations,
    limits
      .requireStopLoss &&
    !stopLossPresent,
    "stop-loss-required"
  );

  addViolation(
    violations,
    stopLossPresent &&
    stopLossPrice ===
      null,
    "stop-loss-price-unavailable"
  );

  addViolation(
    violations,
    stopLossPrice !==
      null &&
    (
      !stopLossPrice
        .isFinite() ||
      stopLossPrice.lte(
        0
      ) ||
      (
        input.side ===
          "BUY" &&
        stopLossPrice.gte(
          price
        )
      ) ||
      (
        input.side ===
          "SELL" &&
        stopLossPrice.lte(
          price
        )
      )
    ),
    "invalid-stop-loss-price"
  );

  addViolation(
    violations,
    flatEntryLiquidationProtectionRequested &&
    !flatEntryLiquidationProtectionValid,
    "flat-entry-liquidation-proof-invalid"
  );

  addViolation(
    violations,
    liquidationPrice ===
      null &&
    !flatEntryLiquidationProtectionValid,
    "liquidation-price-unavailable"
  );

  addViolation(
    violations,
    liquidationPrice !==
      null &&
    (
      !liquidationPrice
        .isFinite() ||
      liquidationPrice.lte(
        0
      ) ||
      liquidationDistancePct ===
        null ||
      liquidationDistancePct.lte(
        0
      )
    ),
    "invalid-liquidation-price"
  );

  if (
    liquidationDistancePct !==
      null &&
    liquidationDistancePct.gt(
      0
    )
  ) {
    const minimumDistance =
      input.side ===
      "BUY"
        ? decimal(
            limits
              .minLongLiquidationDistancePct
          )
        : decimal(
            limits
              .minShortLiquidationDistancePct
          );

    addViolation(
      violations,
      liquidationDistancePct.lt(
        minimumDistance
      ),
      input.side ===
        "BUY"
        ? "long-liquidation-distance-too-low"
        : "short-liquidation-distance-too-low"
    );
  }

  addViolation(
    violations,
    limits
      .requireSelfTradePrevention &&
    input
      .selfTradePrevention !==
      true,
    "self-trade-prevention-required"
  );

  addViolation(
    violations,
    dailyRealizedPnl ===
      null,
    "daily-pnl-unavailable"
  );

  addViolation(
    violations,
    dailyLossPct !==
      null &&
    dailyLossPct.gt(
      decimal(
        limits
          .maxDailyLossPct
      )
    ),
    "daily-loss-limit-exceeded"
  );

  addViolation(
    violations,
    consecutiveLosses ===
      null,
    "consecutive-loss-count-unavailable"
  );

  addViolation(
    violations,
    consecutiveLosses !==
      null &&
    (
      !Number.isInteger(
        consecutiveLosses
      ) ||
      consecutiveLosses <
        0
    ),
    "invalid-consecutive-loss-count"
  );

  addViolation(
    violations,
    consecutiveLosses !==
      null &&
    Number.isInteger(
      consecutiveLosses
    ) &&
    consecutiveLosses >=
      limits
        .maxConsecutiveLosses,
    "consecutive-loss-limit-reached"
  );

  return {
    allowed:
      violations.length ===
      0,

    violations,

    metrics: {
      symbol:
        input.symbol,

      side:
        input.side,

      orderNotional:
        orderNotional
          .toString(),

      existingGrossNotional:
        existingGrossNotional
          .toString(),

      projectedGrossNotional:
        projectedGrossNotional
          .toString(),

      availableBalance:
        availableBalance
          .toString(),

      marginUsed:
        marginUsed
          .toString(),

      leverage:
        leverage
          ?.toString() ??
        null,

      proposedOrderMargin:
        proposedOrderMargin
          ?.toString() ??
        null,

      maxOrderMargin:
        maxOrderMargin
          .toString(),

      projectedMarginUsed:
        projectedMarginUsed
          ?.toString() ??
        null,

      maxTotalMargin:
        maxTotalMargin
          .toString(),

      openOrderCount:
        input.account
          .openOrderCount,

      positionCount:
        input.account
          .positionCount,

      marketDataAgeMs:
        input
          .marketDataAgeMs,

      distanceBps:
        distanceBps
          .toString(),

      stopLossPresent,

      stopLossPrice:
        stopLossPrice
          ?.toString() ??
        null,

      liquidationPrice:
        liquidationPrice
          ?.toString() ??
        null,

      liquidationDistancePct:
        liquidationDistancePct
          ?.toString() ??
        null,

      liquidationMode,

      selfTradePrevention:
        input
          .selfTradePrevention ===
        true,

      dailyRealizedPnl:
        dailyRealizedPnl
          ?.toString() ??
        null,

      dailyLossPct:
        dailyLossPct
          ?.toString() ??
        null,

      consecutiveLosses:
        consecutiveLosses ??
        null,
    },
  };
}

export function assertTradingRiskAllowed(
  input: TradingRiskInput,
  limits:
    TradingRiskLimits =
      DEFAULT_TESTNET_RISK_LIMITS
): TradingRiskDecision {
  const decision =
    evaluateTradingRisk(
      input,
      limits
    );

  if (
    !decision.allowed
  ) {
    throw new Error(
      [
        "Trading risk check rejected the order.",
        `Violations: ${
          decision
            .violations
            .join(", ")
        }.`,
      ].join(
        " "
      )
    );
  }

  return decision;
}