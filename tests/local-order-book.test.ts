import {
  describe,
  expect,
  it,
} from "vitest";

import {
  bulkL2BookSchema,
} from "../src/domain/order-book.js";

import {
  LocalOrderBook,
} from "../src/market-data/local-order-book.js";

function createSnapshot(
  timestamp = 1_785_088_413_000
) {
  return bulkL2BookSchema.parse({
    updateType: "snapshot",
    symbol: "BTC-USD",

    levels: [
      [
        {
          px: "100",
          sz: "2",
          n: 1,
        },
        {
          px: "99",
          sz: "4",
          n: 2,
        },
      ],

      [
        {
          px: "101",
          sz: "3",
          n: 1,
        },
        {
          px: "102",
          sz: "5",
          n: 2,
        },
      ],
    ],

    timestamp,
  });
}

function createDelta(
  options: {
    side: "bid" | "ask";
    price: string;
    size: string;
    timestamp: number;
    symbol?: string;
  }
) {
  const level = {
    px: options.price,
    sz: options.size,
    n: 0,
  };

  return bulkL2BookSchema.parse({
    updateType: "delta",

    symbol:
      options.symbol ??
      "BTC-USD",

    levels:
      options.side === "bid"
        ? [[level], []]
        : [[], [level]],

    timestamp:
      options.timestamp,
  });
}

describe("LocalOrderBook", () => {
  it("builds the initial book from a snapshot", () => {
    const book =
      new LocalOrderBook("BTC-USD");

    book.apply(createSnapshot());

    const summary =
      book.summarize();

    expect(book.initialized).toBe(true);

    expect(summary.bestBid)
      .toBe("100");

    expect(summary.bestAsk)
      .toBe("101");

    expect(summary.midPrice)
      .toBe("100.5");

    expect(summary.spread)
      .toBe("1");

    expect(summary.bidLevelCount)
      .toBe(2);

    expect(summary.askLevelCount)
      .toBe(2);

    expect(summary.snapshotCount)
      .toBe(1);

    expect(summary.deltaCount)
      .toBe(0);
  });

  it("adds and updates price levels with deltas", () => {
    const book =
      new LocalOrderBook("BTC-USD");

    book.apply(createSnapshot());

    book.apply(
      createDelta({
        side: "bid",
        price: "100.5",
        size: "1.25",
        timestamp:
          1_785_088_413_001,
      })
    );

    expect(
      book.summarize().bestBid
    ).toBe("100.5");

    expect(
      book.getSize(
        "bid",
        "100.5"
      )
    ).toBe("1.25");

    book.apply(
      createDelta({
        side: "bid",
        price: "100.5",
        size: "2.5",
        timestamp:
          1_785_088_413_002,
      })
    );

    expect(
      book.getSize(
        "bid",
        "100.5"
      )
    ).toBe("2.5");

    expect(
      book.summarize().deltaCount
    ).toBe(2);
  });

  it("removes a level when size is zero", () => {
    const book =
      new LocalOrderBook("BTC-USD");

    book.apply(createSnapshot());

    book.apply(
      createDelta({
        side: "bid",
        price: "100",
        size: "0",
        timestamp:
          1_785_088_413_001,
      })
    );

    const summary =
      book.summarize();

    expect(summary.bestBid)
      .toBe("99");

    expect(
      book.getSize(
        "bid",
        "100"
      )
    ).toBeUndefined();
  });

  it("rejects a delta before the initial snapshot", () => {
    const book =
      new LocalOrderBook("BTC-USD");

    expect(() => {
      book.apply(
        createDelta({
          side: "bid",
          price: "100",
          size: "1",
          timestamp:
            1_785_088_413_001,
        })
      );
    }).toThrow(
      /before the initial snapshot/
    );
  });

  it("rejects stale updates", () => {
    const book =
      new LocalOrderBook("BTC-USD");

    book.apply(
      createSnapshot(
        1_785_088_413_100
      )
    );

    expect(() => {
      book.apply(
        createDelta({
          side: "ask",
          price: "101",
          size: "2",
          timestamp:
            1_785_088_413_099,
        })
      );
    }).toThrow(
      /Stale order book update rejected/
    );
  });

  it("rejects an unexpected symbol", () => {
    const book =
      new LocalOrderBook("BTC-USD");

    expect(() => {
      book.apply(
        bulkL2BookSchema.parse({
          updateType: "snapshot",
          symbol: "ETH-USD",
          levels: [
            [
              {
                px: "100",
                sz: "1",
                n: 1,
              },
            ],
            [
              {
                px: "101",
                sz: "1",
                n: 1,
              },
            ],
          ],
          timestamp:
            1_785_088_413_000,
        })
      );
    }).toThrow(
      /Unexpected order book symbol/
    );
  });

  it("rejects a crossed update without corrupting the book", () => {
    const book =
      new LocalOrderBook("BTC-USD");

    book.apply(createSnapshot());

    expect(() => {
      book.apply(
        createDelta({
          side: "bid",
          price: "102",
          size: "1",
          timestamp:
            1_785_088_413_001,
        })
      );
    }).toThrow(
      /Crossed local order book detected/
    );

    const summary =
      book.summarize();

    expect(summary.bestBid)
      .toBe("100");

    expect(summary.bestAsk)
      .toBe("101");

    expect(summary.deltaCount)
      .toBe(0);
  });
});
