import {
  Decimal,
} from "decimal.js";

type NumericInput =
  | string
  | number
  | Decimal;

export type TradingRiskLimits = {
  allowedSymbols:
    readonly string[];

  allowedOrderTypes:
    readonly string[];

  allowedTimeInForce:
    readonly string[];

  minAvailableBalance:
    NumericInput;

  maxOrderNotional:
    NumericInput;

  maxGrossNotional:
    NumericInput;

  maxOpenOrders:
    number;

  maxMarketDataAgeMs:
    number;

  minDistanceBps:
    NumericInput;

  maxDistanceBps:
    NumericInput;

  requireFlatAccount:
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

    openOrderCount:
      number;

    positionCount:
      number;

    marketDataAgeMs:
      number;

    distanceBps:
      string;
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

    minAvailableBalance:
      "100",

    maxOrderNotional:
      "3",

    maxGrossNotional:
      "10",

    maxOpenOrders:
      1,

    maxMarketDataAgeMs:
      15_000,

    minDistanceBps:
      "10",

    maxDistanceBps:
      "200",

    requireFlatAccount:
      true,
  };

function decimal(
  value: NumericInput
): Decimal {
  return new Decimal(value);
}

function addViolation(
  violations: string[],
  condition: boolean,
  code: string
): void {
  if (condition) {
    violations.push(code);
  }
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
    decimal(input.price);

  const size =
    decimal(input.size);

  const orderNotional =
    decimal(
      input.orderNotional
    );

  const calculatedNotional =
    price.mul(size);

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
    price.lte(0),
    "invalid-price"
  );

  addViolation(
    violations,
    !size.isFinite() ||
    size.lte(0),
    "invalid-size"
  );

  addViolation(
    violations,
    !orderNotional
      .isFinite() ||
    orderNotional.lte(0),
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
      .openOrderCount < 0,
    "invalid-open-order-count"
  );

  addViolation(
    violations,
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
      .positionCount < 0,
    "invalid-position-count"
  );

  addViolation(
    violations,
    limits
      .requireFlatAccount &&
    !input.reduceOnly &&
    input.account
      .positionCount !== 0,
    "account-not-flat"
  );

  addViolation(
    violations,
    input.reduceOnly &&
    input.account
      .positionCount === 0,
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
    input.marketDataAgeMs < 0,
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
    marginUsed.lt(0),
    "invalid-margin-used"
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

  if (!decision.allowed) {
    throw new Error(
      [
        "Trading risk check rejected the order.",
        `Violations: ${
          decision
            .violations
            .join(", ")
        }.`,
      ].join(" ")
    );
  }

  return decision;
}
