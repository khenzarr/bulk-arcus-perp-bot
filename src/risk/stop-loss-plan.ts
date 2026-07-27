import {
  Decimal,
} from "decimal.js";

import {
  z,
} from "zod";

const STOP_DISTANCE_BPS =
  new Decimal(
    150
  );

const MAX_PLAN_AGE_MS =
  60_000;

const numericTextSchema =
  z.union([
    z.string().min(1),
    z.number().finite(),
  ]).transform(
    (value) =>
      String(value)
  );

export const stopLossPlanV1Schema =
  z.object({
    version:
      z.literal(1),

    environment:
      z.literal(
        "bulk-testnet"
      ),

    createdAt:
      z.string().min(1),

    candidate:
      z.object({
        orderId:
          z.string().min(1),

        symbol:
          z.literal(
            "BTC-USD"
          ),

        side:
          z.enum([
            "BUY",
            "SELL",
          ]),

        entryPrice:
          numericTextSchema,

        size:
          numericTextSchema,

        notional:
          numericTextSchema,
      }),

    policy:
      z.object({
        id:
          z.literal(
            "fixed-entry-distance-150bps-v1"
          ),

        distanceBps:
          z.literal(
            "150"
          ),

        maxAgeMs:
          z.literal(
            MAX_PLAN_AGE_MS
          ),
      }),

    stopLoss:
      z.object({
        present:
          z.literal(true),

        price:
          numericTextSchema,

        direction:
          z.enum([
            "BELOW_ENTRY",
            "ABOVE_ENTRY",
          ]),

        actualDistanceBps:
          numericTextSchema,
      }),

    safety:
      z.object({
        killSwitchRequired:
          z.literal(true),

        readOnlyFilesOnly:
          z.literal(true),

        networkRequests:
          z.literal(0),

        privateKeyLoaded:
          z.literal(false),

        signatureCreated:
          z.literal(false),

        tradingAction:
          z.literal(false),

        networkSubmission:
          z.literal(false),
      }),
  });

export type StopLossPlanV1 =
  z.infer<
    typeof stopLossPlanV1Schema
  >;

export type BuildStopLossPlanV1Input = {
  createdAt: string;

  candidate: {
    orderId: string;

    symbol:
      "BTC-USD";

    side:
      | "BUY"
      | "SELL";

    entryPrice:
      string |
      number;

    size:
      string |
      number;

    notional:
      string |
      number;
  };
};

export type StopLossPlanExpectation = {
  orderId: string;

  symbol:
    "BTC-USD";

  side:
    | "BUY"
    | "SELL";

  entryPrice:
    string |
    number;

  size:
    string |
    number;

  notional:
    string |
    number;

  maxAgeMs:
    number;

  now?:
    Date |
    undefined;
};

function normalizePrice(
  price:
    Decimal,
  decimalPlaces:
    number,
  side:
    | "BUY"
    | "SELL"
): string {
  const rounding =
    side ===
    "BUY"
      ? Decimal
          .ROUND_FLOOR
      : Decimal
          .ROUND_CEIL;

  return price
    .toDecimalPlaces(
      decimalPlaces,
      rounding
    )
    .toFixed(
      decimalPlaces
    );
}

function decimalPlacesFromInput(
  value:
    string |
    number
): number {
  const text =
    String(
      value
    )
      .trim()
      .toLowerCase();

  const match =
    /^[-+]?(?:\d+)(?:\.(\d*))?(?:e([+-]?\d+))?$/
      .exec(
        text
      );

  if (
    match ===
    null
  ) {
    return new Decimal(
      value
    ).decimalPlaces();
  }

  const fractionDigits =
    match[1]
      ?.length ??
    0;

  const exponent =
    Number(
      match[2] ??
      "0"
    );

  return Math.max(
    fractionDigits -
      exponent,
    0
  );
}

function calculateStopPrice(
  entryPrice:
    string |
    number,
  side:
    | "BUY"
    | "SELL"
): {
  price: string;
  actualDistanceBps: string;
} {
  const entry =
    new Decimal(
      entryPrice
    );

  if (
    !entry.isFinite() ||
    entry.lte(
      0
    )
  ) {
    throw new Error(
      "Stop-loss entry price must be positive and finite."
    );
  }

  const priceDecimals =
    decimalPlacesFromInput(
      entryPrice
    );

  const multiplier =
    side ===
    "BUY"
      ? new Decimal(1)
          .minus(
            STOP_DISTANCE_BPS
              .div(
                10_000
              )
          )
      : new Decimal(1)
          .plus(
            STOP_DISTANCE_BPS
              .div(
                10_000
              )
          );

  const stopPrice =
    normalizePrice(
      entry.mul(
        multiplier
      ),
      priceDecimals,
      side
    );

  const actualDistanceBps =
    new Decimal(
      stopPrice
    )
      .minus(
        entry
      )
      .abs()
      .div(
        entry
      )
      .mul(
        10_000
      )
      .toDecimalPlaces(
        8,
        Decimal
          .ROUND_HALF_UP
      )
      .toString();

  return {
    price:
      stopPrice,

    actualDistanceBps,
  };
}

