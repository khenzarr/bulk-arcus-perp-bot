import "dotenv/config";

import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";

import {
  resolve,
} from "node:path";

import {
  z,
} from "zod";

import {
  buildStopLossPlanV1,
} from "../risk/stop-loss-plan.js";

const previewSchema =
  z.object({
    version:
      z.literal(1),

    environment:
      z.literal(
        "bulk-testnet"
      ),

    createdAt:
      z.string().min(1),

    symbol:
      z.literal(
        "BTC-USD"
      ),

    side:
      z.enum([
        "BUY",
        "SELL",
      ]),

    orderType:
      z.literal(
        "LIMIT"
      ),

    timeInForce:
      z.literal(
        "ALO"
      ),

    reduceOnly:
      z.literal(false),

    orderId:
      z.string().min(1),

    price:
      z.string().min(1),

    size:
      z.string().min(1),

    notional:
      z.string().min(1),

    networkSubmission:
      z.literal(false),
  }).passthrough();

function readJson(
  path: string
): unknown {
  return JSON.parse(
    readFileSync(
      path,
      "utf8"
    )
  ) as unknown;
}

async function main():
  Promise<void> {
  const stateDirectory =
    resolve(
      ".state"
    );

  if (
    !existsSync(
      resolve(
        stateDirectory,
        "BULK_KILL_SWITCH"
      )
    )
  ) {
    throw new Error(
      "Stop-loss plan generation requires BULK_KILL_SWITCH to remain active."
    );
  }

  const preview =
    previewSchema.parse(
      readJson(
        resolve(
          stateDirectory,
          "bulk-testnet-alo-order-preview.json"
        )
      )
    );

  const plan =
    buildStopLossPlanV1({
      createdAt:
        new Date()
          .toISOString(),

      candidate: {
        orderId:
          preview.orderId,

        symbol:
          preview.symbol,

        side:
          preview.side,

        entryPrice:
          preview.price,

        size:
          preview.size,

        notional:
          preview.notional,
      },
    });

  mkdirSync(
    stateDirectory,
    {
      recursive:
        true,
    }
  );

  const planPath =
    resolve(
      stateDirectory,
      "bulk-testnet-stop-loss-plan-v1.json"
    );

  writeFileSync(
    planPath,
    `${JSON.stringify(
      plan,
      null,
      2
    )}\n`,
    "utf8"
  );

  console.table([
    {
      orderId:
        plan
          .candidate
          .orderId,

      symbol:
        plan
          .candidate
          .symbol,

      side:
        plan
          .candidate
          .side,

      entryPrice:
        plan
          .candidate
          .entryPrice,

      stopPrice:
        plan
          .stopLoss
          .price,

      policy:
        plan
          .policy
          .id,

      distanceBps:
        plan
          .stopLoss
          .actualDistanceBps,

      networkRequests:
        plan
          .safety
          .networkRequests,

      networkSubmission:
        plan
          .safety
          .networkSubmission,
    },
  ]);

  console.log(
    [
      `Stop-Loss Plan V1 written: ${planPath}`,
      "No network request, signature or trading action was performed.",
    ].join(
      "\n"
    )
  );
}

void main().catch(
  (
    error: unknown
  ) => {
    const message =
      error instanceof Error
        ? error.message
        : "Unknown stop-loss plan error.";

    console.error(
      `[STOP-LOSS PLAN ERROR] ${message}`
    );

    process.exitCode =
      1;
  }
);