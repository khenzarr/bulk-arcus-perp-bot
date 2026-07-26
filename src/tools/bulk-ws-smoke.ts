import WebSocket, {
  type RawData,
} from "ws";

import {
  bulkL2SnapshotMessageSchema,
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

interface ProbeResult {
  topic: string;
  summary: OrderBookSummary;
}

async function main(): Promise<void> {
  const environment = loadEnvironment();
  const logger = createLogger(environment);

  if (
    environment.EXCHANGE !== "bulk"
  ) {
    throw new Error(
      "Bulk WebSocket smoke test requires EXCHANGE=bulk."
    );
  }

  if (
    environment.BOT_MODE === "execute" ||
    environment.ENABLE_TRADING
  ) {
    throw new Error(
      "WebSocket smoke test refuses to run while trading mode is enabled."
    );
  }

  const expectedTopic =
    `l2snapshot.${environment.BULK_MARKET}.${environment.BULK_L2_LEVELS}`;

  logger.info(
    {
      endpoint: environment.BULK_WS_URL,
      symbol: environment.BULK_MARKET,
      expectedTopic,
      timeoutMs: environment.BULK_WS_TIMEOUT_MS,
    },
    "Starting read-only Bulk WebSocket smoke test."
  );

  const result = await new Promise<ProbeResult>(
    (resolve, reject) => {
      const socket = new WebSocket(
        environment.BULK_WS_URL,
        {
          perMessageDeflate: true,
        }
      );

      let subscriptionConfirmed = false;
      let snapshotSummary:
        | OrderBookSummary
        | undefined;

      let closeRequested = false;
      let settled = false;

      const timeout = setTimeout(() => {
        fail(
          new Error(
            `Bulk WebSocket smoke test timed out after ${environment.BULK_WS_TIMEOUT_MS} ms.`
          )
        );
      }, environment.BULK_WS_TIMEOUT_MS);

      function fail(error: Error): void {
        if (settled) {
          return;
        }

        settled = true;
        clearTimeout(timeout);

        socket.terminate();
        reject(error);
      }

      function closeWhenReady(): void {
        if (
          !subscriptionConfirmed ||
          snapshotSummary === undefined ||
          closeRequested ||
          settled
        ) {
          return;
        }

        closeRequested = true;
        settled = true;
        clearTimeout(timeout);

        const completedSummary =
          snapshotSummary;

        /*
         * Subscription and snapshot validation are the
         * actual success conditions. Resolve before the
         * transport shutdown handshake because the server
         * may close without returning a normal close frame.
         */
        resolve({
          topic: expectedTopic,
          summary: completedSummary,
        });

        socket.close(
          1000,
          "smoke-test-complete"
        );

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

      socket.once("open", () => {
        logger.info(
          "Bulk WebSocket connection opened."
        );

        socket.send(
          JSON.stringify({
            method: "subscribe",

            subscription: [
              {
                type: "l2Snapshot",
                symbol: environment.BULK_MARKET,
                nlevels:
                  environment.BULK_L2_LEVELS,
              },
            ],
          })
        );
      });

      /*
       * The ws library automatically replies to
       * server WebSocket ping frames with pong.
       * We only record receipt for diagnostics.
       */
      socket.on("ping", () => {
        logger.debug(
          "Bulk WebSocket ping frame received."
        );
      });

      socket.on(
        "message",
        (rawData: RawData) => {
          if (settled) {
            return;
          }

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
                  `Bulk confirmed unexpected topics: ${response.topics.join(", ")}`
                );
              }

              subscriptionConfirmed = true;

              logger.info(
                {
                  topics: response.topics,
                },
                "Bulk WebSocket subscription confirmed."
              );

              closeWhenReady();
              return;
            }

            if (
              messageType === "l2Snapshot"
            ) {
              const message =
                bulkL2SnapshotMessageSchema
                  .parse(payload);

              if (
                message.topic !==
                expectedTopic
              ) {
                return;
              }

              if (
                message.data.book.updateType !==
                "snapshot"
              ) {
                throw new Error(
                  `Expected snapshot update but received ${message.data.book.updateType}.`
                );
              }

              snapshotSummary =
                summarizeOrderBook(
                  message.data.book
                );

              console.table([
                snapshotSummary,
              ]);

              logger.info(
                {
                  topic: message.topic,
                  symbol:
                    snapshotSummary.symbol,
                  bestBid:
                    snapshotSummary.bestBid,
                  bestAsk:
                    snapshotSummary.bestAsk,
                  midPrice:
                    snapshotSummary.midPrice,
                  spreadBps:
                    snapshotSummary.spreadBps,
                  snapshotAgeMs:
                    snapshotSummary.snapshotAgeMs,
                },
                "Bulk WebSocket L2 snapshot validated."
              );

              closeWhenReady();
            }
          } catch (error: unknown) {
            const normalizedError =
              error instanceof Error
                ? error
                : new Error(
                    "Unknown WebSocket message error."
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

          clearTimeout(timeout);
          settled = true;

          reject(
            new Error(
              `Bulk WebSocket closed before validation completed. code=${code}, reason=${reason.toString()}`
            )
          );
        }
      );
    }
  );

  logger.info(
    {
      topic: result.topic,
      symbol: result.summary.symbol,
    },
    "Read-only Bulk WebSocket smoke test completed successfully. No wallet loaded and no order submitted."
  );
}

void main().catch((error: unknown) => {
  const message =
    error instanceof Error
      ? error.message
      : "Unknown WebSocket startup error.";

  console.error(
    `[WEBSOCKET ERROR] ${message}`
  );

  process.exitCode = 1;
});



