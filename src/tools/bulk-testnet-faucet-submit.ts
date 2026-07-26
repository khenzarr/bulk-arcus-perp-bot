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
  unprotectSecret,
} from "../security/windows-dpapi-key-store.js";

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

const signedTransactionSchema = z.object({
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
});

const faucetActionsSchema = z
  .array(
    z.object({
      faucet: z.object({
        u: z.string().min(1),
      }),
    })
  )
  .length(1);

type FaucetOutcome =
  | {
      type: "deposit";
      amount: string;
    }
  | {
      type: "depositFailed";
      message: string;
    }
  | {
      type: "unknown";
    };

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

function scalarToString(
  value: unknown
): string | null {
  if (
    typeof value === "string" ||
    typeof value === "number"
  ) {
    return String(value);
  }

  return null;
}

function extractOutcome(
  payload: unknown
): FaucetOutcome {
  const root =
    asRecord(payload);

  if (root === null) {
    return {
      type: "unknown",
    };
  }

  const response =
    asRecord(root.response);

  const data =
    response === null
      ? null
      : asRecord(response.data);

  const statuses =
    data !== null &&
    Array.isArray(data.statuses)
      ? data.statuses
      : [];

  for (const status of statuses) {
    const row =
      asRecord(status);

    if (row === null) {
      continue;
    }

    const deposit =
      asRecord(row.deposit);

    if (deposit !== null) {
      const amount =
        scalarToString(
          deposit.amount
        );

      if (amount !== null) {
        return {
          type: "deposit",
          amount,
        };
      }
    }

    const depositFailed =
      asRecord(
        row.depositFailed
      );

    if (depositFailed !== null) {
      const message =
        scalarToString(
          depositFailed.message
        ) ??
        "Bulk faucet request was rejected.";

      return {
        type: "depositFailed",
        message,
      };
    }
  }

  return {
    type: "unknown",
  };
}

function fingerprint(
  value: string
): string {
  return (
    `${value.slice(0, 9)}` +
    "..." +
    `${value.slice(-9)}`
  );
}

function errorMessage(
  error: unknown
): string {
  const message =
    error instanceof Error
      ? error.message
      : "Unknown error.";

  return message.slice(
    0,
    500
  );
}

