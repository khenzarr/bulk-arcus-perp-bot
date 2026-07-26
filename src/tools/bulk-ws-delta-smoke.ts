import WebSocket, {
  type RawData,
} from "ws";

import { z } from "zod";

import {
  bulkL2DeltaMessageSchema,
  bulkSubscriptionResponseSchema,
} from "../adapters/bulk/bulk-ws-schema.js";

import { loadEnvironment } from "../config/env.js";

import type {
  OrderBookSummary,
} from "../market-data/order-book-summary.js";

import {
  summarizeOrderBook,
} from "../market-data/order-book-summary.js";

import { createLogger } from "../telemetry/logger.js";

const settingsSchema = z.object({
  BULK_WS_DELTA_OBSERVE_SECONDS: z.coerce
    .number()
    .int()
    .min(5)
    .max(300)
    .default(10),

  BULK_WS_DELTA_MIN_MESSAGES: z.coerce
    .number()
    .int()
    .min(1)
    .max(100_000)
    .default(1),
});

interface DeltaResult {
  topic: string;
  symbol: string;
  snapshotCount: number;
  deltaCount: number;
  bidDeltaCount: number;
  askDeltaCount: number;
  removedLevelCount: number;
  nonZeroNCount: number;
  durationMs: number;
  maxDeltaGapMs: number;
  initialBestBid: string;
  initialBestAsk: string;
}

