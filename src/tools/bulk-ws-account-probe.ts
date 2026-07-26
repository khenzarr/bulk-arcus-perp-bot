import "dotenv/config";

import {
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";

import {
  resolve,
} from "node:path";

import WebSocket, {
  type RawData,
} from "ws";

import {
  z,
} from "zod";

import {
  bulkSubscriptionResponseSchema,
} from "../adapters/bulk/bulk-ws-schema.js";

import {
  loadEnvironment,
} from "../config/env.js";

import {
  createLogger,
} from "../telemetry/logger.js";

const identitySchema = z.object({
  version: z.literal(1),
  environment:
    z.literal("bulk-testnet"),
  createdAt:
    z.string().min(1),
  accountPubkey:
    z.string().min(1),
  agentPubkey:
    z.string().min(1),
});

const settingsSchema = z.object({
  BULK_ACCOUNT_WS_PROBE_SECONDS:
    z.coerce
      .number()
      .int()
      .min(5)
      .max(60)
      .default(10),
});

const accountMessageSchema = z.object({
  type: z.literal("account"),

  data: z
    .object({
      type: z.string().min(1),
    })
    .passthrough(),

  topic: z.string().min(1),
});

interface AccountProbeTarget {
  label: string;
  pubkey: string;
  topic: string;
  topicConfirmed: boolean;
  snapshotReceived: boolean;
  messageCount: number;
  kind: string | null;
  totalBalance: string | null;
  positionCount: number | null;
  openOrderCount: number | null;
  authorizedAgentCount: number | null;
  subAccountCount: number | null;
  lastEventType: string | null;
}

interface AccountProbeReport {
  endpoint: string;
  subscriptionConfirmed: boolean;
  returnedTopics: string[];
  durationMs: number;
  unknownMessageTypes: string[];
  errorMessages: string[];
  targets: AccountProbeTarget[];
}

function asRecord(
  value: unknown
): Record<string, unknown> | null {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    return null;
  }

  return value as Record<
    string,
    unknown
  >;
}

function arrayLength(
  value: unknown
): number | null {
  return Array.isArray(value)
    ? value.length
    : null;
}

function scalarToString(
  value: unknown
): string | null {
  if (
    typeof value === "number" ||
    typeof value === "string"
  ) {
    return String(value);
  }

  return null;
}

