import {
  describe,
  expect,
  it,
} from "vitest";

import {
  assertStopLossPlanMatchesCandidate,
  buildStopLossPlanV1,
} from "../src/risk/stop-loss-plan.js";

function buildPlan(
  side:
    | "BUY"
    | "SELL" =
      "BUY"
) {
  return buildStopLossPlanV1({
    createdAt:
      "2026-07-27T12:00:00.000Z",

    candidate: {
      orderId:
        "candidate-1",

      symbol:
        "BTC-USD",

      side,

      entryPrice:
        "65000.000",

      size:
        "0.00003",

      notional:
        "1.95",
    },
  });
}

describe(
  "Stop-Loss Plan V1",
  () => {
    it(
      "builds a BUY stop 150 bps below entry",
      () => {
        const plan =
          buildPlan(
            "BUY"
          );

        expect(
          plan
            .stopLoss
            .price
        ).toBe(
          "64025.000"
        );

        expect(
          plan
            .stopLoss
            .direction
        ).toBe(
          "BELOW_ENTRY"
        );

        expect(
          plan
            .safety
            .networkRequests
        ).toBe(
          0
        );

        expect(
          plan
            .safety
            .networkSubmission
        ).toBe(
          false
        );
      }
    );

    it(
      "builds a SELL stop 150 bps above entry",
      () => {
        const plan =
          buildPlan(
            "SELL"
          );

        expect(
          plan
            .stopLoss
            .price
        ).toBe(
          "65975.000"
        );

        expect(
          plan
            .stopLoss
            .direction
        ).toBe(
          "ABOVE_ENTRY"
        );
      }
    );

    it(
      "accepts only a fresh matching candidate plan",
      () => {
        const plan =
          buildPlan();

        expect(
          () =>
            assertStopLossPlanMatchesCandidate(
              plan,
              {
                orderId:
                  "candidate-1",

                symbol:
                  "BTC-USD",

                side:
                  "BUY",

                entryPrice:
                  "65000.000",

                size:
                  "0.00003",

                notional:
                  "1.95",

                maxAgeMs:
                  60_000,

                now:
                  new Date(
                    "2026-07-27T12:00:30.000Z"
                  ),
              }
            )
        ).not.toThrow();
      }
    );

    it(
      "rejects a stale or mismatched plan",
      () => {
        const plan =
          buildPlan();

        expect(
          () =>
            assertStopLossPlanMatchesCandidate(
              plan,
              {
                orderId:
                  "different",

                symbol:
                  "BTC-USD",

                side:
                  "BUY",

                entryPrice:
                  "65000.000",

                size:
                  "0.00003",

                notional:
                  "1.95",

                maxAgeMs:
                  60_000,

                now:
                  new Date(
                    "2026-07-27T12:00:30.000Z"
                  ),
              }
            )
        ).toThrow(
          "orderId mismatch"
        );

        expect(
          () =>
            assertStopLossPlanMatchesCandidate(
              plan,
              {
                orderId:
                  "candidate-1",

                symbol:
                  "BTC-USD",

                side:
                  "BUY",

                entryPrice:
                  "65000.000",

                size:
                  "0.00003",

                notional:
                  "1.95",

                maxAgeMs:
                  60_000,

                now:
                  new Date(
                    "2026-07-27T12:02:00.000Z"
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