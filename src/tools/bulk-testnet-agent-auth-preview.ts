import "dotenv/config";

import assert from "node:assert/strict";

import {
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

const actionsSchema =
  z.array(
    z.unknown()
  ).length(1);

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

function containsExactString(
  value: unknown,
  target: string
): boolean {
  if (value === target) {
    return true;
  }

  if (Array.isArray(value)) {
    return value.some(
      (entry) =>
        containsExactString(
          entry,
          target
        )
    );
  }

  const record =
    asRecord(value);

  if (record === null) {
    return false;
  }

  return Object
    .values(record)
    .some(
      (entry) =>
        containsExactString(
          entry,
          target
        )
    );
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

function main(): void {
  const environment =
    loadEnvironment();

  const logger =
    createLogger(environment);

  if (
    environment.BOT_MODE === "execute" ||
    environment.ENABLE_TRADING
  ) {
    throw new Error(
      "Agent authorization preview refuses to run while trading is enabled."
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
    true,
    "Saved account public key is invalid."
  );

  assert.equal(
    validatePubkey(
      identity.agentPubkey
    ),
    true,
    "Saved agent public key is invalid."
  );

  assert.notEqual(
    identity.accountPubkey,
    identity.agentPubkey,
    "Account and agent public keys must be different."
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

    /*
     * false means authorize/add the agent.
     * true would remove the agent authorization.
     */
    const signed =
      signedTransactionSchema.parse(
        accountSigner.signAgentWallet(
          identity.agentPubkey,
          false,
          nonce
        )
      );

    assert.equal(
      signed.account,
      identity.accountPubkey,
      "Agent authorization account does not match the owner."
    );

    assert.equal(
      signed.signer,
      identity.accountPubkey,
      "Agent authorization must be signed by the account owner."
    );

    assert.equal(
      signed.nonce,
      nonce,
      "Signed nonce does not match the requested nonce."
    );

    assert.equal(
      /\s/.test(
        signed.signature
      ),
      false,
      "Signature contains unexpected whitespace."
    );

    const actions =
      actionsSchema.parse(
        JSON.parse(
          signed.actions
        )
      );

    assert.equal(
      containsExactString(
        actions,
        identity.agentPubkey
      ),
      true,
      "Agent authorization action does not contain the expected agent public key."
    );

    const actionJson =
      JSON.stringify(
        actions
      );

    const preview = {
      version: 1,

      environment:
        identity.environment,

      createdAt:
        new Date().toISOString(),

      endpoint:
        `${configuredBaseUrl}/order`,

      accountPubkey:
        identity.accountPubkey,

      signerPubkey:
        signed.signer,

      agentPubkey:
        identity.agentPubkey,

      nonce:
        signed.nonce,

      operation:
        "authorize-agent",

      deleteAuthorization:
        false,

      actions,

      actionBytes:
        Buffer.byteLength(
          actionJson,
          "utf8"
        ),

      signaturePresent:
        signed.signature.length > 0,

      signatureLength:
        signed.signature.length,

      networkSubmission:
        false,

      signaturePersisted:
        false,

      privateKeyPrinted:
        false,
    };

    const stateDirectory =
      resolve(".state");

    mkdirSync(
      stateDirectory,
      {
        recursive: true,
      }
    );

    const previewPath =
      resolve(
        stateDirectory,
        "bulk-testnet-agent-auth-preview.json"
      );

    writeFileSync(
      previewPath,
      `${
        JSON.stringify(
          preview,
          null,
          2
        )
      }\n`,
      "utf8"
    );

    console.table([
      {
        environment:
          preview.environment,

        endpoint:
          preview.endpoint,

        account:
          fingerprint(
            preview.accountPubkey
          ),

        agent:
          fingerprint(
            preview.agentPubkey
          ),

        ownerSigned:
          preview.signerPubkey ===
          preview.accountPubkey,

        agentFoundInAction:
          containsExactString(
            preview.actions,
            preview.agentPubkey
          ),

        operation:
          preview.operation,

        deleteAuthorization:
          preview
            .deleteAuthorization,

        actionBytes:
          preview.actionBytes,

        signaturePresent:
          preview.signaturePresent,

        signatureLength:
          preview.signatureLength,

        networkSubmission:
          preview.networkSubmission,

        signaturePersisted:
          preview
            .signaturePersisted,

        privateKeyPrinted:
          preview.privateKeyPrinted,
      },
    ]);

    logger.info(
      {
        endpoint:
          preview.endpoint,

        account:
          fingerprint(
            preview.accountPubkey
          ),

        agent:
          fingerprint(
            preview.agentPubkey
          ),

        nonce:
          preview.nonce,

        actionBytes:
          preview.actionBytes,

        previewPath,
      },
      "Bulk agent authorization payload validated locally. No HTTP request was submitted."
    );
  } finally {
    accountSecret = "";
  }
}

try {
  main();
} catch (error: unknown) {
  const message =
    error instanceof Error
      ? error.message
      : "Unknown agent authorization preview error.";

  console.error(
    `[AGENT AUTH PREVIEW ERROR] ${message}`
  );

  process.exitCode = 1;
}
