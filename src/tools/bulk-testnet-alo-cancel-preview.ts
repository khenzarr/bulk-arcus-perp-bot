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
  prepareOrder,
  validateHash,
  validatePubkey,
  type OrderInput,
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

const identitySchema =
  z.object({
    version:
      z.literal(1),

    environment:
      z.literal(
        "bulk-testnet"
      ),

    createdAt:
      z.string().min(1),

    accountPubkey:
      z.string().min(1),

    agentPubkey:
      z.string().min(1),
  });

const agentVerificationSchema =
  z.object({
    topicConfirmed:
      z.literal(true),

    snapshotReceived:
      z.literal(true),

    agentAuthorized:
      z.literal(true),
  }).passthrough();

const orderPreviewSchema =
  z.object({
    version:
      z.literal(1),

    environment:
      z.literal(
        "bulk-testnet"
      ),

    symbol:
      z.literal("BTC-USD"),

    masterAccountPubkey:
      z.string().min(1),

    signerAgentPubkey:
      z.string().min(1),

    orderId:
      z.string().min(1),

    orderIdValid:
      z.literal(true),

    agentAuthorizationVerified:
      z.literal(true),

    networkSubmission:
      z.literal(false),

    signaturePersisted:
      z.literal(false),

    privateKeyPrinted:
      z.literal(false),

    signedPayloadPersisted:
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

    orderId:
      z.string()
        .min(1)
        .optional(),

    orderIds:
      z.array(
        z.string().min(1)
      ).optional(),
  });

function fingerprint(
  value: string
): string {
  return (
    `${value.slice(0, 9)}` +
    "..." +
    `${value.slice(-9)}`
  );
}

