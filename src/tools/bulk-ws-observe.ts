import WebSocket, {
  type RawData,
} from "ws";

import { z } from "zod";

import {
  bulkL2SnapshotMessageSchema,
  bulkSubscriptionResponseSchema,
} from "../adapters/bulk/bulk-ws-schema.js";

import { loadEnvironment } from "../config/env.js";

import {
  summarizeOrderBook,
} from "../market-data/order-book-summary.js";

import { createLogger } from "../telemetry/logger.js";

const observerSettingsSchema = z.object({
  BULK_WS_OBSERVE_SECONDS: z.coerce
    .number()
    .int()
    .min(5)
    .max(300)
    .default(15),

  BULK_WS_MIN_MESSAGES: z.coerce
    .number()
    .int()
    .min(1)
    .max(5000)
    .default(20),

  BULK_WS_MAX_GAP_MS: z.coerce
    .number()
    .int()
    .min(250)
    .max(10000)
    .default(2000),
});

interface ObservationResult {
  topic: string;
  symbol: string;
  messageCount: number;
  durationMs: number;
  averageIntervalMs: number;
  maxGapMs: number;
  minSpreadBps: number;
  maxSpreadBps: number;
  maxSnapshotAgeMs: number;
}

async function main(): Promise<void> {
  const environment = loadEnvironment();

  const observerSettings =
    observerSettingsSchema.parse(process.env);

  const logger = createLogger(environment);

  if (environment.EXCHANGE !== "bulk") {
    throw new Error(
      "Bulk WebSocket observer requires EXCHANGE=bulk."
    );
  }

  if (
    environment.BOT_MODE === "execute" ||
    environment.ENABLE_TRADING
  ) {
    throw new Error(
      "WebSocket observer refuses to run while trading is enabled."
    );
  }

  const expectedTopic =
    `l2snapshot.${environment.BULK_MARKET}.${environment.BULK_L2_LEVELS}`;

  logger.info(
    {
      endpoint: environment.BULK_WS_URL,
      symbol: environment.BULK_MARKET,
      expectedTopic,
      observeSeconds:
        observerSettings.BULK_WS_OBSERVE_SECONDS,
      minimumMessages:
        observerSettings.BULK_WS_MIN_MESSAGES,
      maximumGapMs:
        observerSettings.BULK_WS_MAX_GAP_MS,
    },
    "Starting continuous read-only Bulk WebSocket observation."
  );

  const result =
    await new Promise<ObservationResult>(
      (resolve, reject) => {
        const socket = new WebSocket(
          environment.BULK_WS_URL,
          {
            perMessageDeflate: true,
          }
        );

        let settled = false;
        let subscriptionConfirmed = false;

        let messageCount = 0;
        let startedAt: number | undefined;
        let lastReceivedAt: number | undefined;

        let maxGapMs = 0;
        let minSpreadBps =
          Number.POSITIVE_INFINITY;
        let maxSpreadBps =
          Number.NEGATIVE_INFINITY;
        let maxSnapshotAgeMs = 0;

        let observationTimer:
          | NodeJS.Timeout
          | undefined;

        const overallTimeout =
          setTimeout(() => {
            fail(
              new Error(
                "Bulk WebSocket observation exceeded its overall timeout."
              )
            );
          },
          environment.BULK_WS_TIMEOUT_MS +
            observerSettings
              .BULK_WS_OBSERVE_SECONDS *
              1000);

        function clearTimers(): void {
          clearTimeout(overallTimeout);

          if (observationTimer !== undefined) {
            clearTimeout(observationTimer);
          }
        }

        function closeSocket(): void {
          if (
            socket.readyState === WebSocket.OPEN
          ) {
            socket.close(
              1000,
              "observation-complete"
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

        function finishObservation(): void {
          if (settled) {
            return;
          }

          if (!subscriptionConfirmed) {
            fail(
              new Error(
                "Bulk WebSocket subscription was not confirmed."
              )
            );

            return;
          }

          if (
            startedAt === undefined ||
            lastReceivedAt === undefined
          ) {
            fail(
              new Error(
                "Bulk WebSocket did not deliver an L2 snapshot."
              )
            );

            return;
          }

          if (
            messageCount <
            observerSettings.BULK_WS_MIN_MESSAGES
          ) {
            fail(
              new Error(
                `Only ${messageCount} snapshots were received; minimum required is ${observerSettings.BULK_WS_MIN_MESSAGES}.`
              )
            );

            return;
          }

          if (
            maxGapMs >
            observerSettings.BULK_WS_MAX_GAP_MS
          ) {
            fail(
              new Error(
                `Maximum message gap ${maxGapMs} ms exceeded the ${observerSettings.BULK_WS_MAX_GAP_MS} ms limit.`
              )
            );

            return;
          }

          const durationMs =
            lastReceivedAt - startedAt;

          const averageIntervalMs =
            messageCount > 1
              ? durationMs / (messageCount - 1)
              : 0;

          settled = true;
          clearTimers();

          resolve({
            topic: expectedTopic,
            symbol: environment.BULK_MARKET,
            messageCount,
            durationMs,
            averageIntervalMs,
            maxGapMs,
            minSpreadBps,
            maxSpreadBps,
            maxSnapshotAgeMs,
          });

          closeSocket();
        }

        socket.once("open", () => {
          logger.info(
            "Bulk WebSocket observation connection opened."
          );

          socket.send(
            JSON.stringify({
              method: "subscribe",

              subscription: [
                {
                  type: "l2Snapshot",
                  symbol:
                    environment.BULK_MARKET,
                  nlevels:
                    environment.BULK_L2_LEVELS,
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
                  "Bulk WebSocket observation subscription confirmed."
                );

                return;
              }

              if (
                messageType !== "l2Snapshot"
              ) {
                return;
              }

              const message =
                bulkL2SnapshotMessageSchema
                  .parse(payload);

              if (
                message.topic !== expectedTopic
              ) {
                return;
              }

              const summary =
                summarizeOrderBook(
                  message.data.book
                );

              if (
                summary.symbol !==
                environment.BULK_MARKET
              ) {
                throw new Error(
                  `Unexpected market in snapshot: ${summary.symbol}`
                );
              }

              const receivedAt = Date.now();

              if (
                lastReceivedAt !== undefined
              ) {
                const gap =
                  receivedAt -
                  lastReceivedAt;

                maxGapMs =
                  Math.max(maxGapMs, gap);
              }

              lastReceivedAt = receivedAt;
              messageCount += 1;

              const spreadBps =
                Number(summary.spreadBps);

              if (!Number.isFinite(spreadBps)) {
                throw new Error(
                  "Snapshot spreadBps is not finite."
                );
              }

              minSpreadBps =
                Math.min(
                  minSpreadBps,
                  spreadBps
                );

              maxSpreadBps =
                Math.max(
                  maxSpreadBps,
                  spreadBps
                );

              maxSnapshotAgeMs =
                Math.max(
                  maxSnapshotAgeMs,
                  summary.snapshotAgeMs
                );

              if (startedAt === undefined) {
                startedAt = receivedAt;

                observationTimer =
                  setTimeout(
                    finishObservation,
                    observerSettings
                      .BULK_WS_OBSERVE_SECONDS *
                      1000
                  );
              }
            } catch (error: unknown) {
              const normalizedError =
                error instanceof Error
                  ? error
                  : new Error(
                      "Unknown Bulk WebSocket observation error."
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
                `Bulk WebSocket closed before observation completed. code=${code}, reason=${reason.toString()}`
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
      messageCount: result.messageCount,
      durationMs: result.durationMs,
      averageIntervalMs:
        result.averageIntervalMs.toFixed(2),
      maxGapMs: result.maxGapMs,
      minSpreadBps:
        result.minSpreadBps.toFixed(8),
      maxSpreadBps:
        result.maxSpreadBps.toFixed(8),
      maxSnapshotAgeMs:
        result.maxSnapshotAgeMs,
    },
  ]);

  logger.info(
    result,
    "Continuous read-only Bulk WebSocket observation completed successfully. No wallet loaded and no order submitted."
  );
}

void main().catch((error: unknown) => {
  const message =
    error instanceof Error
      ? error.message
      : "Unknown observation startup error.";

  console.error(
    `[WEBSOCKET OBSERVATION ERROR] ${message}`
  );

  process.exitCode = 1;
});
