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

const agentActionSchema = z
  .array(
    z.object({
      agentWalletCreation:
        z.object({
          a: z.string().min(1),
          d: z.literal(false),
        }),
    })
  )
  .length(1);

function fingerprint(
  value: string
): string {
  return (
    `${value.slice(0, 9)}` +
    "..." +
    `${value.slice(-9)}`
  );
}

function normalizeError(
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

  if (
    environment.BOT_MODE === "execute" ||
    environment.ENABLE_TRADING
  ) {
    throw new Error(
      "Agent authorization refuses to run while trading is enabled."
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

  assert.equal(
    validatePubkey(
      identity.accountPubkey
    ),
    true
  );

  assert.equal(
    validatePubkey(
      identity.agentPubkey
    ),
    true
  );

  assert.notEqual(
    identity.accountPubkey,
    identity.agentPubkey
  );

  if (
    process.env
      .BULK_TESTNET_AGENT_AUTH_CONFIRM !==
    "AUTHORIZE TESTNET AGENT"
  ) {
    throw new Error(
      "Missing agent authorization confirmation phrase."
    );
  }

  if (
    process.env
      .BULK_TESTNET_AGENT_AUTH_ACCOUNT_CONFIRM !==
    identity.accountPubkey
  ) {
    throw new Error(
      "Account confirmation does not match the saved identity."
    );
  }

  if (
    process.env
      .BULK_TESTNET_AGENT_AUTH_AGENT_CONFIRM !==
    identity.agentPubkey
  ) {
    throw new Error(
      "Agent confirmation does not match the saved identity."
    );
  }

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
      "bulk-testnet-agent-auth-submit.json"
    );

  if (existsSync(lockPath)) {
    throw new Error(
      [
        "An agent authorization submission record already exists.",
        "The authorization will not be submitted again.",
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
    const accountKeypair =
      NativeKeypair.fromBase58(
        accountSecret
      );

    accountSecret = "";

    assert.equal(
      accountKeypair.pubkey,
      identity.accountPubkey,
      "Decrypted account key does not match the identity."
    );

    const accountSigner =
      new NativeSigner(
        accountKeypair
      );

    const nonce =
      currentTimestamp();

    const signed =
      signedTransactionSchema.parse(
        accountSigner.signAgentWallet(
          identity.agentPubkey,
          false,
          nonce
        )
      );

    const actions =
      agentActionSchema.parse(
        JSON.parse(
          signed.actions
        )
      );

    const [agentAction] =
      actions;

    assert.ok(
      agentAction,
      "Validated agent action is missing."
    );

    assert.equal(
      agentAction
        .agentWalletCreation.a,
      identity.agentPubkey
    );

    assert.equal(
      agentAction
        .agentWalletCreation.d,
      false
    );

    assert.equal(
      signed.account,
      identity.accountPubkey
    );

    assert.equal(
      signed.signer,
      identity.accountPubkey
    );

    assert.equal(
      signed.nonce,
      nonce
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
      agentPubkey:
        identity.agentPubkey,
      signerPubkey:
        signed.signer,
      nonce:
        signed.nonce,
      actionType:
        "agentWalletCreation",
      deleteAuthorization:
        false,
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
      verificationRequired:
        true,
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
          `Bulk agent authorization returned HTTP ${response.status}.`
        );
      }

      persist(
        "accepted",
        {
          httpStatus:
            response.status,
          responseDigest,
          responseBytes:
            Buffer.byteLength(
              responseText,
              "utf8"
            ),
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

          agent:
            fingerprint(
              identity.agentPubkey
            ),

          httpStatus:
            response.status,

          requestAccepted:
            true,

          verificationRequired:
            true,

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
          agent:
            fingerprint(
              identity.agentPubkey
            ),
          lockPath,
        },
        "Bulk testnet agent authorization request was accepted. Account-state verification is still required."
      );
    } catch (error: unknown) {
      if (!finalStateWritten) {
        persist(
          "unknown",
          {
            networkError:
              normalizeError(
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
      `[AGENT AUTH SUBMIT ERROR] ${
        normalizeError(error)
      }`
    );

    process.exitCode = 1;
  }
);
