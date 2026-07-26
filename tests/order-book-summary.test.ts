import { describe, expect, it } from "vitest";

import { bulkL2BookSchema } from "../src/domain/order-book.js";
import { summarizeOrderBook } from "../src/market-data/order-book-summary.js";

describe("Bulk L2 order book schema", () => {
  it("normalizes nanosecond timestamps to milliseconds", () => {
    const parsed = bulkL2BookSchema.parse({
      updateType: "snapshot",
      symbol: "BTC-USD",
      levels: [
        [
          {
            px: 64_704,
            sz: 17.5,
            n: 2,
          },
        ],
        [
          {
            px: 64_704.25,
            sz: 17.25,
            n: 3,
          },
        ],
      ],
      timestamp: "1785086734034000000",
    });

    expect(parsed.timestamp).toBe(1785086734034);
  });

  it("normalizes decimal values to strings", () => {
    const parsed = bulkL2BookSchema.parse({
      updateType: "snapshot",
      symbol: "BTC-USD",
      levels: [
        [
          {
            px: 64_704,
            sz: 17.5,
            n: 2,
          },
        ],
        [
          {
            px: "64704.25",
            sz: "17.2500",
            n: 3,
          },
        ],
      ],
      timestamp: 1785086734034,
    });

    expect(parsed.levels[0][0]?.px).toBe("64704");
    expect(parsed.levels[0][0]?.sz).toBe("17.5");
    expect(parsed.levels[1][0]?.px).toBe("64704.25");
    expect(parsed.levels[1][0]?.sz).toBe("17.25");
  });
});

describe("Bulk order book summary", () => {
  it("finds the actual best bid and best ask", () => {
    const orderBook = bulkL2BookSchema.parse({
      updateType: "snapshot",
      symbol: "BTC-USD",
      levels: [
        [
          { px: 64_703, sz: 2, n: 1 },
          { px: 64_704, sz: 17.5, n: 2 },
          { px: 64_702, sz: 4, n: 1 },
        ],
        [
          { px: 64_705, sz: 1, n: 1 },
          { px: 64_704.25, sz: 17.25, n: 3 },
          { px: 64_706, sz: 5, n: 2 },
        ],
      ],
      timestamp: Date.now(),
    });

    const summary = summarizeOrderBook(orderBook);

    expect(summary.symbol).toBe("BTC-USD");
    expect(summary.bestBid).toBe("64704");
    expect(summary.bestAsk).toBe("64704.25");
    expect(summary.midPrice).toBe("64704.125");
    expect(summary.spread).toBe("0.25");
    expect(summary.bidSize).toBe("17.5");
    expect(summary.askSize).toBe("17.25");
  });

  it("ignores levels whose size is zero", () => {
    const orderBook = bulkL2BookSchema.parse({
      updateType: "snapshot",
      symbol: "BTC-USD",
      levels: [
        [
          { px: 65_000, sz: 0, n: 0 },
          { px: 64_704, sz: 2, n: 1 },
        ],
        [
          { px: 64_704.25, sz: 3, n: 1 },
          { px: 64_000, sz: 0, n: 0 },
        ],
      ],
      timestamp: Date.now(),
    });

    const summary = summarizeOrderBook(orderBook);

    expect(summary.bestBid).toBe("64704");
    expect(summary.bestAsk).toBe("64704.25");
  });

  it("rejects a crossed order book", () => {
    const crossedBook = bulkL2BookSchema.parse({
      updateType: "snapshot",
      symbol: "BTC-USD",
      levels: [
        [
          { px: 64_705, sz: 1, n: 1 },
        ],
        [
          { px: 64_704, sz: 1, n: 1 },
        ],
      ],
      timestamp: Date.now(),
    });

    expect(() => summarizeOrderBook(crossedBook))
      .toThrow(/Crossed order book detected/);
  });

  it("rejects an empty active side", () => {
    const emptyBidBook = bulkL2BookSchema.parse({
      updateType: "snapshot",
      symbol: "BTC-USD",
      levels: [
        [
          { px: 64_704, sz: 0, n: 0 },
        ],
        [
          { px: 64_704.25, sz: 1, n: 1 },
        ],
      ],
      timestamp: Date.now(),
    });

    expect(() => summarizeOrderBook(emptyBidBook))
      .toThrow(/no active bid levels/);
  });
});
