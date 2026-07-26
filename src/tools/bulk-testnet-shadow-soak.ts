import "dotenv/config";

import assert from "node:assert/strict";

import {
  spawnSync,
} from "node:child_process";

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";

import {
  resolve,
} from "node:path";

import {
  z,
} from "zod";

import {
  loadEnvironment,
} from "../config/env.js";

const settingsSchema =
  z.object({
    BULK_SHADOW_SOAK_CYCLES:
      z.coerce
        .number()
        .int()
        .min(1)
        .max(50)
        .default(5),

    BULK_SHADOW_SOAK_INTERVAL_MS:
      z.coerce
        .number()
        .int()
        .min(250)
        .max(60_000)
        .default(2_000),
  });

const previewSchema =
  z.object({
    createdAt:
      z.string().min(1),

    orderId:
      z.string().min(1),

    symbol:
      z.literal("BTC-USD"),

    side:
      z.literal("BUY"),

    timeInForce:
      z.literal("ALO"),

    price:
      z.string().min(1),

    size:
      z.string().min(1),

    notional:
      z.string().min(1),

    orderIdValid:
      z.literal(true),

    networkSubmission:
      z.literal(false),

    signaturePersisted:
      z.literal(false),

    privateKeyPrinted:
      z.literal(false),
  }).passthrough();

const preflightSchema =
  z.object({
    createdAt:
      z.string().min(1),

    readyForTestnetSubmit:
      z.literal(true),

    orderId:
      z.string().min(1),

    symbol:
      z.literal("BTC-USD"),

    side:
      z.literal("BUY"),

    timeInForce:
      z.literal("ALO"),

    freshDistanceBps:
      z.string().min(1),

    notional:
      z.string().min(1),

    positionCount:
      z.literal(0),

    fullAccountOpenOrderCount:
      z.literal(0),

    openOrdersQueryCount:
      z.literal(0),

    agentAuthorized:
      z.literal(true),

    privateKeyLoaded:
      z.literal(false),

    signatureCreated:
      z.literal(false),

    networkSubmission:
      z.literal(false),

    automaticRetry:
      z.literal(false),
  }).passthrough();

type ShadowCycle = {
  cycle: number;
  completedAt: string;
  orderId: string;
  symbol: string;
  side: string;
  timeInForce: string;
  price: string;
  size: string;
  notional: string;
  distanceBps: string;
  positions: number;
  openOrders: number;
  agentAuthorized: boolean;
  networkSubmission: false;
};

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

function sleep(
  milliseconds: number
): Promise<void> {
  return new Promise(
    (resolvePromise) => {
      setTimeout(
        resolvePromise,
        milliseconds
      );
    }
  );
}

function lifecycleEvidenceFiles(): string[] {
  const stateDirectory =
    resolve(".state");

  if (
    !existsSync(
      stateDirectory
    )
  ) {
    return [];
  }

  return readdirSync(
    stateDirectory
  ).filter(
    (name) =>
      name.startsWith(
        "bulk-testnet-alo-lifecycle-"
      ) &&
      name.endsWith(
        ".json"
      )
  );
}

function runShadowCycle(): void {
  const npmExecPath =
    process.env.npm_execpath;

  if (
    typeof npmExecPath !==
      "string" ||
    npmExecPath.length === 0
  ) {
    throw new Error(
      "npm_execpath is missing. Start with npm run bot:testnet:soak."
    );
  }

  const result =
    spawnSync(
      process.execPath,
      [
        npmExecPath,
        "run",
        "bot:testnet:shadow",
      ],
      {
        cwd:
          process.cwd(),

        stdio:
          "inherit",

        shell:
          false,

        windowsHide:
          true,

        env:
          process.env,
      }
    );

  if (result.error) {
    throw result.error;
  }

  if (
    result.status !== 0
  ) {
    throw new Error(
      `Shadow cycle failed with exit code ${result.status ?? "unknown"}.`
    );
  }
}

