import { Decimal } from "decimal.js";

import type {
  BulkL2Book,
  BulkOrderBookLevel,
} from "../domain/order-book.js";

type BookSide = "bid" | "ask";

export interface LocalOrderBookSummary {
  symbol: string;
  bestBid: string;
  bestAsk: string;
  midPrice: string;
  spread: string;
  spreadBps: string;
  bidLevelCount: number;
  askLevelCount: number;
  lastTimestamp: number;
  snapshotCount: number;
  deltaCount: number;
}

function normalizeDecimal(value: string): string {
  return new Decimal(value).toString();
}

function applyLevel(
  side: Map<string, string>,
  level: BulkOrderBookLevel
): void {
  const price = normalizeDecimal(level.px);
  const size = new Decimal(level.sz);

  if (!size.isFinite() || size.isNegative()) {
    throw new Error(
      `Invalid order book size at price ${price}: ${level.sz}`
    );
  }

  if (size.isZero()) {
    side.delete(price);
    return;
  }

  side.set(
    price,
    size.toString()
  );
}

function applySnapshotSide(
  target: Map<string, string>,
  levels: BulkOrderBookLevel[]
): void {
  target.clear();

  for (const level of levels) {
    applyLevel(target, level);
  }
}

function findBestPrice(
  side: Map<string, string>,
  bookSide: BookSide
): Decimal {
  if (side.size === 0) {
    throw new Error(
      `Local order book has no active ${bookSide} levels.`
    );
  }

  let bestPrice: Decimal | undefined;

  for (const price of side.keys()) {
    const candidate = new Decimal(price);

    if (bestPrice === undefined) {
      bestPrice = candidate;
      continue;
    }

    if (
      bookSide === "bid" &&
      candidate.greaterThan(bestPrice)
    ) {
      bestPrice = candidate;
    }

    if (
      bookSide === "ask" &&
      candidate.lessThan(bestPrice)
    ) {
      bestPrice = candidate;
    }
  }

  if (bestPrice === undefined) {
    throw new Error(
      `Unable to determine best ${bookSide} price.`
    );
  }

  return bestPrice;
}

function validateBook(
  bids: Map<string, string>,
  asks: Map<string, string>
): void {
  const bestBid = findBestPrice(
    bids,
    "bid"
  );

  const bestAsk = findBestPrice(
    asks,
    "ask"
  );

  if (bestBid.greaterThanOrEqualTo(bestAsk)) {
    throw new Error(
      `Crossed local order book detected: bid=${bestBid.toString()}, ask=${bestAsk.toString()}.`
    );
  }
}

export class LocalOrderBook {
  readonly #expectedSymbol:
    | string
    | undefined;

  #symbol:
    | string
    | undefined;

  #bids = new Map<string, string>();
  #asks = new Map<string, string>();

  #initialized = false;
  #lastTimestamp = 0;

  #snapshotCount = 0;
  #deltaCount = 0;

  constructor(expectedSymbol?: string) {
    this.#expectedSymbol =
      expectedSymbol;
  }

  get initialized(): boolean {
    return this.#initialized;
  }

  apply(book: BulkL2Book): void {
    this.#validateSymbol(book.symbol);

    if (
      this.#initialized &&
      book.timestamp < this.#lastTimestamp
    ) {
      throw new Error(
        `Stale order book update rejected: received=${book.timestamp}, current=${this.#lastTimestamp}.`
      );
    }

    /*
     * Work on copies so a malformed or crossed update
     * cannot partially corrupt the active local book.
     */
    const nextBids =
      book.updateType === "snapshot"
        ? new Map<string, string>()
        : new Map(this.#bids);

    const nextAsks =
      book.updateType === "snapshot"
        ? new Map<string, string>()
        : new Map(this.#asks);

    const [
      bidLevels,
      askLevels,
    ] = book.levels;

    if (book.updateType === "snapshot") {
      applySnapshotSide(
        nextBids,
        bidLevels
      );

      applySnapshotSide(
        nextAsks,
        askLevels
      );
    } else {
      if (!this.#initialized) {
        throw new Error(
          "Cannot apply an L2 delta before the initial snapshot."
        );
      }

      const updatedSideCount =
        Number(bidLevels.length > 0) +
        Number(askLevels.length > 0);

      const totalLevelCount =
        bidLevels.length +
        askLevels.length;

      if (updatedSideCount !== 1) {
        throw new Error(
          "An L2 delta must update exactly one side of the order book."
        );
      }

      if (totalLevelCount !== 1) {
        throw new Error(
          `An L2 delta must contain exactly one price level; received ${totalLevelCount}.`
        );
      }

      const bidLevel = bidLevels[0];
      const askLevel = askLevels[0];

      if (bidLevel !== undefined) {
        applyLevel(
          nextBids,
          bidLevel
        );
      }

      if (askLevel !== undefined) {
        applyLevel(
          nextAsks,
          askLevel
        );
      }
    }

    validateBook(
      nextBids,
      nextAsks
    );

    this.#bids = nextBids;
    this.#asks = nextAsks;
    this.#symbol = book.symbol;
    this.#lastTimestamp =
      book.timestamp;
    this.#initialized = true;

    if (book.updateType === "snapshot") {
      this.#snapshotCount += 1;
    } else {
      this.#deltaCount += 1;
    }
  }

  getSize(
    side: BookSide,
    price: string
  ): string | undefined {
    const normalizedPrice =
      normalizeDecimal(price);

    return side === "bid"
      ? this.#bids.get(normalizedPrice)
      : this.#asks.get(normalizedPrice);
  }

  summarize(): LocalOrderBookSummary {
    if (
      !this.#initialized ||
      this.#symbol === undefined
    ) {
      throw new Error(
        "Local order book is not initialized."
      );
    }

    const bestBid =
      findBestPrice(
        this.#bids,
        "bid"
      );

    const bestAsk =
      findBestPrice(
        this.#asks,
        "ask"
      );

    if (
      bestBid.greaterThanOrEqualTo(bestAsk)
    ) {
      throw new Error(
        `Crossed local order book detected: bid=${bestBid.toString()}, ask=${bestAsk.toString()}.`
      );
    }

    const spread =
      bestAsk.minus(bestBid);

    const midPrice =
      bestAsk
        .plus(bestBid)
        .dividedBy(2);

    const spreadBps =
      spread
        .dividedBy(midPrice)
        .times(10_000);

    return {
      symbol: this.#symbol,
      bestBid:
        bestBid.toString(),
      bestAsk:
        bestAsk.toString(),
      midPrice:
        midPrice.toString(),
      spread:
        spread.toString(),
      spreadBps:
        spreadBps
          .toSignificantDigits(12)
          .toString(),
      bidLevelCount:
        this.#bids.size,
      askLevelCount:
        this.#asks.size,
      lastTimestamp:
        this.#lastTimestamp,
      snapshotCount:
        this.#snapshotCount,
      deltaCount:
        this.#deltaCount,
    };
  }

  #validateSymbol(symbol: string): void {
    if (
      this.#expectedSymbol !== undefined &&
      symbol !== this.#expectedSymbol
    ) {
      throw new Error(
        `Unexpected order book symbol: expected=${this.#expectedSymbol}, received=${symbol}.`
      );
    }

    if (
      this.#symbol !== undefined &&
      symbol !== this.#symbol
    ) {
      throw new Error(
        `Order book symbol changed from ${this.#symbol} to ${symbol}.`
      );
    }
  }
}
