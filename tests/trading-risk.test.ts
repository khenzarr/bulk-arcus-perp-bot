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

    leverage:
      "2",

    stopLoss: {
      present:
        true,

      price:
        "62000",
    },

    liquidationPrice:
      "40000",

    selfTradePrevention:
      true,

    performance: {
      dailyRealizedPnl:
        "0",

      consecutiveLosses:
        0,
    },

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

    stopLoss:
      overrides.stopLoss ===
      undefined
        ? (
            base.stopLoss ??
            null
          )
        : overrides.stopLoss,

    performance:
      overrides.performance ===
      undefined
        ? (
            base.performance ??
            null
          )
        : overrides.performance,
  };
}

describe(
  "Trading risk engine V2",
  () => {
    it(
      "allows a fully evidenced conservative candidate",
      () => {
        const decision =
          assertTradingRiskAllowed(
            validInput()
          );

        expect(
          decision.allowed
        ).toBe(
          true
        );

        expect(
          decision.violations
        ).toEqual(
          []
        );

        expect(
          decision
            .metrics
            .proposedOrderMargin
        ).toBe(
          "1.029112576"
        );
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
      "rejects an order above the fixed testnet cap",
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
      "allows one existing position but blocks a third position",
      () => {
        const onePosition =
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
          onePosition
            .violations
        ).not.toContain(
          "max-position-count-reached"
        );

        const twoPositions =
          evaluateTradingRisk(
            validInput({
              account: {
                ...validInput()
                  .account,

                positionCount:
                  2,
              },
            })
          );

        expect(
          twoPositions
            .violations
        ).toContain(
          "max-position-count-reached"
        );
      }
    );

    it(
      "rejects missing V2 evidence fail closed",
      () => {
        const decision =
          evaluateTradingRisk({
            ...validInput(),

            leverage:
              null,

            stopLoss:
              null,

            liquidationPrice:
              null,

            selfTradePrevention:
              false,

            performance:
              null,
          });

        expect(
          decision.violations
        ).toEqual(
          expect.arrayContaining([
            "leverage-unavailable",
            "stop-loss-required",
            "liquidation-price-unavailable",
            "self-trade-prevention-required",
            "daily-pnl-unavailable",
            "consecutive-loss-count-unavailable",
          ])
        );
      }
    );

    it(
      "rejects 40x leverage",
      () => {
        const decision =
          evaluateTradingRisk(
            validInput({
              leverage:
                "40",
            })
          );

        expect(
          decision.violations
        ).toContain(
          "leverage-not-allowed"
        );

        expect(
          decision.allowed
        ).toBe(
          false
        );
      }
    );

    it(
      "accepts only 2x and 3x leverage",
      () => {
        for (
          const leverage of
          [
            "2",
            "3",
          ]
        ) {
          expect(
            evaluateTradingRisk(
              validInput({
                leverage,
              })
            ).allowed
          ).toBe(
            true
          );
        }

        for (
          const leverage of
          [
            "1",
            "5",
            "10",
            "20",
          ]
        ) {
          expect(
            evaluateTradingRisk(
              validInput({
                leverage,
              })
            ).violations
          ).toContain(
            "leverage-not-allowed"
          );
        }
      }
    );

    it(
      "enforces the two percent order-margin cap",
      () => {
        const decision =
          evaluateTradingRisk(
            validInput({
              price:
                "100",

              size:
                "0.5",

              orderNotional:
                "50",

              account: {
                ...validInput()
                  .account,

                availableBalance:
                  "1000",
              },
            }),
            {
              ...undefinedRiskLimits(),

              maxOrderNotional:
                "100",

              maxGrossNotional:
                "100",
            }
          );

        expect(
          decision.violations
        ).toContain(
          "max-order-margin-percent-exceeded"
        );
      }
    );

    it(
      "enforces the ten percent total-margin cap",
      () => {
        const decision =
          evaluateTradingRisk(
            validInput({
              account: {
                ...validInput()
                  .account,

                marginUsed:
                  "99.5",
              },
            })
          );

        expect(
          decision.violations
        ).toContain(
          "max-total-margin-percent-exceeded"
        );
      }
    );

    it(
      "requires a directionally valid stop loss",
      () => {
        const missing =
          evaluateTradingRisk(
            validInput({
              stopLoss: {
                present:
                  false,

                price:
                  null,
              },
            })
          );

        expect(
          missing.violations
        ).toContain(
          "stop-loss-required"
        );

        const invalidLong =
          evaluateTradingRisk(
            validInput({
              stopLoss: {
                present:
                  true,

                price:
                  "65000",
              },
            })
          );

        expect(
          invalidLong
            .violations
        ).toContain(
          "invalid-stop-loss-price"
        );
      }
    );

    it(
      "enforces long liquidation distance of at least 30 percent",
      () => {
        const decision =
          evaluateTradingRisk(
            validInput({
              liquidationPrice:
                "50000",
            })
          );

        expect(
          decision.violations
        ).toContain(
          "long-liquidation-distance-too-low"
        );
      }
    );

    it(
      "enforces short liquidation distance of at least 50 percent",
      () => {
        const safeShort =
          evaluateTradingRisk(
            validInput({
              side:
                "SELL",

              stopLoss: {
                present:
                  true,

                price:
                  "65000",
              },

              liquidationPrice:
                "97000",
            })
          );

        expect(
          safeShort.violations
        ).not.toContain(
          "short-liquidation-distance-too-low"
        );

        const unsafeShort =
          evaluateTradingRisk(
            validInput({
              side:
                "SELL",

              stopLoss: {
                present:
                  true,

                price:
                  "65000",
              },

              liquidationPrice:
                "90000",
            })
          );

        expect(
          unsafeShort
            .violations
        ).toContain(
          "short-liquidation-distance-too-low"
        );
      }
    );

    it(
      "allows a verified flat-account first entry without fabricating a liquidation price",
      () => {
        const decision =
          evaluateTradingRisk(
            validInput({
              liquidationPrice:
                null,

              flatEntryLiquidationProtection:
                true,
            })
          );

        expect(
          decision.allowed
        ).toBe(
          true
        );

        expect(
          decision.violations
        ).not.toContain(
          "liquidation-price-unavailable"
        );

        expect(
          decision
            .metrics
            .liquidationMode
        ).toBe(
          "flat-entry"
        );
      }
    );

    it(
      "rejects a flat-entry liquidation claim when the account is not flat",
      () => {
        const decision =
          evaluateTradingRisk(
            validInput({
              liquidationPrice:
                null,

              flatEntryLiquidationProtection:
                true,

              account: {
                ...validInput()
                  .account,

                grossNotional:
                  "10",

                marginUsed:
                  "5",

                positionCount:
                  1,
              },
            })
          );

        expect(
          decision.violations
        ).toEqual(
          expect.arrayContaining([
            "flat-entry-liquidation-proof-invalid",
            "liquidation-price-unavailable",
          ])
        );
      }
    );

    it(
      "keeps missing liquidation evidence blocked without the explicit flat-entry policy",
      () => {
        const decision =
          evaluateTradingRisk(
            validInput({
              liquidationPrice:
                null,
            })
          );

        expect(
          decision.violations
        ).toContain(
          "liquidation-price-unavailable"
        );

        expect(
          decision
            .metrics
            .liquidationMode
        ).toBe(
          "unavailable"
        );
      }
    );

    it(
      "requires self-trade prevention evidence",
      () => {
        const decision =
          evaluateTradingRisk(
            validInput({
              selfTradePrevention:
                false,
            })
          );

        expect(
          decision.violations
        ).toContain(
          "self-trade-prevention-required"
        );
      }
    );

    it(
      "locks after daily loss exceeds two percent",
      () => {
        const decision =
          evaluateTradingRisk(
            validInput({
              performance: {
                dailyRealizedPnl:
                  "-21",

                consecutiveLosses:
                  0,
              },
            })
          );

        expect(
          decision.violations
        ).toContain(
          "daily-loss-limit-exceeded"
        );
      }
    );

    it(
      "locks after three consecutive losses",
      () => {
        const decision =
          evaluateTradingRisk(
            validInput({
              performance: {
                dailyRealizedPnl:
                  "0",

                consecutiveLosses:
                  3,
              },
            })
          );

        expect(
          decision.violations
        ).toContain(
          "consecutive-loss-limit-reached"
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

function undefinedRiskLimits() {
  return {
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
  } as const;
}