function findExactStringPaths(
  value: unknown,
  target: string,
  path = "$"
): string[] {
  if (value === target) {
    return [path];
  }

  if (Array.isArray(value)) {
    return value.flatMap(
      (entry, index) =>
        findExactStringPaths(
          entry,
          target,
          `${path}[${index}]`
        )
    );
  }

  if (
    typeof value !== "object" ||
    value === null
  ) {
    return [];
  }

  return Object
    .entries(
      value as Record<
        string,
        unknown
      >
    )
    .flatMap(
      ([key, entry]) =>
        findExactStringPaths(
          entry,
          target,
          `${path}.${key}`
        )
    );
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
      "Cancel preview refuses to run while trading is enabled."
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

  const agentVerification =
    agentVerificationSchema.parse(
      JSON.parse(
        readFileSync(
          resolve(
            ".state",
            "bulk-testnet-agent-auth-verify.json"
          ),
          "utf8"
        )
      )
    );

  const orderPreview =
    orderPreviewSchema.parse(
      JSON.parse(
        readFileSync(
          resolve(
            ".state",
            "bulk-testnet-alo-order-preview.json"
          ),
          "utf8"
        )
      )
    );

  assert.equal(
    agentVerification
      .agentAuthorized,
    true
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

  assert.equal(
    validateHash(
      orderPreview.orderId
    ),
    true,
    "Saved target order ID is invalid."
  );

  assert.equal(
    orderPreview
      .masterAccountPubkey,
    identity.accountPubkey,
    "Order preview master account does not match the saved identity."
  );

  assert.equal(
    orderPreview
      .signerAgentPubkey,
    identity.agentPubkey,
    "Order preview agent does not match the saved identity."
  );

  const cancelInput:
    OrderInput = {
      type:
        "cancel",

      symbol:
        "BTC-USD",

      orderId:
        orderPreview.orderId,
    };

  let agentSecret =
    unprotectSecret(
      resolve(
        ".secrets",
        "bulk-testnet-agent.dpapi"
      )
    );

  try {
    const agentKeypair =
      NativeKeypair.fromBase58(
        agentSecret
      );

    agentSecret = "";

    assert.equal(
      agentKeypair.pubkey,
      identity.agentPubkey,
      "Decrypted agent key does not match the saved identity."
    );

    const agentSigner =
      new NativeSigner(
        agentKeypair
      );

    const nonce =
      currentTimestamp();

    const prepared =
      prepareOrder(
        cancelInput,
        {
          account:
            identity.accountPubkey,

          signer:
            identity.agentPubkey,

          nonce,
        }
      );

    const signed =
      signedTransactionSchema.parse(
        agentSigner.signPrepared(
          prepared
        )
      );

    assert.equal(
      signed.account,
      identity.accountPubkey,
      "Cancel transaction account is not the master account."
    );

    assert.equal(
      signed.signer,
      identity.agentPubkey,
      "Cancel transaction signer is not the authorized agent."
    );

    assert.equal(
      signed.nonce,
      nonce,
      "Cancel nonce does not match the prepared nonce."
    );

    const canonicalActions =
      JSON.parse(
        signed.actions
      ) as unknown;

    assert.equal(
      Array.isArray(
        canonicalActions
      ),
      true,
      "Canonical cancel actions must be an array."
    );

    assert.equal(
      (
        canonicalActions as
          unknown[]
      ).length,
      1,
      "Canonical cancel action count must be exactly one."
    );

    const firstAction =
      (
        canonicalActions as
          unknown[]
      )[0];

    const firstActionKeys =
      typeof firstAction ===
        "object" &&
      firstAction !== null &&
      !Array.isArray(
        firstAction
      )
        ? Object.keys(
            firstAction
          ).sort()
        : [];

    const orderIdPaths =
      findExactStringPaths(
        canonicalActions,
        orderPreview.orderId
      );

    const symbolPaths =
      findExactStringPaths(
        canonicalActions,
        "BTC-USD"
      );

    assert.equal(
      orderIdPaths.length > 0,
      true,
      "Canonical cancel action does not contain the target order ID."
    );

    assert.equal(
      symbolPaths.length > 0,
      true,
      "Canonical cancel action does not contain BTC-USD."
    );

    const preview = {
      version: 1,

      environment:
        identity.environment,

      createdAt:
        new Date()
          .toISOString(),

      operation:
        "cancel-order",

      symbol:
        "BTC-USD",

      targetOrderId:
        orderPreview.orderId,

      masterAccountPubkey:
        identity.accountPubkey,

      signerAgentPubkey:
        identity.agentPubkey,

      nonce:
        signed.nonce,

      firstActionKeys,

      orderIdPaths,

      symbolPaths,

      canonicalActions,

      signaturePresent:
        signed.signature.length > 0,

      signatureLength:
        signed.signature.length,

      agentAuthorizationVerified:
        true,

      networkSubmission:
        false,

      readOnlyNetworkRequests:
        false,

      signaturePersisted:
        false,

      privateKeyPrinted:
        false,

      privateKeyPersisted:
        false,

      signedPayloadPersisted:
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
        "bulk-testnet-alo-cancel-preview.json"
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
        operation:
          preview.operation,

        symbol:
          preview.symbol,

        targetOrderId:
          fingerprint(
            preview.targetOrderId
          ),

        firstActionKeys:
          preview
            .firstActionKeys
            .join(", "),

        orderIdPaths:
          preview
            .orderIdPaths
            .join(", "),

        masterAccount:
          fingerprint(
            preview
              .masterAccountPubkey
          ),

        signerAgent:
          fingerprint(
            preview
              .signerAgentPubkey
          ),

        networkSubmission:
          preview
            .networkSubmission,

        signaturePersisted:
          preview
            .signaturePersisted,

        privateKeyPrinted:
          preview
            .privateKeyPrinted,
      },
    ]);

    console.log(
      "Bulk cancel transaction was agent-signed locally. No request was submitted."
    );
  } finally {
    agentSecret = "";
  }
}

void main().catch(
  (error: unknown) => {
    const message =
      error instanceof Error
        ? error.message
        : "Unknown cancel preview error.";

    console.error(
      `[CANCEL PREVIEW ERROR] ${message}`
    );

    process.exitCode = 1;
  }
);
