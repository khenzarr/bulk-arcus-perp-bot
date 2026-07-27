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
  buildLeverageSettingsIntentV1,
} from "../risk/leverage-settings-intent.js";

const MAX_PREFLIGHT_AGE_MS =
  300_000;

const INTENT_TTL_MS =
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

    symbol:
      z.literal(
        "BTC-USD"
      ),

    btcLeverage:
      z.union([
        z.string().min(1),
        z.number().finite(),
      ]),

    privateKeyLoaded:
      z.literal(false),

    signatureCreated:
      z.literal(false),

    tradingAction:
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

async function main():
  Promise<void> {
  if (
    process.env.BOT_MODE ===
      "execute" ||
    process.env.ENABLE_TRADING ===
      "true"
  ) {
    throw new Error(
      "Leverage preview requires execution and trading to remain disabled."
    );
  }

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
      "Leverage preview requires BULK_KILL_SWITCH to remain active."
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

  const preflight =
    preflightSchema.parse(
      readJson(
        resolve(
          stateDirectory,
          "bulk-testnet-alo-preflight.json"
        )
      )
    );

  if (
    preflight.accountPubkey !==
      identity.accountPubkey
  ) {
    throw new Error(
      "Leverage preview identity and preflight account mismatch."
    );
  }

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
      "Preflight is invalid or stale. Run the read-only risk preparation pipeline first."
    );
  }

  const currentLeverage =
    Number(
      preflight
        .btcLeverage
    );

  if (
    !Number.isFinite(
      currentLeverage
    ) ||
    currentLeverage <=
      0
  ) {
    throw new Error(
      "Current BTC-USD leverage is invalid."
    );
  }

  const targetLeverage =
    2 as const;

  const intent =
    buildLeverageSettingsIntentV1({
      createdAt:
        now.toISOString(),

      expiresAt:
        new Date(
          now.getTime() +
          INTENT_TTL_MS
        ).toISOString(),

      accountPubkey:
        identity.accountPubkey,

      currentLeverage,

      targetLeverage,
    });

  mkdirSync(
    stateDirectory,
    {
      recursive:
        true,
    }
  );

  const intentPath =
    resolve(
      stateDirectory,
      "bulk-testnet-leverage-settings-intent-v1.json"
    );

  writeFileSync(
    intentPath,
    `${JSON.stringify(
      intent,
      null,
      2
    )}\n`,
    "utf8"
  );

  console.table([
    {
      symbol:
        intent
          .requested
          .symbol,

      currentLeverage:
        intent
          .current
          .leverage,

      requestedLeverage:
        intent
          .requested
          .leverage,

      signerMethod:
        intent
          .signerContract
          .method,

      confirmationRequired:
        intent
          .confirmation
          .required,

      signedPayloadCreated:
        intent
          .signerContract
          .signedPayloadCreated,

      privateKeyLoaded:
        intent
          .safety
          .privateKeyLoaded,

      networkRequests:
        intent
          .safety
          .networkRequests,

      networkSubmission:
        intent
          .safety
          .networkSubmission,
    },
  ]);

  console.log(
    [
      `Leverage Settings Intent V1 written: ${intentPath}`,
      `Required future confirmation phrase: ${intent.confirmation.exactPhrase}`,
      "This command did not load a private key, sign or submit the settings change.",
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
        : "Unknown leverage preview error.";

    console.error(
      `[LEVERAGE PREVIEW ERROR] ${message}`
    );

    process.exitCode =
      1;
  }
);