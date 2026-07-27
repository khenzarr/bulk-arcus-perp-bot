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
  buildRiskEvidenceV2,
} from "../risk/risk-evidence.js";

import {
  assertStopLossPlanMatchesCandidate,
  stopLossPlanV1Schema,
} from "../risk/stop-loss-plan.js";

const MAX_PREFLIGHT_AGE_MS =
  60_000;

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

const preflightSchema =
  z.object({
    version:
      z.literal(1),

    environment:
      z.literal(
        "bulk-testnet"
      ),

    createdAt:
      z.string().min(1),

    readyForTestnetSubmit:
      z.literal(true),

    orderId:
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

    timeInForce:
      z.literal(
        "ALO"
      ),

    availableBalance:
      z.union([
        z.string().min(1),
        z.number().finite(),
      ]),

    marginUsed:
      z.union([
        z.string().min(1),
        z.number().finite(),
      ]),

    existingNotional:
      z.union([
        z.string().min(1),
        z.number().finite(),
      ]),

    freshDistanceBps:
      z.union([
        z.string().min(1),
        z.number().finite(),
      ]),

    positionCount:
      z.number()
        .int()
        .nonnegative(),

    fullAccountOpenOrderCount:
      z.number()
        .int()
        .nonnegative(),

    openOrdersQueryCount:
      z.number()
        .int()
        .nonnegative(),

    agentAuthorized:
      z.boolean(),

    btcLeverage:
      z.union([
        z.string().min(1),
        z.number().finite(),
      ]).nullable().optional(),

    privateKeyLoaded:
      z.literal(false),

    signatureCreated:
      z.literal(false),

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

function assertSame(
  actual: unknown,
  expected: unknown,
  field: string
): void {
  if (
    String(actual) !==
    String(expected)
  ) {
    throw new Error(
      `Preview/preflight ${field} mismatch.`
    );
  }
}

async function main():
  Promise<void> {
  const stateDirectory =
    resolve(
      ".state"
    );

  const killSwitchPath =
    resolve(
      stateDirectory,
      "BULK_KILL_SWITCH"
    );

  if (
    !existsSync(
      killSwitchPath
    )
  ) {
    throw new Error(
      "Risk evidence generation requires BULK_KILL_SWITCH to remain active."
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

  const preflight =
    preflightSchema.parse(
      readJson(
        resolve(
          stateDirectory,
          "bulk-testnet-alo-preflight.json"
        )
      )
    );

  const stopLossPlan =
    stopLossPlanV1Schema.parse(
      readJson(
        resolve(
          stateDirectory,
          "bulk-testnet-stop-loss-plan-v1.json"
        )
      )
    );

  assertStopLossPlanMatchesCandidate(
    stopLossPlan,
    {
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

      maxAgeMs:
        MAX_PREFLIGHT_AGE_MS,
    }
  );

  assertSame(
    preflight.orderId,
    preview.orderId,
    "orderId"
  );

  assertSame(
    preflight.symbol,
    preview.symbol,
    "symbol"
  );

  assertSame(
    preflight.side,
    preview.side,
    "side"
  );

  assertSame(
    preflight.timeInForce,
    preview.timeInForce,
    "timeInForce"
  );

  const preflightCreatedAtMs =
    Date.parse(
      preflight.createdAt
    );

  const now =
    new Date();

  const preflightAgeMs =
    now.getTime() -
    preflightCreatedAtMs;

  if (
    !Number.isFinite(
      preflightCreatedAtMs
    ) ||
    preflightAgeMs <
      0 ||
    preflightAgeMs >
      MAX_PREFLIGHT_AGE_MS
  ) {
    throw new Error(
      "Preflight evidence is invalid or stale. Run the read-only shadow pipeline first."
    );
  }

  const report =
    buildRiskEvidenceV2({
      createdAt:
        now.toISOString(),

      candidate: {
        orderId:
          preview.orderId,

        symbol:
          preview.symbol,

        side:
          preview.side,

        orderType:
          preview.orderType,

        timeInForce:
          preview.timeInForce,

        reduceOnly:
          preview.reduceOnly,

        price:
          preview.price,

        size:
          preview.size,

        notional:
          preview.notional,

        distanceBps:
          String(
            preflight
              .freshDistanceBps
          ),

        marketDataAgeMs:
          preflightAgeMs,
      },

      accountSnapshot: {
        availableBalance:
          String(
            preflight
              .availableBalance
          ),

        grossNotional:
          String(
            preflight
              .existingNotional
          ),

        marginUsed:
          String(
            preflight
              .marginUsed
          ),

        positionCount:
          preflight
            .positionCount,

        openOrderCount:
          Math.max(
            preflight
              .fullAccountOpenOrderCount,
            preflight
              .openOrdersQueryCount
          ),

        agentAuthorized:
          preflight
            .agentAuthorized,
      },

      leverage:
        preflight
          .btcLeverage ??
        null,

      stopLossPlan: {
        present:
          stopLossPlan
            .stopLoss
            .present,

        price:
          stopLossPlan
            .stopLoss
            .price,
      },
    });

  mkdirSync(
    stateDirectory,
    {
      recursive:
        true,
    }
  );

  const reportPath =
    resolve(
      stateDirectory,
      "bulk-testnet-risk-evidence-v2.json"
    );

  writeFileSync(
    reportPath,
    `${JSON.stringify(
      report,
      null,
      2
    )}\n`,
    "utf8"
  );

  console.table([
    {
      riskAllowed:
        report
          .decision
          .allowed,

      leverageStatus:
        report
          .evidence
          .leverage
          .status,

      leverage:
        report
          .evidence
          .leverage
          .value,

      stopLossStatus:
        report
          .evidence
          .stopLoss
          .status,

      liquidationStatus:
        report
          .evidence
          .liquidation
          .status,

      selfTradePrevention:
        report
          .evidence
          .selfTradePrevention
          .status,

      performanceStatus:
        report
          .evidence
          .performance
          .status,

      networkRequests:
        report
          .safety
          .networkRequests,

      networkSubmission:
        report
          .safety
          .networkSubmission,
    },
  ]);

  console.log(
    [
      `Risk Evidence V2 written: ${reportPath}`,
      `Violations: ${report.decision.violations.join(", ")}`,
      "Execution remains fail-closed.",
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
        : "Unknown risk evidence error.";

    console.error(
      `[RISK EVIDENCE ERROR] ${message}`
    );

    process.exitCode =
      1;
  }
);