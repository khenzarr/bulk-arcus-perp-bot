import {
  z,
} from "zod";

import {
  evaluateTradingRisk,
  type TradingRiskDecision,
} from "./trading-risk.js";

const numericTextSchema =
  z.union([
    z.string().min(1),
    z.number().finite(),
  ]).transform(
    (value) =>
      String(value)
  );

const evidenceStatusSchema =
  z.enum([
    "available",
    "unavailable",
  ]);

export const riskEvidenceV2Schema =
  z.object({
    version:
      z.literal(2),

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

        orderType:
          z.literal(
            "LIMIT"
          ),

        timeInForce:
          z.literal(
            "ALO"
          ),

        reduceOnly:
          z.literal(
            false
          ),

        price:
          numericTextSchema,

        size:
          numericTextSchema,

        notional:
          numericTextSchema,

        distanceBps:
          numericTextSchema,

        marketDataAgeMs:
          z.number()
            .int()
            .nonnegative(),
      }),

    accountSnapshot:
      z.object({
        availableBalance:
          numericTextSchema,

        grossNotional:
          numericTextSchema,

        marginUsed:
          numericTextSchema,

        positionCount:
          z.number()
            .int()
            .nonnegative(),

        openOrderCount:
          z.number()
            .int()
            .nonnegative(),

        agentAuthorized:
          z.boolean(),
      }),

    evidence:
      z.object({
        leverage:
          z.object({
            status:
              evidenceStatusSchema,

            source:
              z.literal(
                "exchange-full-account"
              ),

            value:
              numericTextSchema
                .nullable(),

            reason:
              z.string()
                .min(1)
                .nullable(),
          }),

        stopLoss:
          z.object({
            status:
              evidenceStatusSchema,

            source:
              z.literal(
                "strategy"
              ),

            present:
              z.boolean(),

            price:
              numericTextSchema
                .nullable(),

            reason:
              z.string()
                .min(1)
                .nullable(),
          }),

        liquidation:
          z.object({
            status:
              evidenceStatusSchema,

            source:
              z.literal(
                "exchange-position-risk"
              ),

            price:
              numericTextSchema
                .nullable(),

            reason:
              z.string()
                .min(1)
                .nullable(),
          }),

        selfTradePrevention:
          z.object({
            status:
              evidenceStatusSchema,

            source:
              z.literal(
                "exchange-capability"
              ),

            enabled:
              z.boolean(),

            reason:
              z.string()
                .min(1)
                .nullable(),
          }),

        performance:
          z.object({
            status:
              evidenceStatusSchema,

            source:
              z.literal(
                "fills-or-local-ledger"
              ),

            dailyRealizedPnl:
              numericTextSchema
                .nullable(),

            consecutiveLosses:
              z.number()
                .int()
                .nonnegative()
                .nullable(),

            reason:
              z.string()
                .min(1)
                .nullable(),
          }),
      }),

    decision:
      z.object({
        allowed:
          z.boolean(),

        violations:
          z.array(
            z.string().min(1)
          ),

        metrics:
          z.unknown(),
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

export type RiskEvidenceV2 =
  z.infer<
    typeof riskEvidenceV2Schema
  >;

export type BuildRiskEvidenceV2Input = {
  createdAt: string;

  candidate:
    RiskEvidenceV2[
      "candidate"
    ];

  accountSnapshot:
    RiskEvidenceV2[
      "accountSnapshot"
    ];

  leverage:
    string |
    number |
    null;

  stopLossPlan: {
    present:
      boolean;

    price:
      string |
      number |
      null;
  };
};

export type RiskEvidenceCandidateExpectation = {
  orderId: string;
  symbol: "BTC-USD";
  side:
    | "BUY"
    | "SELL";
  price:
    string |
    number;
  size:
    string |
    number;
  notional:
    string |
    number;
  maxAgeMs: number;
  now?: Date | undefined;
};

function normalizeOptionalNumeric(
  value:
    string |
    number |
    null
): string | null {
  if (
    value ===
    null
  ) {
    return null;
  }

  return String(
    value
  );
}

export function buildRiskEvidenceV2(
  input:
    BuildRiskEvidenceV2Input
): RiskEvidenceV2 {
  const leverage =
    normalizeOptionalNumeric(
      input.leverage
    );

  const stopLossPrice =
    normalizeOptionalNumeric(
      input
        .stopLossPlan
        .price
    );

  const stopLossAvailable =
    input
      .stopLossPlan
      .present &&
    stopLossPrice !==
      null;

  const decision:
    TradingRiskDecision =
      evaluateTradingRisk({
        symbol:
          input.candidate
            .symbol,

        side:
          input.candidate
            .side,

        orderType:
          input.candidate
            .orderType,

        timeInForce:
          input.candidate
            .timeInForce,

        reduceOnly:
          input.candidate
            .reduceOnly,

        price:
          input.candidate
            .price,

        size:
          input.candidate
            .size,

        orderNotional:
          input.candidate
            .notional,

        distanceBps:
          input.candidate
            .distanceBps,

        marketDataAgeMs:
          input.candidate
            .marketDataAgeMs,

        leverage,

        stopLoss: {
          present:
            stopLossAvailable,

          price:
            stopLossPrice,
        },

        liquidationPrice:
          null,

        selfTradePrevention:
          false,

        performance: {
          dailyRealizedPnl:
            null,

          consecutiveLosses:
            null,
        },

        account: {
          availableBalance:
            input
              .accountSnapshot
              .availableBalance,

          grossNotional:
            input
              .accountSnapshot
              .grossNotional,

          marginUsed:
            input
              .accountSnapshot
              .marginUsed,

          positionCount:
            input
              .accountSnapshot
              .positionCount,

          openOrderCount:
            input
              .accountSnapshot
              .openOrderCount,

          agentAuthorized:
            input
              .accountSnapshot
              .agentAuthorized,
        },
      });

  return riskEvidenceV2Schema.parse({
    version:
      2,

    environment:
      "bulk-testnet",

    createdAt:
      input.createdAt,

    candidate:
      input.candidate,

    accountSnapshot:
      input.accountSnapshot,

    evidence: {
      leverage: {
        status:
          leverage ===
          null
            ? "unavailable"
            : "available",

        source:
          "exchange-full-account",

        value:
          leverage,

        reason:
          leverage ===
          null
            ? "The preflight report does not contain a current market leverage setting."
            : null,
      },

      stopLoss: {
        status:
          stopLossAvailable
            ? "available"
            : "unavailable",

        source:
          "strategy",

        present:
          stopLossAvailable,

        price:
          stopLossPrice,

        reason:
          stopLossAvailable
            ? null
            : "No valid, fresh and candidate-matched Stop-Loss Plan V1 is available.",
      },

      liquidation: {
        status:
          "unavailable",

        source:
          "exchange-position-risk",

        price:
          null,

        reason:
          "No verified Bulk liquidation-price field or calculation contract is available.",
      },

      selfTradePrevention: {
        status:
          "unavailable",

        source:
          "exchange-capability",

        enabled:
          false,

        reason:
          "Bulk self-trade-prevention capability has not been verified.",
      },

      performance: {
        status:
          "unavailable",

        source:
          "fills-or-local-ledger",

        dailyRealizedPnl:
          null,

        consecutiveLosses:
          null,

        reason:
          "No verified fills, trade-history or durable local performance ledger is available.",
      },
    },

    decision: {
      allowed:
        decision.allowed,

      violations:
        decision.violations,

      metrics:
        decision.metrics,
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

function assertEqualText(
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
      `Risk evidence candidate ${field} mismatch.`
    );
  }
}

export function assertRiskEvidenceMatchesCandidate(
  evidence:
    RiskEvidenceV2,
  expectation:
    RiskEvidenceCandidateExpectation
): void {
  assertEqualText(
    evidence
      .candidate
      .orderId,
    expectation
      .orderId,
    "orderId"
  );

  assertEqualText(
    evidence
      .candidate
      .symbol,
    expectation
      .symbol,
    "symbol"
  );

  assertEqualText(
    evidence
      .candidate
      .side,
    expectation
      .side,
    "side"
  );

  assertEqualText(
    evidence
      .candidate
      .price,
    expectation
      .price,
    "price"
  );

  assertEqualText(
    evidence
      .candidate
      .size,
    expectation
      .size,
    "size"
  );

  assertEqualText(
    evidence
      .candidate
      .notional,
    expectation
      .notional,
    "notional"
  );

  const createdAtMs =
    Date.parse(
      evidence.createdAt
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
      "Risk evidence is missing, invalid or stale."
    );
  }

  if (
    evidence
      .safety
      .networkRequests !==
      0 ||
    evidence
      .safety
      .privateKeyLoaded ||
    evidence
      .safety
      .signatureCreated ||
    evidence
      .safety
      .tradingAction ||
    evidence
      .safety
      .networkSubmission
  ) {
    throw new Error(
      "Risk evidence safety contract was violated."
    );
  }
}