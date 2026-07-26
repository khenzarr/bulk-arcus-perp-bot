import { Decimal } from "decimal.js";

import type {
  BulkL2Book,
  BulkOrderBookLevel,
} from "../domain/order-book.js";

export interface OrderBookSummary {
  symbol: string;
  bestBid: string;
  bestAsk: string;
  midPrice: string;
  spread: string;
  spreadBps: string;
  bidSize: string;
  askSize: string;
  snapshotAgeMs: number;
}

function findBestBid(
  levels: BulkOrderBookLevel[]
): BulkOrderBookLevel {
  const activeLevels = levels.filter((level) =>
    new Decimal(level.sz).greaterThan(0)
  );

  if (activeLevels.length === 0) {
    throw new Error("Bulk order book contains no active bid levels.");
  }

  return activeLevels.reduce((best, current) =>
    new Decimal(current.px).greaterThan(best.px)
      ? current
      : best
  );
}

function findBestAsk(
  levels: BulkOrderBookLevel[]
): BulkOrderBookLevel {
  const activeLevels = levels.filter((level) =>
    new Decimal(level.sz).greaterThan(0)
  );

  if (activeLevels.length === 0) {
    throw new Error("Bulk order book contains no active ask levels.");
  }

  return activeLevels.reduce((best, current) =>
    new Decimal(current.px).lessThan(best.px)
      ? current
      : best
  );
}

function formatDecimal(value: Decimal): string {
  return value
    .toSignificantDigits(12)
    .toString();
}

export function summarizeOrderBook(
  orderBook: BulkL2Book
): OrderBookSummary {
  if (orderBook.updateType !== "snapshot") {
    throw new Error(
      `Expected L2 snapshot but received ${orderBook.updateType}.`
    );
  }

  const [bidLevels, askLevels] = orderBook.levels;

  const bestBidLevel = findBestBid(bidLevels);
  const bestAskLevel = findBestAsk(askLevels);

  const bestBid = new Decimal(bestBidLevel.px);
  const bestAsk = new Decimal(bestAskLevel.px);

  if (bestBid.greaterThanOrEqualTo(bestAsk)) {
    throw new Error(
      `Crossed order book detected: bid=${bestBid.toString()}, ask=${bestAsk.toString()}.`
    );
  }

  const spread = bestAsk.minus(bestBid);
  const midPrice = bestAsk.plus(bestBid).dividedBy(2);
  const spreadBps = spread
    .dividedBy(midPrice)
    .times(10_000);

  return {
    symbol: orderBook.symbol,
    bestBid: formatDecimal(bestBid),
    bestAsk: formatDecimal(bestAsk),
    midPrice: formatDecimal(midPrice),
    spread: formatDecimal(spread),
    spreadBps: formatDecimal(spreadBps),
    bidSize: formatDecimal(
      new Decimal(bestBidLevel.sz)
    ),
    askSize: formatDecimal(
      new Decimal(bestAskLevel.sz)
    ),
    snapshotAgeMs: Math.max(
      0,
      Date.now() - orderBook.timestamp
    ),
  };
}

