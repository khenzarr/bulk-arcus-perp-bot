import { Decimal } from "decimal.js";

export type OrderSide =
  | "BUY"
  | "SELL";

export type OrderIntent = {
  symbol: string;
  side: OrderSide;
  orderType: "LIMIT";
  timeInForce: "ALO";
  reduceOnly: boolean;
  targetNotional: Decimal;
  passiveDistanceBps: Decimal;
};

export type MarketTop = {
  bestBid: Decimal;
  bestAsk: Decimal;
};

export type MarketConstraints = {
  tickSize: Decimal;
  lotSize: Decimal;
  minNotional: Decimal;
  pricePrecision: number;
  sizePrecision: number;
};

export type PreparedOrderIntent = {
  intent: OrderIntent;
  referencePrice: Decimal;
  price: Decimal;
  size: Decimal;
  notional: Decimal;
  actualDistanceBps: Decimal;
  isBuy: boolean;
};

type DecimalInput =
  | Decimal
  | string
  | number;

type CreateOrderIntentInput = {
  symbol?: string;
  side: OrderSide;
  targetNotional: DecimalInput;
  passiveDistanceBps: DecimalInput;
  reduceOnly?: boolean;
};

function assertPositive(
  value: Decimal,
  label: string
): void {
  if (
    !value.isFinite() ||
    value.lte(0)
  ) {
    throw new Error(
      `${label} must be positive.`
    );
  }
}

function roundDownToStep(
  value: Decimal,
  step: Decimal,
  precision: number
): Decimal {
  return value
    .div(step)
    .floor()
    .mul(step)
    .toDecimalPlaces(
      precision,
      Decimal.ROUND_DOWN
    );
}

function roundUpToStep(
  value: Decimal,
  step: Decimal,
  precision: number
): Decimal {
  return value
    .div(step)
    .ceil()
    .mul(step)
    .toDecimalPlaces(
      precision,
      Decimal.ROUND_UP
    );
}

export function createOrderIntent(
  input: CreateOrderIntentInput
): OrderIntent {
  const symbol =
    input.symbol?.trim() ||
    "BTC-USD";

  const targetNotional =
    new Decimal(
      input.targetNotional
    );

  const passiveDistanceBps =
    new Decimal(
      input.passiveDistanceBps
    );

  assertPositive(
    targetNotional,
    "Target notional"
  );

  assertPositive(
    passiveDistanceBps,
    "Passive distance"
  );

  if (
    passiveDistanceBps.gte(
      10_000
    )
  ) {
    throw new Error(
      "Passive distance must remain below 10000 bps."
    );
  }

  return {
    symbol,
    side:
      input.side,

    orderType:
      "LIMIT",

    timeInForce:
      "ALO",

    reduceOnly:
      input.reduceOnly ??
      false,

    targetNotional,
    passiveDistanceBps,
  };
}

export function preparePassiveOrder(
  intent: OrderIntent,
  marketTop: MarketTop,
  constraints: MarketConstraints
): PreparedOrderIntent {
  assertPositive(
    marketTop.bestBid,
    "Best bid"
  );

  assertPositive(
    marketTop.bestAsk,
    "Best ask"
  );

  if (
    marketTop.bestAsk.lte(
      marketTop.bestBid
    )
  ) {
    throw new Error(
      "Market top is crossed or invalid."
    );
  }

  assertPositive(
    constraints.tickSize,
    "Tick size"
  );

  assertPositive(
    constraints.lotSize,
    "Lot size"
  );

  assertPositive(
    constraints.minNotional,
    "Minimum notional"
  );

  const isBuy =
    intent.side ===
    "BUY";

  const referencePrice =
    isBuy
      ? marketTop.bestBid
      : marketTop.bestAsk;

  const distanceRatio =
    intent.passiveDistanceBps
      .div(10_000);

  const rawPrice =
    isBuy
      ? referencePrice.mul(
          new Decimal(1)
            .minus(
              distanceRatio
            )
        )
      : referencePrice.mul(
          new Decimal(1)
            .plus(
              distanceRatio
            )
        );

  const price =
    isBuy
      ? roundDownToStep(
          rawPrice,
          constraints.tickSize,
          constraints.pricePrecision
        )
      : roundUpToStep(
          rawPrice,
          constraints.tickSize,
          constraints.pricePrecision
        );

  assertPositive(
    price,
    "Prepared price"
  );

  if (
    isBuy &&
    !price.lt(
      marketTop.bestBid
    )
  ) {
    throw new Error(
      "Passive BUY price must remain below best bid."
    );
  }

  if (
    !isBuy &&
    !price.gt(
      marketTop.bestAsk
    )
  ) {
    throw new Error(
      "Passive SELL price must remain above best ask."
    );
  }

  const effectiveTargetNotional =
    Decimal.max(
      intent.targetNotional,
      constraints.minNotional
    );

  let size =
    roundUpToStep(
      effectiveTargetNotional
        .div(price),

      constraints.lotSize,
      constraints.sizePrecision
    );

  let notional =
    size.mul(price);

  if (
    notional.lt(
      effectiveTargetNotional
    )
  ) {
    size =
      size
        .add(
          constraints.lotSize
        )
        .toDecimalPlaces(
          constraints.sizePrecision,
          Decimal.ROUND_UP
        );

    notional =
      size.mul(price);
  }

  const actualDistanceBps =
    isBuy
      ? referencePrice
          .minus(price)
          .div(referencePrice)
          .mul(10_000)
      : price
          .minus(referencePrice)
          .div(referencePrice)
          .mul(10_000);

  return {
    intent,
    referencePrice,
    price,
    size,
    notional,
    actualDistanceBps,
    isBuy,
  };
}