async function main(): Promise<void> {
  const environment = loadEnvironment();
  const settings = settingsSchema.parse(process.env);
  const logger = createLogger(environment);

  if (environment.EXCHANGE !== "bulk") {
    throw new Error(
      "Bulk L2 delta smoke test requires EXCHANGE=bulk."
    );
  }

  if (
    environment.BOT_MODE === "execute" ||
    environment.ENABLE_TRADING
  ) {
    throw new Error(
      "L2 delta smoke test refuses to run while trading is enabled."
    );
  }

  const expectedTopic =
    `l2delta.${environment.BULK_MARKET}`;

  logger.info(
    {
      endpoint: environment.BULK_WS_URL,
      symbol: environment.BULK_MARKET,
      expectedTopic,
      observeSeconds:
        settings.BULK_WS_DELTA_OBSERVE_SECONDS,
      minimumDeltas:
        settings.BULK_WS_DELTA_MIN_MESSAGES,
    },
    "Starting read-only Bulk L2 delta smoke test."
  );

  const result = await new Promise<DeltaResult>(
    (resolve, reject) => {
      const socket = new WebSocket(
        environment.BULK_WS_URL,
        {
          perMessageDeflate: true,
        }
      );

      let settled = false;
      let subscriptionConfirmed = false;

      let initialSummary:
        | OrderBookSummary
        | undefined;

      let snapshotCount = 0;
      let deltaCount = 0;
      let bidDeltaCount = 0;
      let askDeltaCount = 0;
      let removedLevelCount = 0;
      let nonZeroNCount = 0;
      let maxDeltaGapMs = 0;

      let startedAt: number | undefined;
      let lastDeltaAt: number | undefined;

      let observationTimer:
        | NodeJS.Timeout
        | undefined;

      const overallTimeout = setTimeout(() => {
        fail(
          new Error(
            "Bulk L2 delta smoke test exceeded its overall timeout."
          )
        );
      },
      environment.BULK_WS_TIMEOUT_MS +
        settings.BULK_WS_DELTA_OBSERVE_SECONDS *
          1000);

      function clearTimers(): void {
        clearTimeout(overallTimeout);

        if (observationTimer !== undefined) {
          clearTimeout(observationTimer);
        }
      }

      function closeSocket(): void {
        if (socket.readyState === WebSocket.OPEN) {
          socket.close(
            1000,
            "delta-smoke-complete"
          );
        }

        const forceCloseTimer = setTimeout(() => {
          if (
            socket.readyState !== WebSocket.CLOSED
          ) {
            socket.terminate();
          }
        }, 500);

        forceCloseTimer.unref();
      }

      function fail(error: Error): void {
        if (settled) {
          return;
        }

        settled = true;
        clearTimers();
        socket.terminate();
        reject(error);
      }

      function finishObservation(): void {
        if (settled) {
          return;
        }

        if (!subscriptionConfirmed) {
          fail(
            new Error(
              "Bulk L2 delta subscription was not confirmed."
            )
          );
          return;
        }

        if (
          initialSummary === undefined ||
          startedAt === undefined
        ) {
          fail(
            new Error(
              "Bulk L2 delta stream did not provide an initial snapshot."
            )
          );
          return;
        }

        if (
          deltaCount <
          settings.BULK_WS_DELTA_MIN_MESSAGES
        ) {
          fail(
            new Error(
              `Only ${deltaCount} delta messages were received; minimum required is ${settings.BULK_WS_DELTA_MIN_MESSAGES}.`
            )
          );
          return;
        }

        settled = true;
        clearTimers();

        resolve({
          topic: expectedTopic,
          symbol: initialSummary.symbol,
          snapshotCount,
          deltaCount,
          bidDeltaCount,
          askDeltaCount,
          removedLevelCount,
          nonZeroNCount,
          durationMs: Date.now() - startedAt,
          maxDeltaGapMs,
          initialBestBid:
            initialSummary.bestBid,
          initialBestAsk:
            initialSummary.bestAsk,
        });

        closeSocket();
      }

      socket.once("open", () => {
        logger.info(
          "Bulk L2 delta WebSocket connection opened."
        );

        socket.send(
          JSON.stringify({
            method: "subscribe",

            subscription: [
              {
                type: "l2Delta",
                symbol:
                  environment.BULK_MARKET,
              },
            ],
          })
        );
      });

      socket.on(
        "message",
        (rawData: RawData) => {
          try {
            const payload =
              JSON.parse(
                rawData.toString()
              ) as unknown;

            if (
              typeof payload !== "object" ||
              payload === null ||
              !("type" in payload)
            ) {
              return;
            }

            const messageType = (
              payload as {
                type?: unknown;
              }
            ).type;

            if (
              messageType ===
              "subscriptionResponse"
            ) {
              const response =
                bulkSubscriptionResponseSchema
                  .parse(payload);

              if (
                !response.topics.includes(
                  expectedTopic
                )
              ) {
                throw new Error(
                  `Unexpected Bulk topics: ${response.topics.join(", ")}`
                );
              }

              subscriptionConfirmed = true;

              logger.info(
                {
                  topics: response.topics,
                },
                "Bulk L2 delta subscription confirmed."
              );

              return;
            }

            if (messageType !== "l2Delta") {
              return;
            }

            const message =
              bulkL2DeltaMessageSchema.parse(
                payload
              );

            if (
              message.topic !== expectedTopic
            ) {
              return;
            }

            const book = message.data.book;

            if (
              book.symbol !==
              environment.BULK_MARKET
            ) {
              throw new Error(
                `Unexpected market in delta stream: ${book.symbol}`
              );
            }

            if (
              book.updateType === "snapshot"
            ) {
              const summary =
                summarizeOrderBook(book);

              snapshotCount += 1;

              if (
                initialSummary === undefined
              ) {
                initialSummary = summary;
                startedAt = Date.now();

                console.table([
                  {
                    symbol: summary.symbol,
                    bestBid: summary.bestBid,
                    bestAsk: summary.bestAsk,
                    midPrice:
                      summary.midPrice,
                    spreadBps:
                      summary.spreadBps,
                  },
                ]);

                logger.info(
                  {
                    symbol: summary.symbol,
                    bestBid:
                      summary.bestBid,
                    bestAsk:
                      summary.bestAsk,
                  },
                  "Bulk L2 delta initial snapshot validated."
                );

                observationTimer =
                  setTimeout(
                    finishObservation,
                    settings
                      .BULK_WS_DELTA_OBSERVE_SECONDS *
                      1000
                  );
              }

              return;
            }

            if (
              initialSummary === undefined
            ) {
              throw new Error(
                "Bulk delivered a delta before the initial snapshot."
              );
            }

            const [
              bidLevels,
              askLevels,
            ] = book.levels;

            const totalLevelCount =
              bidLevels.length +
              askLevels.length;

            const updatedSideCount =
              Number(bidLevels.length > 0) +
              Number(askLevels.length > 0);

            if (updatedSideCount !== 1) {
              throw new Error(
                "Bulk L2 delta must update exactly one side."
              );
            }

            if (totalLevelCount !== 1) {
              throw new Error(
                `Bulk L2 delta must contain exactly one price level; received ${totalLevelCount}.`
              );
            }

            const level =
              bidLevels[0] ??
              askLevels[0];

            if (level === undefined) {
              throw new Error(
                "Bulk L2 delta contained no price level."
              );
            }

            const receivedAt = Date.now();

            if (lastDeltaAt !== undefined) {
              maxDeltaGapMs = Math.max(
                maxDeltaGapMs,
                receivedAt - lastDeltaAt
              );
            }

            lastDeltaAt = receivedAt;
            deltaCount += 1;

            if (bidLevels.length === 1) {
              bidDeltaCount += 1;
            }

            if (askLevels.length === 1) {
              askDeltaCount += 1;
            }

            if (level.sz === "0") {
              removedLevelCount += 1;
            }

            if (level.n !== 0) {
              nonZeroNCount += 1;
            }
          } catch (error: unknown) {
            const normalizedError =
              error instanceof Error
                ? error
                : new Error(
                    "Unknown Bulk L2 delta message error."
                  );

            fail(normalizedError);
          }
        }
      );

      socket.once(
        "error",
        (error: Error) => {
          fail(error);
        }
      );

      socket.once(
        "close",
        (
          code: number,
          reason: Buffer
        ) => {
          if (settled) {
            return;
          }

          fail(
            new Error(
              `Bulk L2 delta WebSocket closed early. code=${code}, reason=${reason.toString()}`
            )
          );
        }
      );
    }
  );

  console.table([
    {
      topic: result.topic,
      symbol: result.symbol,
      snapshotCount:
        result.snapshotCount,
      deltaCount:
        result.deltaCount,
      bidDeltaCount:
        result.bidDeltaCount,
      askDeltaCount:
        result.askDeltaCount,
      removedLevelCount:
        result.removedLevelCount,
      nonZeroNCount:
        result.nonZeroNCount,
      durationMs:
        result.durationMs,
      maxDeltaGapMs:
        result.maxDeltaGapMs,
      initialBestBid:
        result.initialBestBid,
      initialBestAsk:
        result.initialBestAsk,
    },
  ]);

  logger.info(
    result,
    "Read-only Bulk L2 delta smoke test completed successfully. No wallet loaded and no order submitted."
  );
}

void main().catch((error: unknown) => {
  const message =
    error instanceof Error
      ? error.message
      : "Unknown L2 delta startup error.";

  console.error(
    `[L2 DELTA ERROR] ${message}`
  );

  process.exitCode = 1;
});
