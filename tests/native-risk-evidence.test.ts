import {
  describe,
  expect,
  it,
} from "vitest";

import {
  assertRiskEvidenceV3MatchesCandidate,
  buildRiskEvidenceV3,
} from "../src/risk/native-risk-evidence.js";

function buildEvidence(
  overrides: {
    flatAccountVerified?:
      boolean;

    activeLiquidationPrice?:
      string |
      null;

    selfTradePreventionVerified?:
      boolean;

    dailyRealizedPnl?:
      string |
      null;

    consecutiveLosses?:
      number |
      null;

    closedPositionCount?:
      number;

    dailyClosedPositionCount?:
      number;
  } = {}
) {
  const flatAccountVerified =
    overrides
      .flatAccountVerified ??
    true;

  return buildRiskEvidenceV3({
    createdAt:
      "2026-07-27T12:55:00.000Z",

    candidate: {
      orderId:
        "candidate-v3",

      symbol:
        "BTC-USD",

      side:
        "BUY",

      orderType:
        "LIMIT",

      timeInForce:
        "ALO",

      reduceOnly:
        false,

      price:
        "65000",

      size:
        "0.00003",

      notional:
        "1.95",

      distanceBps:
        "50",

      marketDataAgeMs:
        500,
    },

    accountSnapshot: {
      availableBalance:
        "1000",

      grossNotional:
        flatAccountVerified
          ? "0"
          : "100",

      marginUsed:
        flatAccountVerified
          ? "0"
          : "50",

      positionCount:
        flatAccountVerified
          ? 0
          : 1,

      openOrderCount:
        0,

      agentAuthorized:
        true,

      flatAccountVerified,
    },

    leverage:
      "2",

    stopLossPlan: {
      present:
        true,

      price:
        "64025",
    },

    nativeEvidence: {
      activeLiquidationPrice:
        overrides
          .activeLiquidationPrice ??
        null,

      selfTradePreventionVerified:
        overrides
          .selfTradePreventionVerified ??
        true,

      dailyRealizedPnl:
        "dailyRealizedPnl" in
        overrides
          ? overrides
              .dailyRealizedPnl ??
            null
          : "0",

      consecutiveLosses:
        "consecutiveLosses" in
        overrides
          ? overrides
              .consecutiveLosses ??
            null
          : 0,

      utcDayStart:
        "2026-07-27T00:00:00.000Z",

      closedPositionCount:
        overrides
          .closedPositionCount ??
        0,

      dailyClosedPositionCount:
        overrides
          .dailyClosedPositionCount ??
        0,

      networkRequests:
        4,
    },
  });
}

describe(
  "Risk Evidence V3",
  () => {
    it(
      "allows the conservative flat-account first-entry candidate without fabricating a liquidation price",
      () => {
        const evidence =
          buildEvidence();

        expect(
          evidence
            .evidence
            .liquidation
        ).toMatchObject({
          status:
            "flat-entry",

          price:
            null,

          flatAccountVerified:
            true,

          policy:
            "flat-first-entry-no-synthetic-liquidation-v1",
        });

        expect(
          evidence
            .evidence
            .selfTradePrevention
        ).toMatchObject({
          status:
            "available",

          enabled:
            true,

          accountScope:
            "same-master-account",

          aggressiveOrderStatus:
            "cancelledSelfCrossing",
        });

        expect(
          evidence
            .evidence
            .performance
        ).toMatchObject({
          status:
            "available",

          dailyRealizedPnl:
            "0",

          consecutiveLosses:
            0,

          closedPositionCount:
            0,
        });

        expect(
          evidence
            .decision
            .allowed
        ).toBe(
          true
        );

        expect(
          evidence
            .decision
            .violations
        ).toEqual(
          []
        );
      }
    );

    it(
      "uses an actual exchange liquidation price when one is available",
      () => {
        const evidence =
          buildEvidence({
            flatAccountVerified:
              false,

            activeLiquidationPrice:
              "40000",
          });

        expect(
          evidence
            .evidence
            .liquidation
            .status
        ).toBe(
          "available"
        );

        expect(
          evidence
            .decision
            .violations
        ).not.toContain(
          "liquidation-price-unavailable"
        );
      }
    );

    it(
      "fails closed when neither an actual liquidation price nor a flat account is verified",
      () => {
        const evidence =
          buildEvidence({
            flatAccountVerified:
              false,
          });

        expect(
          evidence
            .evidence
            .liquidation
            .status
        ).toBe(
          "unavailable"
        );

        expect(
          evidence
            .decision
            .violations
        ).toContain(
          "liquidation-price-unavailable"
        );
      }
    );

    it(
      "fails closed when STP or performance evidence is unavailable",
      () => {
        const evidence =
          buildEvidence({
            selfTradePreventionVerified:
              false,

            dailyRealizedPnl:
              null,

            consecutiveLosses:
              null,
          });

        expect(
          evidence
            .decision
            .violations
        ).toEqual(
          expect.arrayContaining([
            "self-trade-prevention-required",
            "daily-pnl-unavailable",
            "consecutive-loss-count-unavailable",
          ])
        );
      }
    );

    it(
      "accepts only a fresh, matching and read-only evidence envelope",
      () => {
        const evidence =
          buildEvidence();

        expect(
          () =>
            assertRiskEvidenceV3MatchesCandidate(
              evidence,
              {
                orderId:
                  "candidate-v3",

                symbol:
                  "BTC-USD",

                side:
                  "BUY",

                price:
                  "65000",

                size:
                  "0.00003",

                notional:
                  "1.95",

                maxAgeMs:
                  60_000,

                now:
                  new Date(
                    "2026-07-27T12:55:30.000Z"
                  ),
              }
            )
        ).not.toThrow();

        expect(
          () =>
            assertRiskEvidenceV3MatchesCandidate(
              evidence,
              {
                orderId:
                  "different",

                symbol:
                  "BTC-USD",

                side:
                  "BUY",

                price:
                  "65000",

                size:
                  "0.00003",

                notional:
                  "1.95",

                maxAgeMs:
                  60_000,

                now:
                  new Date(
                    "2026-07-27T12:55:30.000Z"
                  ),
              }
            )
        ).toThrow(
          "orderId mismatch"
        );

        expect(
          () =>
            assertRiskEvidenceV3MatchesCandidate(
              evidence,
              {
                orderId:
                  "candidate-v3",

                symbol:
                  "BTC-USD",

                side:
                  "BUY",

                price:
                  "65000",

                size:
                  "0.00003",

                notional:
                  "1.95",

                maxAgeMs:
                  60_000,

                now:
                  new Date(
                    "2026-07-27T12:57:00.000Z"
                  ),
              }
            )
        ).toThrow(
          "stale"
        );
      }
    );
  }
);