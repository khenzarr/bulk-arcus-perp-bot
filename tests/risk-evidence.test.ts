import {
  describe,
  expect,
  it,
} from "vitest";

import {
  assertRiskEvidenceMatchesCandidate,
  buildRiskEvidenceV2,
} from "../src/risk/risk-evidence.js";

function buildEvidence() {
  return buildRiskEvidenceV2({
    createdAt:
      "2026-07-27T11:15:00.000Z",

    candidate: {
      orderId:
        "candidate-1",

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
        "0",

      marginUsed:
        "0",

      positionCount:
        0,

      openOrderCount:
        0,

      agentAuthorized:
        true,
    },

    leverage:
      "40",

    stopLossPlan: {
      present:
        true,

      price:
        "64025",
    },
  });
}

describe(
  "Risk Evidence V2",
  () => {
    it(
      "records verified leverage and stop-loss while keeping other sources unavailable",
      () => {
        const evidence =
          buildEvidence();

        expect(
          evidence
            .evidence
            .leverage
        ).toMatchObject({
          status:
            "available",

          source:
            "exchange-full-account",

          value:
            "40",
        });

        expect(
          evidence
            .evidence
            .stopLoss
        ).toMatchObject({
          status:
            "available",

          present:
            true,

          price:
            "64025",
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
            .evidence
            .selfTradePrevention
            .status
        ).toBe(
          "unavailable"
        );

        expect(
          evidence
            .evidence
            .performance
            .status
        ).toBe(
          "unavailable"
        );

        expect(
          evidence
            .decision
            .allowed
        ).toBe(
          false
        );

        expect(
          evidence
            .decision
            .violations
        ).toEqual(
          expect.arrayContaining([
            "leverage-not-allowed",
            "liquidation-price-unavailable",
            "self-trade-prevention-required",
            "daily-pnl-unavailable",
            "consecutive-loss-count-unavailable",
          ])
        );
      }
    );

    it(
      "accepts a fresh matching evidence envelope",
      () => {
        const evidence =
          buildEvidence();

        expect(
          () =>
            assertRiskEvidenceMatchesCandidate(
              evidence,
              {
                orderId:
                  "candidate-1",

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
                    "2026-07-27T11:15:30.000Z"
                  ),
              }
            )
        ).not.toThrow();
      }
    );

    it(
      "rejects mismatched or stale evidence",
      () => {
        const evidence =
          buildEvidence();

        expect(
          () =>
            assertRiskEvidenceMatchesCandidate(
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
                    "2026-07-27T11:15:30.000Z"
                  ),
              }
            )
        ).toThrow(
          "orderId mismatch"
        );

        expect(
          () =>
            assertRiskEvidenceMatchesCandidate(
              evidence,
              {
                orderId:
                  "candidate-1",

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
                    "2026-07-27T11:17:00.000Z"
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