async function main(): Promise<void> {
  const environment =
    loadEnvironment();

  const settings =
    settingsSchema.parse(
      process.env
    );

  if (
    environment.BOT_MODE ===
      "execute" ||
    environment.ENABLE_TRADING
  ) {
    throw new Error(
      "Shadow soak refuses to run while global trading is enabled."
    );
  }

  const stateDirectory =
    resolve(".state");

  mkdirSync(
    stateDirectory,
    {
      recursive: true,
    }
  );

  const killSwitchPath =
    resolve(
      stateDirectory,
      "BULK_KILL_SWITCH"
    );

  const reportPath =
    resolve(
      stateDirectory,
      "bulk-testnet-shadow-soak.json"
    );

  const lifecycleBefore =
    lifecycleEvidenceFiles();

  const cycles:
    ShadowCycle[] = [];

  const startedAt =
    new Date()
      .toISOString();

  let failedCycle:
    number | null = null;

  let failure:
    string | null = null;

  try {
    for (
      let cycle = 1;
      cycle <=
        settings
          .BULK_SHADOW_SOAK_CYCLES;
      cycle += 1
    ) {
      if (
        existsSync(
          killSwitchPath
        )
      ) {
        throw new Error(
          "Bulk kill switch became active during shadow soak."
        );
      }

      console.log("");
      console.log(
        `========== SHADOW CYCLE ${cycle}/${settings.BULK_SHADOW_SOAK_CYCLES} ==========`
      );

      failedCycle =
        cycle;

      runShadowCycle();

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

      assert.equal(
        preview.orderId,
        preflight.orderId,
        "Preview and preflight order IDs do not match."
      );

      cycles.push({
        cycle,

        completedAt:
          new Date()
            .toISOString(),

        orderId:
          preview.orderId,

        symbol:
          preview.symbol,

        side:
          preview.side,

        timeInForce:
          preview.timeInForce,

        price:
          preview.price,

        size:
          preview.size,

        notional:
          preview.notional,

        distanceBps:
          preflight
            .freshDistanceBps,

        positions:
          preflight
            .positionCount,

        openOrders:
          Math.max(
            preflight
              .fullAccountOpenOrderCount,

            preflight
              .openOrdersQueryCount
          ),

        agentAuthorized:
          preflight
            .agentAuthorized,

        networkSubmission:
          false,
      });

      failedCycle =
        null;

      if (
        cycle <
        settings
          .BULK_SHADOW_SOAK_CYCLES
      ) {
        await sleep(
          settings
            .BULK_SHADOW_SOAK_INTERVAL_MS
        );
      }
    }
  } catch (
    error: unknown
  ) {
    failure =
      error instanceof Error
        ? error.message
        : "Unknown shadow soak error.";
  }

  const lifecycleAfter =
    lifecycleEvidenceFiles();

  const lifecycleEvidenceUnchanged =
    JSON.stringify(
      lifecycleBefore.sort()
    ) ===
    JSON.stringify(
      lifecycleAfter.sort()
    );

  const succeeded =
    failure === null &&
    cycles.length ===
      settings
        .BULK_SHADOW_SOAK_CYCLES &&
    lifecycleEvidenceUnchanged;

  const report = {
    version: 1,

    environment:
      "bulk-testnet",

    startedAt,

    completedAt:
      new Date()
        .toISOString(),

    configuredCycles:
      settings
        .BULK_SHADOW_SOAK_CYCLES,

    completedCycles:
      cycles.length,

    intervalMs:
      settings
        .BULK_SHADOW_SOAK_INTERVAL_MS,

    succeeded,

    failedCycle,

    failure,

    lifecycleEvidenceCountBefore:
      lifecycleBefore.length,

    lifecycleEvidenceCountAfter:
      lifecycleAfter.length,

    lifecycleEvidenceUnchanged,

    orderPostCount:
      0,

    cancelPostCount:
      0,

    automaticRetry:
      false,

    privateKeyPersisted:
      false,

    signaturePersisted:
      false,

    networkSubmission:
      false,

    cycles,
  };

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

  console.log("");

  console.table(
    cycles.map(
      (cycle) => ({
        cycle:
          cycle.cycle,

        symbol:
          cycle.symbol,

        side:
          cycle.side,

        notional:
          cycle.notional,

        distanceBps:
          cycle.distanceBps,

        positions:
          cycle.positions,

        openOrders:
          cycle.openOrders,

        agentAuthorized:
          cycle.agentAuthorized,

        networkSubmission:
          cycle.networkSubmission,
      })
    )
  );

  console.table([
    {
      configuredCycles:
        report
          .configuredCycles,

      completedCycles:
        report
          .completedCycles,

      orderPosts:
        report
          .orderPostCount,

      cancelPosts:
        report
          .cancelPostCount,

      evidenceUnchanged:
        report
          .lifecycleEvidenceUnchanged,

      networkSubmission:
        report
          .networkSubmission,

      succeeded:
        report.succeeded,
    },
  ]);

  console.log(
    `Shadow soak evidence: ${reportPath}`
  );

  if (!succeeded) {
    throw new Error(
      failure ??
      "Shadow soak changed lifecycle evidence unexpectedly."
    );
  }

  console.log(
    "Bulk testnet shadow soak completed successfully."
  );
}

void main().catch(
  (error: unknown) => {
    const message =
      error instanceof Error
        ? error.message
        : "Unknown shadow soak error.";

    console.error(
      `[SHADOW SOAK ERROR] ${message}`
    );

    process.exitCode = 1;
  }
);
