import "dotenv/config";

import assert from "node:assert/strict";

import {
  createHash,
} from "node:crypto";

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

const MAX_INTENT_AGE_MS =
  600_000;

const MAX_SIGNED_PREVIEW_AGE_MS =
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

const signedPreviewSchema =
  z.object({
    version:
      z.literal(1),

    environment:
      z.literal(
        "bulk-testnet"
      ),

    createdAt:
      z.string().min(1),

    expiresAt:
      z.string().min(1),

    accountPubkey:
      z.string().min(1),

    current:
      z.object({
        symbol:
          z.literal(
            "BTC-USD"
          ),

        leverage:
          z.union([
            z.string().min(1),
            z.number().finite(),
          ]).transform(
            (value) =>
              String(value)
          ),
      }),

    requested:
      z.object({
        symbol:
          z.literal(
            "BTC-USD"
          ),

        leverage:
          z.literal(2),
      }),

    actionDigest:
      z.string()
        .regex(
          /^[a-f0-9]{64}$/
        ),

    actionBytes:
      z.number()
        .int()
        .positive(),

    topLevelActionKeys:
      z.array(
        z.string().min(1)
      ).length(1),

    signaturePresent:
      z.literal(true),

    safety:
      z.object({
        privateKeyLoaded:
          z.literal(true),

        signatureCreated:
          z.literal(true),

        signaturePersisted:
          z.literal(false),

        actionsPersisted:
          z.literal(false),

        privateKeyPrinted:
          z.literal(false),

        networkRequests:
          z.literal(0),

        networkSubmission:
          z.literal(false),
      }),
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
          kind:
            z.string().min(1),

          margin:
            z.object({
              marginUsed:
                numericSchema,

              notional:
                numericSchema,
            }).passthrough(),

          positions:
            z.array(
              z.unknown()
            ),

          openOrders:
            z.array(
              z.unknown()
            ),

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

type AccountState = {
  kind: string;

  positionCount: number;

  openOrderCount: number;

  marginUsed: Decimal;

  notional: Decimal;

  btcLeverage: Decimal;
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

function digest(
  value: string
): string {
  return createHash(
    "sha256"
  )
    .update(
      value
    )
    .digest(
      "hex"
    );
}

function errorMessage(
  error: unknown
): string {
  return (
    error instanceof Error
      ? error.message
      : "Unknown leverage submission error."
  ).slice(
    0,
    700
  );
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

async function fetchJson(
  url: URL,
  init: RequestInit,
  timeoutMs: number
): Promise<{
  httpStatus: number;

  responseText: string;

  parsedResponse: unknown;

  durationMs: number;
}> {
  const startedAt =
    Date.now();

  const response =
    await fetch(
      url,
      {
        ...init,

        headers: {
          accept:
            "application/json",

          ...(init.headers ??
            {}),
        },

        signal:
          AbortSignal.timeout(
            timeoutMs
          ),
      }
    );

  const responseText =
    await response.text();

  const durationMs =
    Date.now() -
    startedAt;

  let parsedResponse:
    unknown;

  try {
    parsedResponse =
      JSON.parse(
        responseText
      ) as unknown;
  } catch {
    throw new Error(
      `Bulk returned non-JSON data. HTTP ${response.status}.`
    );
  }

  if (
    !response.ok
  ) {
    throw new Error(
      [
        `Bulk returned HTTP ${response.status}.`,
        responseText.slice(
          0,
          500
        ),
      ].join(
        " "
      )
    );
  }

  return {
    httpStatus:
      response.status,

    responseText,

    parsedResponse,

    durationMs,
  };
}

async function readAccountState(
  baseUrl: string,
  accountPubkey: string,
  timeoutMs: number
): Promise<AccountState> {
  const result =
    await fetchJson(
      new URL(
        `${baseUrl}/account`
      ),
      {
        method:
          "POST",

        headers: {
          "content-type":
            "application/json",
        },

        body:
          JSON.stringify({
            type:
              "fullAccount",

            user:
              accountPubkey,
          }),
      },
      timeoutMs
    );

  const parsed =
    fullAccountResponseSchema.parse(
      result.parsedResponse
    );

  const first =
    parsed[0];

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

  return {
    kind:
      first
        .fullAccount
        .kind,

    positionCount:
      first
        .fullAccount
        .positions
        .length,

    openOrderCount:
      first
        .fullAccount
        .openOrders
        .length,

    marginUsed:
      first
        .fullAccount
        .margin
        .marginUsed,

    notional:
      first
        .fullAccount
        .margin
        .notional,

    btcLeverage:
      btcLeverage
        .leverage,
  };
}

async function waitForLeverage(
  reader:
    () =>
      Promise<
        AccountState
      >,
  target:
    Decimal,
  attempts =
    20,
  intervalMs =
    500
): Promise<AccountState> {
  let latest =
    await reader();

  for (
    let attempt =
      1;
    attempt <
      attempts;
    attempt +=
      1
  ) {
    if (
      latest
        .btcLeverage
        .eq(
          target
        )
    ) {
      return latest;
    }

    await sleep(
      intervalMs
    );

    latest =
      await reader();
  }

  return latest;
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
      "Leverage settings submission requires global trading to remain disabled."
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

  const intent =
    leverageSettingsIntentV1Schema.parse(
      readJson(
        resolve(
          stateDirectory,
          "bulk-testnet-leverage-settings-intent-v1.json"
        )
      )
    );

  const signedPreview =
    signedPreviewSchema.parse(
      readJson(
        resolve(
          stateDirectory,
          "bulk-testnet-leverage-settings-signed-preview-v1.json"
        )
      )
    );

  const now =
    new Date();

  assertLeverageSettingsIntentMatches(
    intent,
    {
      accountPubkey:
        identity.accountPubkey,

      currentLeverage:
        signedPreview
          .current
          .leverage,

      targetLeverage:
        2,

      maxAgeMs:
        MAX_INTENT_AGE_MS,

      now,
    }
  );

  const signedPreviewCreatedAtMs =
    Date.parse(
      signedPreview.createdAt
    );

  const signedPreviewExpiresAtMs =
    Date.parse(
      signedPreview.expiresAt
    );

  const signedPreviewAgeMs =
    now.getTime() -
    signedPreviewCreatedAtMs;

  if (
    !Number.isFinite(
      signedPreviewCreatedAtMs
    ) ||
    !Number.isFinite(
      signedPreviewExpiresAtMs
    ) ||
    signedPreviewAgeMs <
      0 ||
    signedPreviewAgeMs >
      MAX_SIGNED_PREVIEW_AGE_MS ||
    now.getTime() >
      signedPreviewExpiresAtMs
  ) {
    throw new Error(
      "Signed leverage preview is invalid or stale."
    );
  }

  assert.equal(
    signedPreview.accountPubkey,
    identity.accountPubkey,
    "Signed preview account mismatch."
  );

  assert.equal(
    signedPreview
      .current
      .leverage,
    intent
      .current
      .leverage,
    "Signed preview current leverage mismatch."
  );

  if (
    process.env
      .BULK_TESTNET_LEVERAGE_CONFIRM !==
    intent
      .confirmation
      .exactPhrase
  ) {
    throw new Error(
      "Missing exact leverage settings confirmation phrase."
    );
  }

  if (
    process.env
      .BULK_TESTNET_LEVERAGE_ACCOUNT_CONFIRM !==
    identity.accountPubkey
  ) {
    throw new Error(
      "Leverage settings account confirmation mismatch."
    );
  }

  if (
    process.env
      .BULK_TESTNET_LEVERAGE_TARGET_CONFIRM !==
    "2"
  ) {
    throw new Error(
      "Leverage settings target confirmation mismatch."
    );
  }

  if (
    process.env
      .BULK_TESTNET_LEVERAGE_ACTION_DIGEST_CONFIRM !==
    signedPreview
      .actionDigest
  ) {
    throw new Error(
      "Leverage settings action digest confirmation mismatch."
    );
  }

  const initialState =
    await readAccountState(
      baseUrl,
      identity.accountPubkey,
      environment.HTTP_TIMEOUT_MS
    );

  assert.equal(
    initialState.kind,
    "MasterEOA",
    "Unexpected Bulk account kind."
  );

  assert.equal(
    initialState.positionCount,
    0,
    "Account already has a position."
  );

  assert.equal(
    initialState.openOrderCount,
    0,
    "Account already has an open order."
  );

  assert.equal(
    initialState
      .marginUsed
      .eq(
        0
      ),
    true,
    "Account margin is already in use."
  );

  assert.equal(
    initialState
      .notional
      .eq(
        0
      ),
    true,
    "Account already has non-zero notional exposure."
  );

  assert.equal(
    initialState
      .btcLeverage
      .eq(
        intent
          .current
          .leverage
      ),
    true,
    "Fresh account leverage does not match the intent."
  );

  if (
    initialState
      .btcLeverage
      .eq(
        2
      )
  ) {
    throw new Error(
      "BTC-USD leverage is already 2x. Do not submit again; run leverage:testnet:verify."
    );
  }

  assertKillSwitch(
    stateDirectory
  );

  const lockPath =
    resolve(
      stateDirectory,
      "bulk-testnet-leverage-settings-submit-v1.json"
    );

  if (
    existsSync(
      lockPath
    )
  ) {
    throw new Error(
      [
        "A leverage settings submission record already exists.",
        "The settings update will not be submitted again.",
        `Inspect: ${lockPath}`,
      ].join(
        "\n"
      )
    );
  }

  let accountSecret =
    unprotectSecret(
      resolve(
        ".secrets",
        "bulk-testnet-account.dpapi"
      )
    );

  let lockCreated =
    false;

  let finalStatusWritten =
    false;

  const startedAt =
    new Date()
      .toISOString();

  const baseRecord = {
    version:
      1,

    environment:
      "bulk-testnet",

    startedAt,

    endpoint:
      `${baseUrl}/order`,

    accountPubkey:
      identity.accountPubkey,

    symbol:
      "BTC-USD",

    previousLeverage:
      initialState
        .btcLeverage
        .toString(),

    requestedLeverage:
      "2",

    signedPreviewActionDigest:
      signedPreview
        .actionDigest,

    settingsPostCount:
      0,

    automaticRetry:
      false,

    signaturePersisted:
      false,

    actionsPersisted:
      false,

    signedPayloadPersisted:
      false,

    privateKeyPersisted:
      false,

    privateKeyPrinted:
      false,
  };

  function persist(
    status: string,
    extra: Record<
      string,
      unknown
    > = {}
  ): void {
    writeFileSync(
      lockPath,
      `${JSON.stringify(
        {
          ...baseRecord,

          updatedAt:
            new Date()
              .toISOString(),

          status,

          ...extra,
        },
        null,
        2
      )}\n`,
      "utf8"
    );
  }

  try {
    const keypair =
      NativeKeypair.fromBase58(
        accountSecret
      );

    accountSecret = "";

    assert.equal(
      keypair.pubkey,
      identity.accountPubkey,
      "Decrypted account key does not match the saved identity."
    );

    const signer =
      new NativeSigner(
        keypair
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

    assert.equal(
      inspection.actionDigest,
      signedPreview
        .actionDigest,
      "Canonical settings action differs from the signed preview."
    );

    assert.deepEqual(
      inspection
        .topLevelActionKeys,
      signedPreview
        .topLevelActionKeys,
      "Canonical settings action key differs from the signed preview."
    );

    assertKillSwitch(
      stateDirectory
    );

    const requestEnvelope = {
      actions:
        inspection.actions,

      nonce:
        signed.nonce,

      account:
        signed.account,

      signer:
        signed.signer,

      signature:
        signed.signature,
    };

    const requestJson =
      JSON.stringify(
        requestEnvelope
      );

    const requestDigest =
      digest(
        requestJson
      );

    writeFileSync(
      lockPath,
      `${JSON.stringify(
        {
          ...baseRecord,

          updatedAt:
            new Date()
              .toISOString(),

          status:
            "submitting",

          settingsPostCount:
            1,

          actionDigest:
            inspection
              .actionDigest,

          actionBytes:
            inspection
              .actionBytes,

          requestDigest,

          requestBytes:
            Buffer.byteLength(
              requestJson,
              "utf8"
            ),
        },
        null,
        2
      )}\n`,
      {
        encoding:
          "utf8",

        flag:
          "wx",
      }
    );

    lockCreated =
      true;

    const result =
      await fetchJson(
        new URL(
          `${baseUrl}/order`
        ),
        {
          method:
            "POST",

          headers: {
            "content-type":
              "application/json",
          },

          body:
            requestJson,
        },
        environment.HTTP_TIMEOUT_MS
      );

    persist(
      "accepted",
      {
        settingsPostCount:
          1,

        actionDigest:
          inspection
            .actionDigest,

        requestDigest,

        httpStatus:
          result.httpStatus,

        responseDigest:
          digest(
            result.responseText
          ),

        responseBytes:
          Buffer.byteLength(
            result.responseText,
            "utf8"
          ),

        requestDurationMs:
          result.durationMs,

        networkSubmission:
          true,
      }
    );

    const verifiedState =
      await waitForLeverage(
        () =>
          readAccountState(
            baseUrl,
            identity.accountPubkey,
            environment.HTTP_TIMEOUT_MS
          ),
        new Decimal(
          2
        )
      );

    const verified =
      verifiedState
        .btcLeverage
        .eq(
          2
        );

    persist(
      verified
        ? "verified"
        : "accepted-unverified",
      {
        settingsPostCount:
          1,

        actionDigest:
          inspection
            .actionDigest,

        requestDigest,

        httpStatus:
          result.httpStatus,

        responseDigest:
          digest(
            result.responseText
          ),

        responseBytes:
          Buffer.byteLength(
            result.responseText,
            "utf8"
          ),

        requestDurationMs:
          result.durationMs,

        observedLeverage:
          verifiedState
            .btcLeverage
            .toString(),

        verified,

        networkSubmission:
          true,
      }
    );

    finalStatusWritten =
      true;

    console.table([
      {
        symbol:
          "BTC-USD",

        previousLeverage:
          initialState
            .btcLeverage
            .toString(),

        requestedLeverage:
          "2",

        observedLeverage:
          verifiedState
            .btcLeverage
            .toString(),

        settingsPostCount:
          1,

        automaticRetry:
          false,

        verified,

        signaturePersisted:
          false,

        privateKeyPrinted:
          false,
      },
    ]);

    if (
      !verified
    ) {
      throw new Error(
        [
          "The settings request was accepted but 2x was not observed yet.",
          "Do not submit again.",
          "Run only leverage:testnet:verify after a short delay.",
        ].join(
          "\n"
        )
      );
    }

    console.log(
      "Bulk testnet BTC-USD leverage verified at 2x."
    );
  } catch (
    error: unknown
  ) {
    if (
      lockCreated &&
      !finalStatusWritten
    ) {
      persist(
        "unknown",
        {
          settingsPostCount:
            1,

          networkError:
            errorMessage(
              error
            ),

          networkSubmission:
            true,
        }
      );
    }

    throw error;
  } finally {
    accountSecret = "";
  }
}

void main().catch(
  (
    error: unknown
  ) => {
    console.error(
      `[LEVERAGE SUBMIT ERROR] ${errorMessage(
        error
      )}`
    );

    process.exitCode =
      1;
  }
);