async function main(): Promise<void> {
  const environment =
    loadEnvironment();

  const settings =
    settingsSchema.parse(
      process.env
    );

  const logger =
    createLogger(environment);

  if (
    environment.BOT_MODE === "execute" ||
    environment.ENABLE_TRADING
  ) {
    throw new Error(
      "Account WebSocket probe refuses to run while trading is enabled."
    );
  }

  const identity =
    identitySchema.parse(
      JSON.parse(
        readFileSync(
          resolve(
            ".state",
            "bulk-testnet-identity.json"
          ),
          "utf8"
        )
      )
    );

  const docsExamplePubkey =
    "FuueqefENiGEW6uMqZQgmwjzgpnb85EgUcZa5Em4PQh7";

  const targets: AccountProbeTarget[] = [
    {
      label: "our-new-account",
      pubkey:
        identity.accountPubkey,
      topic:
        `account.${identity.accountPubkey}`,
      topicConfirmed: false,
      snapshotReceived: false,
      messageCount: 0,
      kind: null,
      totalBalance: null,
      positionCount: null,
      openOrderCount: null,
      authorizedAgentCount: null,
      subAccountCount: null,
      lastEventType: null,
    },

    {
      label: "docs-example-account",
      pubkey:
        docsExamplePubkey,
      topic:
        `account.${docsExamplePubkey}`,
      topicConfirmed: false,
      snapshotReceived: false,
      messageCount: 0,
      kind: null,
      totalBalance: null,
      positionCount: null,
      openOrderCount: null,
      authorizedAgentCount: null,
      subAccountCount: null,
      lastEventType: null,
    },
  ];

  const targetByTopic =
    new Map(
      targets.map(
        (target) => [
          target.topic,
          target,
        ]
      )
    );

  logger.info(
    {
      endpoint:
        environment.BULK_WS_URL,

      observeSeconds:
        settings
          .BULK_ACCOUNT_WS_PROBE_SECONDS,

      accounts:
        targets.map(
          (target) => target.label
        ),
    },
    "Starting unsigned Bulk account WebSocket probe."
  );

  const report =
    await new Promise<AccountProbeReport>(
      (resolvePromise, reject) => {
        const socket =
          new WebSocket(
            environment.BULK_WS_URL,
            {
              perMessageDeflate:
                true,
            }
          );

        let settled = false;
        let subscriptionConfirmed =
          false;

        let returnedTopics:
          string[] = [];

        const unknownMessageTypes =
          new Set<string>();

        const errorMessages:
          string[] = [];

        const startedAt =
          Date.now();

        let observationTimer:
          | NodeJS.Timeout
          | undefined;

        const overallTimer =
          setTimeout(() => {
            finish();
          },
          environment
            .BULK_WS_TIMEOUT_MS +
            settings
              .BULK_ACCOUNT_WS_PROBE_SECONDS *
              1000);

        function clearTimers(): void {
          clearTimeout(
            overallTimer
          );

          if (
            observationTimer !==
            undefined
          ) {
            clearTimeout(
              observationTimer
            );
          }
        }

        function closeSocket(): void {
          if (
            socket.readyState ===
            WebSocket.OPEN
          ) {
            socket.close(
              1000,
              "account-probe-complete"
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

        function fail(
          error: Error
        ): void {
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

          if (
            !subscriptionConfirmed
          ) {
            fail(
              new Error(
                "Bulk account WebSocket subscription was not confirmed."
              )
            );

            return;
          }

          settled = true;
          clearTimers();

          resolvePromise({
            endpoint:
              environment.BULK_WS_URL,

            subscriptionConfirmed,

            returnedTopics,

            durationMs:
              Date.now() -
              startedAt,

            unknownMessageTypes:
              [
                ...unknownMessageTypes,
              ],

            errorMessages,

            targets,
          });

          closeSocket();
        }

        socket.once(
          "open",
          () => {
            logger.info(
              "Bulk account WebSocket connection opened."
            );

            socket.send(
              JSON.stringify({
                method:
                  "subscribe",

                subscription:
                  targets.map(
                    (target) => ({
                      type:
                        "account",

                      user:
                        target.pubkey,
                    })
                  ),
              })
            );
          }
        );

        socket.on(
          "message",
          (
            rawData: RawData
          ) => {
            if (settled) {
              return;
            }

            try {
              const payload =
                JSON.parse(
                  rawData.toString()
                ) as unknown;

              const payloadRecord =
                asRecord(payload);

              if (
                payloadRecord ===
                null
              ) {
                unknownMessageTypes
                  .add(
                    "non-object"
                  );

                return;
              }

              const messageType =
                typeof payloadRecord.type ===
                "string"
                  ? payloadRecord.type
                  : "missing-type";

              if (
                messageType ===
                "subscriptionResponse"
              ) {
                const response =
                  bulkSubscriptionResponseSchema
                    .parse(payload);

                returnedTopics =
                  response.topics;

                for (
                  const target
                  of targets
                ) {
                  target.topicConfirmed =
                    response.topics
                      .includes(
                        target.topic
                      );
                }

                subscriptionConfirmed =
                  true;

                logger.info(
                  {
                    topics:
                      response.topics,
                  },
                  "Bulk account WebSocket subscription confirmed."
                );

                observationTimer =
                  setTimeout(
                    finish,
                    settings
                      .BULK_ACCOUNT_WS_PROBE_SECONDS *
                      1000
                  );

                return;
              }

              if (
                messageType ===
                "error"
              ) {
                const serializedError =
                  JSON.stringify(
                    payload
                  );

                errorMessages.push(
                  serializedError
                );

                logger.warn(
                  {
                    payload,
                  },
                  "Bulk account WebSocket error received."
                );

                return;
              }

              if (
                messageType !==
                "account"
              ) {
                unknownMessageTypes
                  .add(
                    messageType
                  );

                return;
              }

              const message =
                accountMessageSchema
                  .parse(payload);

              const target =
                targetByTopic.get(
                  message.topic
                );

              if (
                target === undefined
              ) {
                unknownMessageTypes
                  .add(
                    `unknown-topic:${message.topic}`
                  );

                return;
              }

              target.messageCount += 1;
              target.lastEventType =
                message.data.type;

              if (
                message.data.type !==
                "accountSnapshot"
              ) {
                return;
              }

              target.snapshotReceived =
                true;

              const data =
                message.data as Record<
                  string,
                  unknown
                >;

              target.kind =
                typeof data.kind ===
                "string"
                  ? data.kind
                  : null;

              target.positionCount =
                arrayLength(
                  data.positions
                );

              target.openOrderCount =
                arrayLength(
                  data.openOrders
                );

              target
                .authorizedAgentCount =
                arrayLength(
                  data
                    .authorizedAgentWallets
                );

              target.subAccountCount =
                arrayLength(
                  data.subAccounts
                );

              const margin =
                asRecord(
                  data.margin
                );

              target.totalBalance =
                margin === null
                  ? null
                  : scalarToString(
                      margin
                        .totalBalance
                    );
            } catch (
              error: unknown
            ) {
              const normalizedError =
                error instanceof Error
                  ? error
                  : new Error(
                      "Unknown account WebSocket parsing error."
                    );

              fail(
                normalizedError
              );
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
                `Bulk account WebSocket closed early. code=${code}, reason=${reason.toString()}`
              )
            );
          }
        );
      }
    );

  console.table(
    report.targets.map(
      (target) => ({
        account:
          target.label,

        topicConfirmed:
          target.topicConfirmed,

        snapshotReceived:
          target.snapshotReceived,

        kind:
          target.kind,

        totalBalance:
          target.totalBalance,

        positions:
          target.positionCount,

        openOrders:
          target.openOrderCount,

        authorizedAgents:
          target
            .authorizedAgentCount,

        subAccounts:
          target.subAccountCount,

        messageCount:
          target.messageCount,

        lastEventType:
          target.lastEventType,
      })
    )
  );

  const stateDirectory =
    resolve(".state");

  mkdirSync(
    stateDirectory,
    {
      recursive: true,
    }
  );

  const reportPath =
    resolve(
      stateDirectory,
      "bulk-account-ws-probe.json"
    );

  writeFileSync(
    reportPath,
    `${JSON.stringify(report, null, 2)}\n`,
    "utf8"
  );

  const snapshotCount =
    report.targets.filter(
      (target) =>
        target.snapshotReceived
    ).length;

  logger.info(
    {
      endpoint:
        report.endpoint,

      durationMs:
        report.durationMs,

      subscriptionConfirmed:
        report
          .subscriptionConfirmed,

      returnedTopics:
        report.returnedTopics,

      snapshotCount,

      unknownMessageTypes:
        report
          .unknownMessageTypes,

      errorMessages:
        report.errorMessages,

      reportPath,
    },
    "Unsigned Bulk account WebSocket probe completed. No secret loaded, no signature created, and no transaction submitted."
  );
}

void main().catch(
  (error: unknown) => {
    const message =
      error instanceof Error
        ? error.message
        : "Unknown Bulk account WebSocket probe error.";

    console.error(
      `[ACCOUNT WS PROBE ERROR] ${message}`
    );

    process.exitCode = 1;
  }
);

