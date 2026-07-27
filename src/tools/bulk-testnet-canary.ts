import "dotenv/config";

import assert from "node:assert/strict";

import {
  spawnSync,
} from "node:child_process";

import {
  existsSync,
  readFileSync,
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

const previewSchema =
  z.object({
    version:
      z.literal(1),

    environment:
      z.literal(
        "bulk-testnet"
      ),

    orderId:
      z.string().min(1),

    symbol:
      z.literal("BTC-USD"),

    side:
      z.enum([
        "BUY",
        "SELL",
      ]),

    timeInForce:
      z.literal("ALO"),

    masterAccountPubkey:
      z.string().min(1),

    signerAgentPubkey:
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

const lifecycleSchema =
  z.object({
    version:
      z.literal(1),

    environment:
      z.literal(
        "bulk-testnet"
      ),

    orderId:
      z.string().min(1),

    symbol:
      z.literal("BTC-USD"),

    side:
      z.enum([
        "BUY",
        "SELL",
      ]),

    timeInForce:
      z.literal("ALO"),

    status:
      z.literal("succeeded"),

    riskAllowed:
      z.literal(true),

    riskViolations:
      z.array(
        z.string()
      ).length(0),

    orderPostCount:
      z.literal(1),

    cancelPostCount:
      z.literal(1),

    automaticRetry:
      z.literal(false),

    orderResponseStatus:
      z.literal("resting"),

    cancelResponseStatus:
      z.literal("cancelled"),

    restingOrderVisible:
      z.literal(true),

    finalTargetOrderPresent:
      z.literal(false),

    finalPositionCount:
      z.literal(0),

    finalFullAccountOpenOrderCount:
      z.literal(0),

    finalOpenOrdersQueryCount:
      z.literal(0),

    finalMarginNotional:
      z.union([
        z.literal("0"),
        z.literal(0),
      ]),

    lifecycleVerified:
      z.literal(true),

    signaturePersisted:
      z.literal(false),

    signedPayloadPersisted:
      z.literal(false),

    privateKeyPersisted:
      z.literal(false),

    privateKeyPrinted:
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

function runNpmScript(
  script: string,
  extraEnvironment:
    NodeJS.ProcessEnv = {}
): void {
  console.log("");
  console.log(
    `===== npm run ${script} =====`
  );

  /*
   * npm_execpath points to npm-cli.js when this tool
   * is started through an npm script.
   *
   * Running it directly with the current Node binary
   * avoids shell interpolation and DEP0190.
   */
  const npmExecPath =
    process.env.npm_execpath;

  if (
    typeof npmExecPath !==
      "string" ||
    npmExecPath.length === 0
  ) {
    throw new Error(
      "npm_execpath is missing. Start this tool with npm run bot:testnet:canary."
    );
  }

  const result =
    spawnSync(
      process.execPath,
      [
        npmExecPath,
        "run",
        script,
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

        env: {
          ...process.env,
          ...extraEnvironment,
        },
      }
    );

  if (result.error) {
    throw result.error;
  }

  if (
    result.status !== 0
  ) {
    throw new Error(
      `npm run ${script} failed with exit code ${result.status ?? "unknown"}.`
    );
  }
}

async function main(): Promise<void> {
  const environment =
    loadEnvironment();

  if (
    environment.BOT_MODE ===
      "execute" ||
    environment.ENABLE_TRADING
  ) {
    throw new Error(
      "Global trading must remain disabled. This command is testnet-canary only."
    );
  }

  const killSwitchPath =
    resolve(
      ".state",
      "BULK_KILL_SWITCH"
    );

  if (
    existsSync(
      killSwitchPath
    )
  ) {
    throw new Error(
      [
        "Bulk kill switch is active.",
        "No preview, signature or network request will be created.",
        `Remove only after inspection: ${killSwitchPath}`,
      ].join("\n")
    );
  }

  /*
   * Generate one fresh order intent and perform all
   * read-only safety checks first.
   */
  runNpmScript(
    "order:testnet:preview"
  );

  runNpmScript(
    "order:testnet:cancel-preview"
  );

  runNpmScript(
    "order:testnet:preflight"
  );

  const previewPath =
    resolve(
      ".state",
      "bulk-testnet-alo-order-preview.json"
    );

  const preview =
    previewSchema.parse(
      readJson(
        previewPath
      )
    );

  const lifecyclePath =
    resolve(
      ".state",
      `bulk-testnet-alo-lifecycle-${preview.orderId}.json`
    );

  if (
    existsSync(
      lifecyclePath
    )
  ) {
    throw new Error(
      [
        "A lifecycle record already exists for this order ID.",
        "The order will not be submitted again.",
        `Inspect: ${lifecyclePath}`,
      ].join("\n")
    );
  }

  /*
   * The explicit bot:testnet:canary command is the
   * user's deliberate testnet execution action.
   *
   * These confirmations are scoped only to the child
   * lifecycle process and do not remain in PowerShell.
   */
  runNpmScript(
    "order:testnet:lifecycle",
    {
      BULK_TESTNET_ALO_LIFECYCLE_CONFIRM:
        "SUBMIT AND CANCEL TESTNET ALO",

      BULK_TESTNET_ALO_ACCOUNT_CONFIRM:
        preview
          .masterAccountPubkey,

      BULK_TESTNET_ALO_AGENT_CONFIRM:
        preview
          .signerAgentPubkey,

      BULK_TESTNET_ALO_ORDER_ID_CONFIRM:
        preview.orderId,
    }
  );

  assert.equal(
    existsSync(
      lifecyclePath
    ),
    true,
    "Lifecycle result file was not created."
  );

  const lifecycle =
    lifecycleSchema.parse(
      readJson(
        lifecyclePath
      )
    );

  assert.equal(
    lifecycle.orderId,
    preview.orderId,
    "Lifecycle order ID does not match the generated intent."
  );

  assert.equal(
    lifecycle.side,
    preview.side,
    "Lifecycle side does not match the generated preview side."
  );

  console.log("");

  console.table([
    {
      command:
        "bot:testnet:canary",

      symbol:
        lifecycle.symbol,

      side:
        lifecycle.side,

      tif:
        lifecycle
          .timeInForce,

      price:
        preview.price,

      size:
        preview.size,

      notional:
        preview.notional,

      riskAllowed:
        lifecycle
          .riskAllowed,

      orderStatus:
        lifecycle
          .orderResponseStatus,

      cancelStatus:
        lifecycle
          .cancelResponseStatus,

      finalPositions:
        lifecycle
          .finalPositionCount,

      finalOpenOrders:
        lifecycle
          .finalOpenOrdersQueryCount,

      finalNotional:
        String(
          lifecycle
            .finalMarginNotional
        ),

      automaticRetry:
        lifecycle
          .automaticRetry,

      lifecycleVerified:
        lifecycle
          .lifecycleVerified,
    },
  ]);

  console.log(
    `Lifecycle evidence: ${lifecyclePath}`
  );

  console.log(
    "Bulk testnet canary completed successfully."
  );
}

void main().catch(
  (error: unknown) => {
    const message =
      error instanceof Error
        ? error.message
        : "Unknown testnet canary error.";

    console.error(
      `[TESTNET CANARY ERROR] ${message}`
    );

    process.exitCode = 1;
  }
);