export function buildStopLossPlanV1(
  input:
    BuildStopLossPlanV1Input
): StopLossPlanV1 {
  const calculated =
    calculateStopPrice(
      input
        .candidate
        .entryPrice,
      input
        .candidate
        .side
    );

  return stopLossPlanV1Schema.parse({
    version:
      1,

    environment:
      "bulk-testnet",

    createdAt:
      input.createdAt,

    candidate: {
      orderId:
        input
          .candidate
          .orderId,

      symbol:
        input
          .candidate
          .symbol,

      side:
        input
          .candidate
          .side,

      entryPrice:
        String(
          input
            .candidate
            .entryPrice
        ),

      size:
        String(
          input
            .candidate
            .size
        ),

      notional:
        String(
          input
            .candidate
            .notional
        ),
    },

    policy: {
      id:
        "fixed-entry-distance-150bps-v1",

      distanceBps:
        "150",

      maxAgeMs:
        MAX_PLAN_AGE_MS,
    },

    stopLoss: {
      present:
        true,

      price:
        calculated
          .price,

      direction:
        input
          .candidate
          .side ===
        "BUY"
          ? "BELOW_ENTRY"
          : "ABOVE_ENTRY",

      actualDistanceBps:
        calculated
          .actualDistanceBps,
    },

    safety: {
      killSwitchRequired:
        true,

      readOnlyFilesOnly:
        true,

      networkRequests:
        0,

      privateKeyLoaded:
        false,

      signatureCreated:
        false,

      tradingAction:
        false,

      networkSubmission:
        false,
    },
  });
}

function assertTextEqual(
  actual:
    string |
    number,
  expected:
    string |
    number,
  field: string
): void {
  if (
    String(actual) !==
    String(expected)
  ) {
    throw new Error(
      `Stop-loss plan candidate ${field} mismatch.`
    );
  }
}

export function assertStopLossPlanMatchesCandidate(
  plan:
    StopLossPlanV1,
  expectation:
    StopLossPlanExpectation
): void {
  assertTextEqual(
    plan
      .candidate
      .orderId,
    expectation
      .orderId,
    "orderId"
  );

  assertTextEqual(
    plan
      .candidate
      .symbol,
    expectation
      .symbol,
    "symbol"
  );

  assertTextEqual(
    plan
      .candidate
      .side,
    expectation
      .side,
    "side"
  );

  assertTextEqual(
    plan
      .candidate
      .entryPrice,
    expectation
      .entryPrice,
    "entryPrice"
  );

  assertTextEqual(
    plan
      .candidate
      .size,
    expectation
      .size,
    "size"
  );

  assertTextEqual(
    plan
      .candidate
      .notional,
    expectation
      .notional,
    "notional"
  );

  const createdAtMs =
    Date.parse(
      plan.createdAt
    );

  const nowMs =
    (
      expectation.now ??
      new Date()
    ).getTime();

  const ageMs =
    nowMs -
    createdAtMs;

  if (
    !Number.isFinite(
      createdAtMs
    ) ||
    ageMs <
      0 ||
    ageMs >
      expectation
        .maxAgeMs
  ) {
    throw new Error(
      "Stop-loss plan is missing, invalid or stale."
    );
  }

  const expectedStop =
    calculateStopPrice(
      expectation
        .entryPrice,
      expectation
        .side
    );

  assertTextEqual(
    plan
      .stopLoss
      .price,
    expectedStop
      .price,
    "price"
  );

  const entry =
    new Decimal(
      expectation
        .entryPrice
    );

  const stop =
    new Decimal(
      plan
        .stopLoss
        .price
    );

  const directionIsValid =
    expectation.side ===
    "BUY"
      ? stop.lt(
          entry
        )
      : stop.gt(
          entry
        );

  if (
    !directionIsValid
  ) {
    throw new Error(
      "Stop-loss plan direction is invalid."
    );
  }

  if (
    plan
      .safety
      .networkRequests !==
      0 ||
    plan
      .safety
      .privateKeyLoaded ||
    plan
      .safety
      .signatureCreated ||
    plan
      .safety
      .tradingAction ||
    plan
      .safety
      .networkSubmission
  ) {
    throw new Error(
      "Stop-loss plan safety contract was violated."
    );
  }
}