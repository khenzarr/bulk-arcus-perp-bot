import {
  describe,
  expect,
  it,
} from "vitest";

import {
  Decimal,
} from "decimal.js";

import {
  createOrderIntent,
  preparePassiveOrder,
} from "../src/strategy/order-intent.js";

const roundingMarketTop = {
  bestBid:
    new Decimal("100.03"),

  bestAsk:
    new Decimal("100.07"),
};

const roundingConstraints = {
  tickSize:
    new Decimal("0.05"),

  lotSize:
    new Decimal("0.001"),

  minNotional:
    new Decimal("1"),

  pricePrecision:
    2,

  sizePrecision:
    3,
};

describe(
  "OrderIntent side-aware rounding",
  () => {
    it(
      "uses best bid and rounds a BUY price down",
      () => {
        const prepared =
          preparePassiveOrder(
            createOrderIntent({
              side:
                "BUY",

              targetNotional:
                "2",

              passiveDistanceBps:
                "50",
            }),

            roundingMarketTop,
            roundingConstraints
          );

        expect(
          prepared.isBuy
        ).toBe(true);

        expect(
          prepared.referencePrice.eq(
            roundingMarketTop.bestBid
          )
        ).toBe(true);

        expect(
          prepared.price.eq(
            "99.5"
          )
        ).toBe(true);

        expect(
          prepared.price.mod(
            roundingConstraints.tickSize
          ).eq(0)
        ).toBe(true);

        expect(
          prepared.price.lt(
            roundingMarketTop.bestBid
          )
        ).toBe(true);

        expect(
          prepared.actualDistanceBps
            .gte("50")
        ).toBe(true);
      }
    );

    it(
      "uses best ask and rounds a SELL price up",
      () => {
        const prepared =
          preparePassiveOrder(
            createOrderIntent({
              side:
                "SELL",

              targetNotional:
                "2",

              passiveDistanceBps:
                "50",
            }),

            roundingMarketTop,
            roundingConstraints
          );

        expect(
          prepared.isBuy
        ).toBe(false);

        expect(
          prepared.referencePrice.eq(
            roundingMarketTop.bestAsk
          )
        ).toBe(true);

        expect(
          prepared.price.eq(
            "100.6"
          )
        ).toBe(true);

        expect(
          prepared.price.mod(
            roundingConstraints.tickSize
          ).eq(0)
        ).toBe(true);

        expect(
          prepared.price.gt(
            roundingMarketTop.bestAsk
          )
        ).toBe(true);

        expect(
          prepared.actualDistanceBps
            .gte("50")
        ).toBe(true);
      }
    );
  }
);
