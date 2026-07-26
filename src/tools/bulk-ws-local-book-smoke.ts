import WebSocket, {
  type RawData,
} from "ws";

import { z } from "zod";

import {
  bulkL2DeltaMessageSchema,
  bulkSubscriptionResponseSchema,
} from "../adapters/bulk/bulk-ws-schema.js";

import { loadEnvironment } from "../config/env.js";

import {
  LocalOrderBook,
  type LocalOrderBookSummary,
} from "../market-data/local-order-book.js";

import { createLogger } from "../telemetry/logger.js";

const settingsSchema = z.object({
  BULK_LOCAL_BOOK_OBSERVE_SECONDS: z.coerce
    .number()
    .int()
    .min(5)
    .max(300)
    .default(10),

  BULK_LOCAL_BOOK_MIN_DELTAS: z.coerce
    .number()
    .int()
    .min(1)
    .max(100_000)
    .default(20),
});

interface LiveBookResult {
  topic: string;
  summary: LocalOrderBookSummary;
  durationMs: number;
  maxDeltaGapMs: number;
  bestBidChangeCount: number;
  bestAskChangeCount: number;
}

async function main(): Promise<void> {
  const environment = loadEnvironment();
  const settings = settingsSchema.parse(process.env);
  const logger = createLogger(environment);

  if (environment.EXCHANGE !== "bulk") {
    throw new Error(
      "Live local order book test requires EXCHANGE=bulk."
    );
  }

  if (
    environment.BOT_MODE === "execute" ||
    environment.ENABLE_TRADING
  ) {
    throw new Error(
      "Live local order book test refuses to run while trading is enabled."
    );
  }

  const expectedTopic =
    `l2delta.${environment.BULK_MARKET}`;

  const localBook =
    new LocalOrderBook(
      environment.BULK_MARKET
    );

  logger.info(
    {
      endpoint: environment.BULK_WS_URL,
      symbol: environment.BULK_MARKET,
      expectedTopic,
      observeSeconds:
        settings.BULK_LOCAL_BOOK_OBSERVE_SECONDS,
      minimumDeltas:
        settings.BULK_LOCAL_BOOK_MIN_DELTAS,
    },
    "Starting live Bulk local order book validation."
  );

  const result =
    await new Promise<LiveBookResult>(
      (resolve, reject) => {
        const socket = new WebSocket(
          environment.BULK_WS_URL,
          {
            perMessageDeflate: true,
          }
        );

        let settled = false;
        let subscriptionConfirmed = false;

        let startedAt: number | undefined;
        let lastDeltaReceivedAt:
          | number
          | undefined;

        let maxDeltaGapMs = 0;
        let bestBidChangeCount = 0;
        let bestAskChangeCount = 0;

        let previousBestBid:
          | string
          | undefined;

        let previousBestAsk:
          | string
          | undefined;

        let observationTimer:
          | NodeJS.Timeout
          | undefined;

        const overallTimeout = setTimeout(() => {
          fail(
            new Error(
              "Live local order book test exceeded its overall timeout."
            )
          );
        },
        environment.BULK_WS_TIMEOUT_MS +
          settings
            .BULK_LOCAL_BOOK_OBSERVE_SECONDS *
            1000);

        function clearTimers(): void {
          clearTimeout(overallTimeout);

          if (observationTimer !== undefined) {
            clearTimeout(observationTimer);
          }
        }

        function closeSocket(): void {
          if (
            socket.readyState ===
            WebSocket.OPEN
          ) {
            socket.close(
              1000,
              "local-book-test-complete"
            );
          }

          const forceCloseTimer =
            setTimeout(() => {
              if (
                socket.readyState !==
                WebSocket.CLOSED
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

        function finish(): void {
          if (settled) {
            return;
          }

          if (!subscriptionConfirmed) {
            fail(
              new Error(
                "Bulk local order book subscription was not confirmed."
              )
            );

            return;
          }

          if (
            !localBook.initialized ||
            startedAt === undefined
          ) {
            fail(
              new Error(
                "Local order book did not receive its initial snapshot."
              )
            );

            return;
          }

          const summary =
            localBook.summarize();

          if (
            summary.deltaCount <
            settings.BULK_LOCAL_BOOK_MIN_DELTAS
          ) {
            fail(
              new Error(
                `Only ${summary.deltaCount} deltas were applied; minimum required is ${settings.BULK_LOCAL_BOOK_MIN_DELTAS}.`
              )
            );

            return;
          }

          settled = true;
          clearTimers();

          resolve({
            topic: expectedTopic,
            summary,
            durationMs:
              Date.now() - startedAt,
            maxDeltaGapMs,
            bestBidChangeCount,
            bestAskChangeCount,
          });

          closeSocket();
        }

        socket.once("open", () => {
          logger.info(
            "Bulk local order book WebSocket connection opened."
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
                  "Bulk local order book subscription confirmed."
                );

                return;
              }

              if (
                messageType !== "l2Delta"
              ) {
                return;
              }

              const message =
                bulkL2DeltaMessageSchema
                  .parse(payload);

              if (
                message.topic !==
                expectedTopic
              ) {
                return;
              }

              localBook.apply(
                message.data.book
              );

              const summary =
                localBook.summarize();

              if (
                previousBestBid !== undefined &&
                summary.bestBid !==
                previousBestBid
              ) {
                bestBidChangeCount += 1;
              }

              if (
                previousBestAsk !== undefined &&
                summary.bestAsk !==
                previousBestAsk
              ) {
                bestAskChangeCount += 1;
              }

              previousBestBid =
                summary.bestBid;

              previousBestAsk =
                summary.bestAsk;

              if (
                message.data.book.updateType ===
                "snapshot"
              ) {
                if (startedAt === undefined) {
                  startedAt = Date.now();

                  console.table([
                    {
                      symbol:
                        summary.symbol,
                      bestBid:
                        summary.bestBid,
                      bestAsk:
                        summary.bestAsk,
                      bidLevels:
                        summary.bidLevelCount,
                      askLevels:
                        summary.askLevelCount,
                    },
                  ]);

                  logger.info(
                    {
                      symbol:
                        summary.symbol,
                      bestBid:
                        summary.bestBid,
                      bestAsk:
                        summary.bestAsk,
                      bidLevelCount:
                        summary.bidLevelCount,
                      askLevelCount:
                        summary.askLevelCount,
                    },
                    "Initial snapshot applied to the local order book."
                  );

                  observationTimer =
                    setTimeout(
                      finish,
                      settings
                        .BULK_LOCAL_BOOK_OBSERVE_SECONDS *
                        1000
                    );
                }

                return;
              }

              const receivedAt = Date.now();

              if (
                lastDeltaReceivedAt !==
                undefined
              ) {
                maxDeltaGapMs =
                  Math.max(
                    maxDeltaGapMs,
                    receivedAt -
                      lastDeltaReceivedAt
                  );
              }

              lastDeltaReceivedAt =
                receivedAt;
            } catch (error: unknown) {
              const normalizedError =
                error instanceof Error
                  ? error
                  : new Error(
                      "Unknown live local order book error."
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
                `Bulk local order book stream closed early. code=${code}, reason=${reason.toString()}`
              )
            );
          }
        );
      }
    );

  console.table([
    {
      topic:
        result.topic,
      symbol:
        result.summary.symbol,
      snapshotCount:
        result.summary.snapshotCount,
      deltaCount:
        result.summary.deltaCount,
      bidLevelCount:
        result.summary.bidLevelCount,
      askLevelCount:
        result.summary.askLevelCount,
      bestBid:
        result.summary.bestBid,
      bestAsk:
        result.summary.bestAsk,
      midPrice:
        result.summary.midPrice,
      spreadBps:
        result.summary.spreadBps,
      bestBidChanges:
        result.bestBidChangeCount,
      bestAskChanges:
        result.bestAskChangeCount,
      durationMs:
        result.durationMs,
      maxDeltaGapMs:
        result.maxDeltaGapMs,
    },
  ]);

  logger.info(
    {
      topic: result.topic,
      ...result.summary,
      durationMs:
        result.durationMs,
      maxDeltaGapMs:
        result.maxDeltaGapMs,
      bestBidChangeCount:
        result.bestBidChangeCount,
      bestAskChangeCount:
        result.bestAskChangeCount,
    },
    "Live Bulk local order book validation completed successfully. No wallet loaded and no order submitted."
  );
}

void main().catch((error: unknown) => {
  const message =
    error instanceof Error
      ? error.message
      : "Unknown local order book startup error.";

  console.error(
    `[LOCAL ORDER BOOK ERROR] ${message}`
  );

  process.exitCode = 1;
});
