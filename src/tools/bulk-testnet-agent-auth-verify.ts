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

const accountMessageSchema =
  z.object({
    type:
      z.literal("account"),

    topic:
      z.string().min(1),

    data:
      z.object({
        type:
          z.string().min(1),
      }).passthrough(),
  });

function findExactStringPaths(
  value: unknown,
  target: string,
  path = "$"
): string[] {
  if (value === target) {
    return [path];
  }

  if (Array.isArray(value)) {
    return value.flatMap(
      (entry, index) =>
        findExactStringPaths(
          entry,
          target,
          `${path}[${index}]`
        )
    );
  }

  if (
    typeof value !== "object" ||
    value === null
  ) {
    return [];
  }

  return Object
    .entries(
      value as Record<
        string,
        unknown
      >
    )
    .flatMap(
      ([key, entry]) =>
        findExactStringPaths(
          entry,
          target,
          `${path}.${key}`
        )
    );
}

async function main(): Promise<void> {
  const environment =
    loadEnvironment();

  if (
    environment.BOT_MODE === "execute" ||
    environment.ENABLE_TRADING
  ) {
    throw new Error(
      "Agent verification refuses to run while trading is enabled."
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

  const topic =
    `account.${identity.accountPubkey}`;

  const report =
    await new Promise<{
      endpoint: string;
      topicConfirmed: boolean;
      snapshotReceived: boolean;
      agentAuthorized: boolean;
      matchingPaths: string[];
      snapshotType: string;
      dataKeys: string[];
    }>(
      (
        resolvePromise,
        reject
      ) => {
        const socket =
          new WebSocket(
            environment.BULK_WS_URL
          );

        let settled = false;
        let topicConfirmed =
          false;

        const timer =
          setTimeout(() => {
            fail(
              new Error(
                "Timed out waiting for the Bulk account snapshot."
              )
            );
          }, 15_000);

        function cleanup(): void {
          clearTimeout(timer);

          if (
            socket.readyState ===
            WebSocket.OPEN
          ) {
            socket.close(
              1000,
              "agent-verification-complete"
            );
          }
        }

        function fail(
          error: Error
        ): void {
          if (settled) {
            return;
          }

          settled = true;
          clearTimeout(timer);
          socket.terminate();
          reject(error);
        }

        socket.once(
          "open",
          () => {
            socket.send(
              JSON.stringify({
                method:
                  "subscribe",

                subscription: [
                  {
                    type:
                      "account",

                    user:
                      identity
                        .accountPubkey,
                  },
                ],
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

              const root =
                payload as {
                  type?: unknown;
                  error?: {
                    message?: unknown;
                  };
                };

              if (
                root.type ===
                "error"
              ) {
                fail(
                  new Error(
                    typeof root.error
                      ?.message ===
                    "string"
                      ? root.error
                          .message
                      : "Bulk account WebSocket returned an error."
                  )
                );

                return;
              }

              if (
                root.type ===
                "subscriptionResponse"
              ) {
                const response =
                  bulkSubscriptionResponseSchema
                    .parse(payload);

                topicConfirmed =
                  response.topics
                    .includes(topic);

                return;
              }

              if (
                root.type !==
                "account"
              ) {
                return;
              }

              const message =
                accountMessageSchema
                  .parse(payload);

              if (
                message.topic !==
                topic ||
                message.data.type !==
                "accountSnapshot"
              ) {
                return;
              }

              const matchingPaths =
                findExactStringPaths(
                  message.data,
                  identity.agentPubkey
                );

              settled = true;
              cleanup();

              resolvePromise({
                endpoint:
                  environment.BULK_WS_URL,

                topicConfirmed,

                snapshotReceived:
                  true,

                agentAuthorized:
                  matchingPaths.length >
                  0,

                matchingPaths,

                snapshotType:
                  message.data.type,

                dataKeys:
                  Object.keys(
                    message.data
                  ).sort(),
              });
            } catch (
              error: unknown
            ) {
              fail(
                error instanceof Error
                  ? error
                  : new Error(
                      "Unknown agent verification error."
                    )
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
      }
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
      "bulk-testnet-agent-auth-verify.json"
    );

  writeFileSync(
    reportPath,
    `${
      JSON.stringify(
        report,
        null,
        2
      )
    }\n`,
    "utf8"
  );

  console.table([
    {
      topicConfirmed:
        report.topicConfirmed,

      snapshotReceived:
        report.snapshotReceived,

      agentAuthorized:
        report.agentAuthorized,

      matchCount:
        report
          .matchingPaths.length,

      matchingPaths:
        report
          .matchingPaths.join(", "),
    },
  ]);

  if (!report.agentAuthorized) {
    throw new Error(
      [
        "The account snapshot did not contain the agent public key.",
        "Do not repeat the authorization submission.",
        "Rerun only the verification command after a short delay.",
      ].join("\n")
    );
  }

  console.log(
    "Bulk testnet agent authorization verified successfully."
  );
}

void main().catch(
  (error: unknown) => {
    const message =
      error instanceof Error
        ? error.message
        : "Unknown verification error.";

    console.error(
      `[AGENT AUTH VERIFY ERROR] ${message}`
    );

    process.exitCode = 1;
  }
);
