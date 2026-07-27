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
  NativeKeypair,
  NativeSigner,
  currentTimestamp,
  validatePubkey,
} from "bulk-keychain";

import {
  z,
} from "zod";

import {
  loadEnvironment,
} from "../config/env.js";

import {
  assertLeverageSettingsIntentMatches,
  leverageSettingsIntentV1Schema,
} from "../risk/leverage-settings-intent.js";

import {
  inspectLeverageSettingsActions,
} from "../risk/leverage-settings-action.js";

import {
  unprotectSecret,
} from "../security/windows-dpapi-key-store.js";

const MAX_PREFLIGHT_AGE_MS =
  300_000;

const SIGNED_PREVIEW_TTL_MS =
  600_000;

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

    agentPubkey:
      z.string().min(1),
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

    accountPubkey:
      z.string().min(1),

    btcLeverage:
      z.union([
        z.string().min(1),
        z.number().finite(),
      ]),

    positionCount:
      z.literal(0),

    fullAccountOpenOrderCount:
      z.literal(0),

    openOrdersQueryCount:
      z.literal(0),

    networkSubmission:
      z.literal(false),
  }).passthrough();

const signedTransactionSchema =
  z.object({
    actions:
      z.string().min(2),

    nonce:
      z.number()
        .int()
        .nonnegative(),

    account:
      z.string().min(1),

    signer:
      z.string().min(1),

    signature:
      z.string().min(1),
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

function assertKillSwitch(
  stateDirectory: string
): void {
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
      "Signed leverage preview requires global trading to remain disabled."
    );
  }

  const stateDirectory =
    resolve(
      ".state"
    );

  assertKillSwitch(
    stateDirectory
  );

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
    preflight.accountPubkey,
    identity.accountPubkey,
    "Preflight account does not match the saved identity."
  );

  const now =
    new Date();

  const preflightAgeMs =
    now.getTime() -
    Date.parse(
      preflight.createdAt
    );

  if (
    !Number.isFinite(
      preflightAgeMs
    ) ||
    preflightAgeMs <
      0 ||
    preflightAgeMs >
      MAX_PREFLIGHT_AGE_MS
  ) {
    throw new Error(
      "Preflight is invalid or stale. Regenerate risk:testnet:prepare."
    );
  }

  const intent =
    leverageSettingsIntentV1Schema.parse(
      readJson(
        resolve(
          stateDirectory,
          "bulk-testnet-leverage-settings-intent-v1.json"
        )
      )
    );

  assertLeverageSettingsIntentMatches(
    intent,
    {
      accountPubkey:
        identity.accountPubkey,

      currentLeverage:
        preflight
          .btcLeverage,

      targetLeverage:
        2,

      maxAgeMs:
        600_000,

      now,
    }
  );

  assertKillSwitch(
    stateDirectory
  );

  let accountSecret =
    unprotectSecret(
      resolve(
        ".secrets",
        "bulk-testnet-account.dpapi"
      )
    );

  try {
    const accountKeypair =
      NativeKeypair.fromBase58(
        accountSecret
      );

    accountSecret = "";

    assert.equal(
      accountKeypair.pubkey,
      identity.accountPubkey,
      "Decrypted account key does not match the saved identity."
    );

    const signer =
      new NativeSigner(
        accountKeypair
      );

    const nonce =
      currentTimestamp();

    const signed =
      signedTransactionSchema.parse(
        signer.signUserSettings(
          [
            {
              symbol:
                "BTC-USD",

              leverage:
                2,
            },
          ],
          nonce
        )
      );

    assert.equal(
      signed.account,
      identity.accountPubkey,
      "Signed settings account mismatch."
    );

    assert.equal(
      signed.signer,
      identity.accountPubkey,
      "User settings must be signed by the account owner."
    );

    assert.equal(
      signed.nonce,
      nonce,
      "Signed settings nonce mismatch."
    );

    const inspection =
      inspectLeverageSettingsActions(
        signed.actions,
        "BTC-USD",
        2
      );

    const report = {
      version:
        1,

      environment:
        "bulk-testnet",

      createdAt:
        now.toISOString(),

      expiresAt:
        new Date(
          now.getTime() +
          SIGNED_PREVIEW_TTL_MS
        ).toISOString(),

      accountPubkey:
        identity.accountPubkey,

      current: {
        symbol:
          "BTC-USD",

        leverage:
          String(
            preflight
              .btcLeverage
          ),
      },

      requested: {
        symbol:
          "BTC-USD",

        leverage:
          2,
      },

      signerContract: {
        package:
          "bulk-keychain",

        packageVersion:
          "0.1.21",

        method:
          "signUserSettings",

        ownerSigned:
          true,
      },

      nonce:
        signed.nonce,

      actionDigest:
        inspection
          .actionDigest,

      actionBytes:
        inspection
          .actionBytes,

      topLevelActionKeys:
        inspection
          .topLevelActionKeys,

      symbolPaths:
        inspection
          .symbolPaths,

      leveragePaths:
        inspection
          .leveragePaths,

      signaturePresent:
        signed
          .signature
          .length >
        0,

      signatureLength:
        signed
          .signature
          .length,

      safety: {
        killSwitchRequired:
          true,

        privateKeyLoaded:
          true,

        signatureCreated:
          true,

        signaturePersisted:
          false,

        actionsPersisted:
          false,

        privateKeyPrinted:
          false,

        networkRequests:
          0,

        tradingAction:
          false,

        networkSubmission:
          false,
      },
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
        "bulk-testnet-leverage-settings-signed-preview-v1.json"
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
          report
            .requested
            .symbol,

        currentLeverage:
          report
            .current
            .leverage,

        requestedLeverage:
          report
            .requested
            .leverage,

        ownerSigned:
          report
            .signerContract
            .ownerSigned,

        actionKey:
          report
            .topLevelActionKeys
            .join(
              ","
            ),

        actionDigest:
          report
            .actionDigest,

        signatureCreated:
          report
            .safety
            .signatureCreated,

        signaturePersisted:
          report
            .safety
            .signaturePersisted,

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
        `Signed Leverage Preview V1 written: ${reportPath}`,
        "The account key was decrypted locally and an offline signature was created.",
        "Neither the signature nor canonical actions were persisted.",
        "No network request or settings submission was made.",
      ].join(
        "\n"
      )
    );
  } finally {
    accountSecret = "";
  }
}

void main().catch(
  (
    error: unknown
  ) => {
    const message =
      error instanceof Error
        ? error.message
        : "Unknown signed leverage preview error.";

    console.error(
      `[SIGNED LEVERAGE PREVIEW ERROR] ${message}`
    );

    process.exitCode =
      1;
  }
);