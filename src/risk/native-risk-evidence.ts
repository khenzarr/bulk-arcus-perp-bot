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

const liquidationStatusSchema =
  z.enum([
    "available",
    "flat-entry",
    "unavailable",
  ]);

export const riskEvidenceV3Schema =
  z.object({
    version:
      z.literal(3),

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
          z.literal(false),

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

        flatAccountVerified:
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
                "strategy-stop-loss-plan-v1"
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
              liquidationStatusSchema,

            source:
              z.literal(
                "exchange-position-risk"
              ),

            price:
              numericTextSchema
                .nullable(),

            flatAccountVerified:
              z.boolean(),

            policy:
              z.literal(
                "flat-first-entry-no-synthetic-liquidation-v1"
              ),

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
                "bulk-matching-engine-native-stp"
              ),

            enabled:
              z.boolean(),

            policy:
              z.literal(
                "bulk-stp-per-account-v1"
              ),

            accountScope:
              z.literal(
                "same-master-account"
              ),

            aggressiveOrderStatus:
              z.literal(
                "cancelledSelfCrossing"
              ),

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
                "exchange-closed-position-history"
              ),

            calculation:
              z.literal(
                "realizedPnl-fees+funding"
              ),

            utcDayStart:
              z.string()
                .min(1)
                .nullable(),

            closedPositionCount:
              z.number()
                .int()
                .nonnegative(),

            dailyClosedPositionCount:
              z.number()
                .int()
                .nonnegative(),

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

        readOnlyAccountQueries:
          z.literal(true),

        networkRequests:
          z.number()
            .int()
            .nonnegative(),

        rawResponsesPersisted:
          z.literal(false),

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

export type RiskEvidenceV3 =
  z.infer<
    typeof riskEvidenceV3Schema
  >;

export type BuildRiskEvidenceV3Input = {
  createdAt: string;

  candidate:
    RiskEvidenceV3[
      "candidate"
    ];

  accountSnapshot:
    RiskEvidenceV3[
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

  nativeEvidence: {
    activeLiquidationPrice:
      string |
      number |
      null;

    selfTradePreventionVerified:
      boolean;

    dailyRealizedPnl:
      string |
      number |
      null;

    consecutiveLosses:
      number |
      null;

    utcDayStart:
      string |
      null;

    closedPositionCount:
      number;

    dailyClosedPositionCount:
      number;

    networkRequests:
      number;
  };
};

export type RiskEvidenceV3CandidateExpectation = {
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

export function buildRiskEvidenceV3(
  input:
    BuildRiskEvidenceV3Input
): RiskEvidenceV3 {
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

  const liquidationPrice =
    normalizeOptionalNumeric(
      input
        .nativeEvidence
        .activeLiquidationPrice
    );

  const flatEntryLiquidationProtection =
    liquidationPrice ===
      null &&
    input
      .accountSnapshot
      .flatAccountVerified;

  const liquidationStatus =
    liquidationPrice !==
      null
      ? "available"
      : flatEntryLiquidationProtection
        ? "flat-entry"
        : "unavailable";

  const performanceAvailable =
    input
      .nativeEvidence
      .dailyRealizedPnl !==
      null &&
    input
      .nativeEvidence
      .consecutiveLosses !==
      null &&
    input
      .nativeEvidence
      .utcDayStart !==
      null;

  const dailyRealizedPnl =
    normalizeOptionalNumeric(
      input
        .nativeEvidence
        .dailyRealizedPnl
    );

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

        liquidationPrice,

        flatEntryLiquidationProtection,

        selfTradePrevention:
          input
            .nativeEvidence
            .selfTradePreventionVerified,

        performance: {
          dailyRealizedPnl:
            performanceAvailable
              ? dailyRealizedPnl
              : null,

          consecutiveLosses:
            performanceAvailable
              ? input
                  .nativeEvidence
                  .consecutiveLosses
              : null,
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

  return riskEvidenceV3Schema.parse({
    version:
      3,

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
            ? "The current BTC-USD leverage setting is unavailable."
            : null,
      },

      stopLoss: {
        status:
          stopLossAvailable
            ? "available"
            : "unavailable",

        source:
          "strategy-stop-loss-plan-v1",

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
          liquidationStatus,

        source:
          "exchange-position-risk",

        price:
          liquidationPrice,

        flatAccountVerified:
          input
            .accountSnapshot
            .flatAccountVerified,

        policy:
          "flat-first-entry-no-synthetic-liquidation-v1",

        reason:
          liquidationStatus ===
            "available"
            ? null
            : liquidationStatus ===
                "flat-entry"
              ? "The account is verified flat before the first entry; no synthetic liquidation price was created."
              : "Neither an exchange liquidation price nor a valid flat-account first-entry state is available.",
      },

      selfTradePrevention: {
        status:
          input
            .nativeEvidence
            .selfTradePreventionVerified
            ? "available"
            : "unavailable",

        source:
          "bulk-matching-engine-native-stp",

        enabled:
          input
            .nativeEvidence
            .selfTradePreventionVerified,

        policy:
          "bulk-stp-per-account-v1",

        accountScope:
          "same-master-account",

        aggressiveOrderStatus:
          "cancelledSelfCrossing",

        reason:
          input
            .nativeEvidence
            .selfTradePreventionVerified
            ? null
            : "Bulk native same-account STP capability is not verified.",
      },

      performance: {
        status:
          performanceAvailable
            ? "available"
            : "unavailable",

        source:
          "exchange-closed-position-history",

        calculation:
          "realizedPnl-fees+funding",

        utcDayStart:
          input
            .nativeEvidence
            .utcDayStart,

        closedPositionCount:
          input
            .nativeEvidence
            .closedPositionCount,

        dailyClosedPositionCount:
          input
            .nativeEvidence
            .dailyClosedPositionCount,

        dailyRealizedPnl,

        consecutiveLosses:
          input
            .nativeEvidence
            .consecutiveLosses,

        reason:
          performanceAvailable
            ? null
            : "Closed-position performance history is incomplete or unavailable.",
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

      readOnlyAccountQueries:
        true,

      networkRequests:
        input
          .nativeEvidence
          .networkRequests,

      rawResponsesPersisted:
        false,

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
      `Risk Evidence V3 candidate ${field} mismatch.`
    );
  }
}

export function assertRiskEvidenceV3MatchesCandidate(
  evidence:
    RiskEvidenceV3,
  expectation:
    RiskEvidenceV3CandidateExpectation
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
      "Risk Evidence V3 is missing, invalid or stale."
    );
  }

  if (
    evidence
      .safety
      .networkRequests !==
      4 ||
    evidence
      .safety
      .rawResponsesPersisted ||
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
      "Risk Evidence V3 safety contract was violated."
    );
  }
}