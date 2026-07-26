import {
  describe,
  expect,
  it,
} from "vitest";

import {
  assertTradingRiskAllowed,
  evaluateTradingRisk,
  type TradingRiskInput,
} from "../src/risk/trading-risk.js";

function validInput(
  overrides:
    Partial<
      TradingRiskInput
    > = {}
): TradingRiskInput {
  const base:
    TradingRiskInput = {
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
      "64319.536",

    size:
      "0.000032",

    orderNotional:
      "2.058225152",

    distanceBps:
      "50",

    marketDataAgeMs:
      500,

    account: {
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
  };

  return {
    ...base,
    ...overrides,

    account: {
      ...base.account,
      ...overrides.account,
    },
  };
}

describe(
  "Trading risk engine",
  () => {
    it(
      "allows the validated Bulk testnet canary",
      () => {
        const decision =
          assertTradingRiskAllowed(
            validInput()
          );

        expect(
          decision.allowed
        ).toBe(true);

        expect(
          decision.violations
        ).toEqual([]);
      }
    );

    it(
      "rejects a symbol outside the allowlist",
      () => {
        const decision =
          evaluateTradingRisk(
            validInput({
              symbol:
                "ETH-USD",
            })
          );

        expect(
          decision.violations
        ).toContain(
          "symbol-not-allowed"
        );
      }
    );

    it(
      "rejects stale market data",
      () => {
        const decision =
          evaluateTradingRisk(
            validInput({
              marketDataAgeMs:
                20_000,
            })
          );

        expect(
          decision.violations
        ).toContain(
          "market-data-stale"
        );
      }
    );

    it(
      "rejects an order above the $3 cap",
      () => {
        const decision =
          evaluateTradingRisk(
            validInput({
              price:
                "100000",

              size:
                "0.00004",

              orderNotional:
                "4",
            })
          );

        expect(
          decision.violations
        ).toContain(
          "max-order-notional-exceeded"
        );
      }
    );

    it(
      "rejects an account with an open order",
      () => {
        const decision =
          evaluateTradingRisk(
            validInput({
              account: {
                ...validInput()
                  .account,

                openOrderCount:
                  1,
              },
            })
          );

        expect(
          decision.violations
        ).toContain(
          "max-open-orders-reached"
        );
      }
    );

    it(
      "rejects insufficient available balance",
      () => {
        const decision =
          evaluateTradingRisk(
            validInput({
              account: {
                ...validInput()
                  .account,

                availableBalance:
                  "50",
              },
            })
          );

        expect(
          decision.violations
        ).toContain(
          "available-balance-too-low"
        );
      }
    );

    it(
      "rejects excessive projected gross notional",
      () => {
        const decision =
          evaluateTradingRisk(
            validInput({
              account: {
                ...validInput()
                  .account,

                grossNotional:
                  "9",
              },
            })
          );

        expect(
          decision.violations
        ).toContain(
          "max-gross-notional-exceeded"
        );
      }
    );

    it(
      "rejects a price too close to the market",
      () => {
        const decision =
          evaluateTradingRisk(
            validInput({
              distanceBps:
                "2",
            })
          );

        expect(
          decision.violations
        ).toContain(
          "order-too-close-to-market"
        );
      }
    );

    it(
      "rejects a non-ALO order",
      () => {
        const decision =
          evaluateTradingRisk(
            validInput({
              timeInForce:
                "IOC",
            })
          );

        expect(
          decision.violations
        ).toContain(
          "time-in-force-not-allowed"
        );
      }
    );

    it(
      "rejects new exposure while the account is not flat",
      () => {
        const decision =
          evaluateTradingRisk(
            validInput({
              account: {
                ...validInput()
                  .account,

                positionCount:
                  1,
              },
            })
          );

        expect(
          decision.violations
        ).toContain(
          "account-not-flat"
        );
      }
    );

    it(
      "throws a readable error containing all violations",
      () => {
        expect(
          () =>
            assertTradingRiskAllowed(
              validInput({
                symbol:
                  "ETH-USD",

                marketDataAgeMs:
                  30_000,
              })
            )
        ).toThrow(
          "symbol-not-allowed, market-data-stale"
        );
      }
    );
  }
);
