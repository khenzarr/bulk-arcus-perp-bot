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

const marketTop = {
  bestBid:
    new Decimal("65000"),

  bestAsk:
    new Decimal("65000.5"),
};

const constraints = {
  tickSize:
    new Decimal("0.001"),

  lotSize:
    new Decimal("0.000001"),

  minNotional:
    new Decimal("1"),

  pricePrecision:
    3,

  sizePrecision:
    6,
};

describe(
  "OrderIntent",
  () => {
    it(
      "creates a normalized BUY intent",
      () => {
        const intent =
          createOrderIntent({
            side:
              "BUY",

            targetNotional:
              "2",

            passiveDistanceBps:
              "50",
          });

        expect(
          intent.symbol
        ).toBe(
          "BTC-USD"
        );

        expect(
          intent.side
        ).toBe(
          "BUY"
        );

        expect(
          intent.timeInForce
        ).toBe(
          "ALO"
        );

        expect(
          intent.targetNotional
            .eq("2")
        ).toBe(true);
      }
    );

    it(
      "prepares a passive BUY below best bid",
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

            marketTop,
            constraints
          );

        expect(
          prepared.isBuy
        ).toBe(true);

        expect(
          prepared.price.lt(
            marketTop.bestBid
          )
        ).toBe(true);

        expect(
          prepared.price.mod(
            constraints.tickSize
          ).eq(0)
        ).toBe(true);

        expect(
          prepared.size.mod(
            constraints.lotSize
          ).eq(0)
        ).toBe(true);

        expect(
          prepared.notional.gte(
            "2"
          )
        ).toBe(true);

        expect(
          prepared.actualDistanceBps
            .gte("50")
        ).toBe(true);
      }
    );

    it(
      "prepares a passive SELL above best ask",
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

            marketTop,
            constraints
          );

        expect(
          prepared.isBuy
        ).toBe(false);

        expect(
          prepared.price.gt(
            marketTop.bestAsk
          )
        ).toBe(true);

        expect(
          prepared.price.mod(
            constraints.tickSize
          ).eq(0)
        ).toBe(true);

        expect(
          prepared.size.mod(
            constraints.lotSize
          ).eq(0)
        ).toBe(true);

        expect(
          prepared.notional.gte(
            "2"
          )
        ).toBe(true);

        expect(
          prepared.actualDistanceBps
            .gte("50")
        ).toBe(true);
      }
    );

    it(
      "raises target notional to exchange minimum",
      () => {
        const prepared =
          preparePassiveOrder(
            createOrderIntent({
              side:
                "BUY",

              targetNotional:
                "0.25",

              passiveDistanceBps:
                "50",
            }),

            marketTop,
            {
              ...constraints,

              minNotional:
                new Decimal("5"),
            }
          );

        expect(
          prepared.notional.gte(
            "5"
          )
        ).toBe(true);
      }
    );

    it.each([
      [
        "0",
        "50",
      ],

      [
        "-1",
        "50",
      ],

      [
        "2",
        "0",
      ],

      [
        "2",
        "10000",
      ],
    ])(
      "rejects invalid notional %s or distance %s",
      (
        targetNotional,
        passiveDistanceBps
      ) => {
        expect(
          () =>
            createOrderIntent({
              side:
                "BUY",

              targetNotional,

              passiveDistanceBps,
            })
        ).toThrow();
      }
    );
  }
);