async function main(): Promise<void> {
  const environment =
    loadEnvironment();

  const logger =
    createLogger(environment);

  /*
   * Faucet is allowed while the trading engine
   * itself remains completely disabled.
   */
  if (
    environment.BOT_MODE === "execute" ||
    environment.ENABLE_TRADING
  ) {
    throw new Error(
      "Faucet submit refuses to run while trading is enabled."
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

  const confirmationPhrase =
    process.env
      .BULK_TESTNET_FAUCET_CONFIRM;

  if (
    confirmationPhrase !==
    "SUBMIT TESTNET FAUCET"
  ) {
    throw new Error(
      "Missing faucet confirmation phrase."
    );
  }

  const accountConfirmation =
    process.env
      .BULK_TESTNET_FAUCET_ACCOUNT_CONFIRM;

  if (
    accountConfirmation !==
    identity.accountPubkey
  ) {
    throw new Error(
      "Faucet account confirmation does not match the saved account."
    );
  }

  assert.equal(
    validatePubkey(
      identity.accountPubkey
    ),
    true,
    "Saved account public key is invalid."
  );

  const expectedBaseUrl =
    "https://exchange-api.bulk.trade/api/v1";

  const configuredBaseUrl =
    environment
      .BULK_HTTP_BASE_URL
      .replace(/\/+$/, "");

  assert.equal(
    configuredBaseUrl,
    expectedBaseUrl,
    "Unexpected Bulk HTTP endpoint."
  );

  const endpoint =
    `${configuredBaseUrl}/order`;

  const stateDirectory =
    resolve(".state");

  mkdirSync(
    stateDirectory,
    {
      recursive: true,
    }
  );

  const lockPath =
    resolve(
      stateDirectory,
      "bulk-testnet-faucet-submit.json"
    );

  if (existsSync(lockPath)) {
    throw new Error(
      [
        "A faucet submission record already exists.",
        "The request will not be sent again.",
        `Inspect: ${lockPath}`,
      ].join("\n")
    );
  }

  let accountSecret =
    unprotectSecret(
      resolve(
        ".secrets",
        "bulk-testnet-account.dpapi"
      )
    );

  try {
    const keypair =
      NativeKeypair.fromBase58(
        accountSecret
      );

    accountSecret = "";

    assert.equal(
      keypair.pubkey,
      identity.accountPubkey,
      "Decrypted account key does not match the identity."
    );

    const signer =
      new NativeSigner(
        keypair
      );

    const nonce =
      currentTimestamp();

    const signed =
      signedTransactionSchema.parse(
        signer.signFaucet(
          nonce
        )
      );

    const actions =
      faucetActionsSchema.parse(
        JSON.parse(
          signed.actions
        )
      );

    const [faucetAction] =
      actions;

    assert.ok(
      faucetAction,
      "Validated faucet action is missing."
    );

    assert.equal(
      faucetAction.faucet.u,
      identity.accountPubkey,
      "Faucet recipient does not match the account."
    );

    assert.equal(
      signed.account,
      identity.accountPubkey
    );

    assert.equal(
      signed.signer,
      identity.accountPubkey
    );

    const requestEnvelope = {
      actions,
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
      createHash("sha256")
        .update(requestJson)
        .digest("hex");

    const baseRecord = {
      version: 1,
      environment:
        identity.environment,
      startedAt:
        new Date().toISOString(),
      endpoint,
      accountPubkey:
        identity.accountPubkey,
      signerPubkey:
        signed.signer,
      nonce:
        signed.nonce,
      actionType:
        "faucet",
      requestDigest,
      payloadBytes:
        Buffer.byteLength(
          requestJson,
          "utf8"
        ),
      signaturePresent:
        true,
      signaturePersisted:
        false,
      privateKeyPersisted:
        false,
      automaticRetry:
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
        `${
          JSON.stringify(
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
          )
        }\n`,
        "utf8"
      );
    }

    /*
     * Create the local lock before the network request.
     */
    writeFileSync(
      lockPath,
      `${
        JSON.stringify(
          {
            ...baseRecord,
            updatedAt:
              new Date()
                .toISOString(),
            status:
              "submitting",
          },
          null,
          2
        )
      }\n`,
      {
        encoding: "utf8",
        flag: "wx",
      }
    );

    let finalStateWritten =
      false;

    try {
      const response =
        await fetch(
          endpoint,
          {
            method: "POST",

            headers: {
              "content-type":
                "application/json",
              accept:
                "application/json",
            },

            body:
              requestJson,

            signal:
              AbortSignal.timeout(
                15_000
              ),
          }
        );

      const responseText =
        await response.text();

      const responseDigest =
        createHash("sha256")
          .update(responseText)
          .digest("hex");

      let parsedResponse:
        unknown;

      try {
        parsedResponse =
          JSON.parse(
            responseText
          ) as unknown;
      } catch {
        persist(
          "unknown",
          {
            httpStatus:
              response.status,
            responseDigest,
            reason:
              "Bulk returned a non-JSON response.",
          }
        );

        finalStateWritten =
          true;

        throw new Error(
          `Bulk returned non-JSON data. HTTP ${response.status}.`
        );
      }

      if (!response.ok) {
        persist(
          "http-error",
          {
            httpStatus:
              response.status,
            responseDigest,
          }
        );

        finalStateWritten =
          true;

        throw new Error(
          `Bulk faucet returned HTTP ${response.status}.`
        );
      }

      const outcome =
        extractOutcome(
          parsedResponse
        );

      if (
        outcome.type ===
        "deposit"
      ) {
        persist(
          "succeeded",
          {
            httpStatus:
              response.status,
            responseDigest,
            depositAmount:
              outcome.amount,
          }
        );

        finalStateWritten =
          true;

        console.table([
          {
            environment:
              identity.environment,

            endpoint,

            account:
              fingerprint(
                identity.accountPubkey
              ),

            httpStatus:
              response.status,

            faucetStatus:
              "deposit",

            depositAmount:
              outcome.amount,

            automaticRetry:
              false,

            signaturePersisted:
              false,

            privateKeyPrinted:
              false,
          },
        ]);

        logger.info(
          {
            endpoint,
            account:
              fingerprint(
                identity.accountPubkey
              ),
            depositAmount:
              outcome.amount,
            lockPath,
          },
          "Bulk testnet faucet request succeeded."
        );

        return;
      }

      if (
        outcome.type ===
        "depositFailed"
      ) {
        persist(
          "rejected",
          {
            httpStatus:
              response.status,
            responseDigest,
            failureMessage:
              outcome.message,
          }
        );

        finalStateWritten =
          true;

        throw new Error(
          `Bulk faucet rejected the request: ${outcome.message}`
        );
      }

      persist(
        "unknown",
        {
          httpStatus:
            response.status,
          responseDigest,
          reason:
            "No deposit or depositFailed status was returned.",
        }
      );

      finalStateWritten =
        true;

      throw new Error(
        "Bulk returned an unrecognized faucet response."
      );
    } catch (error: unknown) {
      if (!finalStateWritten) {
        persist(
          "unknown",
          {
            networkError:
              errorMessage(
                error
              ),
          }
        );
      }

      throw error;
    }
  } finally {
    accountSecret = "";
  }
}

void main().catch(
  (error: unknown) => {
    console.error(
      `[FAUCET SUBMIT ERROR] ${
        errorMessage(error)
      }`
    );

    process.exitCode = 1;
  }
);
