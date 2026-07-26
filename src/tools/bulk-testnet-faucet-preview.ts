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

  orderId:
    z.string()
      .min(1)
      .optional(),

  orderIds:
    z.array(
      z.string().min(1)
    ).optional(),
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
      "Faucet preview refuses to run while trading is enabled."
    );
  }

  const expectedBaseUrl =
    "https://exchange-api.bulk.trade/api/v1";

  const configuredBaseUrl =
    environment
      .BULK_HTTP_BASE_URL
      .replace(/\/+$/, "");

  if (
    configuredBaseUrl !==
    expectedBaseUrl
  ) {
    throw new Error(
      [
        "Unexpected Bulk HTTP endpoint.",
        `Expected: ${expectedBaseUrl}`,
        `Received: ${configuredBaseUrl}`,
      ].join("\n")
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

    /*
     * Remove the plaintext string reference immediately
     * after the keypair has been reconstructed.
     */
    accountSecret = "";

    assert.equal(
      accountKeypair.pubkey,
      identity.accountPubkey,
      "Decrypted account key does not match the saved identity."
    );

    const accountSigner =
      new NativeSigner(
        accountKeypair
      );

    assert.equal(
      accountSigner.pubkey,
      identity.accountPubkey,
      "Signer public key does not match the account."
    );

    const nonce =
      currentTimestamp();

    const signed =
      signedTransactionSchema.parse(
        accountSigner.signFaucet(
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

    const faucetRecipient =
      faucetAction.faucet.u;

    assert.equal(
      signed.nonce,
      nonce,
      "Signed nonce does not match the requested nonce."
    );

    assert.equal(
      signed.account,
      identity.accountPubkey,
      "Signed transaction account does not match the identity."
    );

    assert.equal(
      signed.signer,
      identity.accountPubkey,
      "Faucet must initially be signed by the account owner."
    );

    assert.equal(
      faucetRecipient,
      identity.accountPubkey,
      "Faucet recipient does not match the account."
    );

    assert.equal(
      /\s/.test(
        signed.signature
      ),
      false,
      "Signature contains unexpected whitespace."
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

    const payloadBytes =
      Buffer.byteLength(
        JSON.stringify(
          requestEnvelope
        ),
        "utf8"
      );

    const endpoint =
      `${configuredBaseUrl}/order`;

    const preview = {
      version: 1,
      environment:
        identity.environment,
      createdAt:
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
      recipient:
        faucetRecipient,
      signaturePresent:
        signed.signature.length > 0,
      signatureLength:
        signed.signature.length,
      payloadBytes,
      networkSubmission:
        false,
      privateKeyPrinted:
        false,
      signedPayloadPersisted:
        false,
    };

    mkdirSync(
      resolve(".state"),
      {
        recursive: true,
      }
    );

    writeFileSync(
      resolve(
        ".state",
        "bulk-testnet-faucet-preview.json"
      ),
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

        signerMatchesAccount:
          preview.signerPubkey ===
          preview.accountPubkey,

        actionType:
          preview.actionType,

        recipientMatches:
          preview.recipient ===
          preview.accountPubkey,

        nonce:
          preview.nonce,

        signaturePresent:
          preview.signaturePresent,

        signatureLength:
          preview.signatureLength,

        payloadBytes:
          preview.payloadBytes,

        networkSubmission:
          preview.networkSubmission,

        privateKeyPrinted:
          preview.privateKeyPrinted,

        signedPayloadPersisted:
          preview
            .signedPayloadPersisted,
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

        nonce:
          preview.nonce,

        actionType:
          preview.actionType,

        signaturePresent:
          preview.signaturePresent,

        payloadBytes:
          preview.payloadBytes,

        previewPath:
          resolve(
            ".state",
            "bulk-testnet-faucet-preview.json"
          ),
      },
      "Bulk testnet faucet payload validated locally. No HTTP request was submitted."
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
      : "Unknown faucet preview error.";

  console.error(
    `[FAUCET PREVIEW ERROR] ${message}`
  );

  process.exitCode = 1;
}

