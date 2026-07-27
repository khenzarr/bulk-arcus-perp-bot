import "dotenv/config";

import assert from "node:assert/strict";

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
  Decimal,
} from "decimal.js";

import {
  validatePubkey,
} from "bulk-keychain";

import {
  z,
} from "zod";

import {
  loadEnvironment,
} from "../config/env.js";

const identitySchema =
  z.object({
    version:
      z.literal(1),

    environment:
      z.literal(
        "bulk-testnet"
      ),

    accountPubkey:
      z.string().min(1),
  }).passthrough();

const submitRecordSchema =
  z.object({
    version:
      z.literal(1),

    environment:
      z.literal(
        "bulk-testnet"
      ),

    accountPubkey:
      z.string().min(1),

    symbol:
      z.literal(
        "BTC-USD"
      ),

    requestedLeverage:
      z.literal(
        "2"
      ),

    settingsPostCount:
      z.literal(1),

    automaticRetry:
      z.literal(false),

    signaturePersisted:
      z.literal(false),

    actionsPersisted:
      z.literal(false),

    signedPayloadPersisted:
      z.literal(false),

    privateKeyPersisted:
      z.literal(false),

    privateKeyPrinted:
      z.literal(false),
  }).passthrough();

const numericSchema =
  z.union([
    z.number().finite(),
    z.string().min(1),
  ]).transform(
    (
      value,
      context
    ) => {
      try {
        const decimal =
          new Decimal(
            value
          );

        if (
          !decimal.isFinite()
        ) {
          throw new Error(
            "Non-finite decimal."
          );
        }

        return decimal;
      } catch {
        context.addIssue({
          code:
            "custom",

          message:
            "Expected a valid decimal value.",
        });

        return z.NEVER;
      }
    }
  );

const fullAccountResponseSchema =
  z.array(
    z.object({
      fullAccount:
        z.object({
          leverageSettings:
            z.array(
              z.object({
                symbol:
                  z.string().min(1),

                leverage:
                  numericSchema,
              }).passthrough()
            ),
        }).passthrough(),
    }).passthrough()
  ).length(1);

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
  const environment =
    loadEnvironment();

  if (
    environment.BOT_MODE ===
      "execute" ||
    environment.ENABLE_TRADING
  ) {
    throw new Error(
      "Leverage verification requires global trading to remain disabled."
    );
  }

  const expectedBaseUrl =
    "https://exchange-api.bulk.trade/api/v1";

  const baseUrl =
    environment
      .BULK_HTTP_BASE_URL
      .replace(
        /\/+$/,
        ""
      );

  assert.equal(
    baseUrl,
    expectedBaseUrl,
    "Unexpected Bulk HTTP endpoint."
  );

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
      "BULK_KILL_SWITCH must remain active."
    );
  }

  const identity =
    identitySchema.parse(
      readJson(
        resolve(
          stateDirectory,
          "bulk-testnet-identity.json"
        )
      )
    );

  assert.equal(
    validatePubkey(
      identity.accountPubkey
    ),
    true,
    "Saved account public key is invalid."
  );

  const submitRecord =
    submitRecordSchema.parse(
      readJson(
        resolve(
          stateDirectory,
          "bulk-testnet-leverage-settings-submit-v1.json"
        )
      )
    );

  assert.equal(
    submitRecord.accountPubkey,
    identity.accountPubkey,
    "Leverage submission record account mismatch."
  );

  const response =
    await fetch(
      new URL(
        `${baseUrl}/account`
      ),
      {
        method:
          "POST",

        headers: {
          accept:
            "application/json",

          "content-type":
            "application/json",
        },

        body:
          JSON.stringify({
            type:
              "fullAccount",

            user:
              identity.accountPubkey,
          }),

        signal:
          AbortSignal.timeout(
            environment.HTTP_TIMEOUT_MS
          ),
      }
    );

  const responseText =
    await response.text();

  if (
    !response.ok
  ) {
    throw new Error(
      `Bulk account verification failed: HTTP ${response.status}.`
    );
  }

  let parsed:
    unknown;

  try {
    parsed =
      JSON.parse(
        responseText
      ) as unknown;
  } catch {
    throw new Error(
      "Bulk account verification returned non-JSON data."
    );
  }

  const accountResponse =
    fullAccountResponseSchema.parse(
      parsed
    );

  const first =
    accountResponse[0];

  if (
    first ===
      undefined
  ) {
    throw new Error(
      "Bulk fullAccount response is empty."
    );
  }

  const btcLeverage =
    first
      .fullAccount
      .leverageSettings
      .find(
        (entry) =>
          entry.symbol ===
          "BTC-USD"
      );

  if (
    btcLeverage ===
      undefined
  ) {
    throw new Error(
      "BTC-USD leverage setting is missing."
    );
  }

  const verified =
    btcLeverage
      .leverage
      .eq(
        2
      );

  const report = {
    version:
      1,

    environment:
      "bulk-testnet",

    createdAt:
      new Date()
        .toISOString(),

    accountPubkey:
      identity.accountPubkey,

    symbol:
      "BTC-USD",

    expectedLeverage:
      "2",

    observedLeverage:
      btcLeverage
        .leverage
        .toString(),

    verified,

    settingsPostCount:
      1,

    privateKeyLoaded:
      false,

    signatureCreated:
      false,

    networkRequests:
      1,

    networkSubmission:
      false,
  };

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
      "bulk-testnet-leverage-settings-verify-v1.json"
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
      symbol:
        report.symbol,

      expectedLeverage:
        report.expectedLeverage,

      observedLeverage:
        report.observedLeverage,

      verified:
        report.verified,

      privateKeyLoaded:
        report.privateKeyLoaded,

      signatureCreated:
        report.signatureCreated,

      networkRequests:
        report.networkRequests,

      networkSubmission:
        report.networkSubmission,
    },
  ]);

  if (
    !verified
  ) {
    throw new Error(
      [
        "BTC-USD leverage is not yet 2x.",
        "Do not resubmit the settings update.",
        "Rerun only this verification command after a short delay.",
      ].join(
        "\n"
      )
    );
  }

  console.log(
    `Bulk testnet leverage verification written: ${reportPath}`
  );
}

void main().catch(
  (
    error: unknown
  ) => {
    const message =
      error instanceof Error
        ? error.message
        : "Unknown leverage verification error.";

    console.error(
      `[LEVERAGE VERIFY ERROR] ${message}`
    );

    process.exitCode =
      1;
  }
);