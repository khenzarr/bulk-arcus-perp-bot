import "dotenv/config";

import assert from "node:assert/strict";

import {
  NativeKeypair,
  NativeSigner,
  currentTimestamp,
  finalizePreparedTransaction,
  prepareAgentWalletAuth,
  prepareFaucetRequest,
  validatePubkey,
} from "bulk-keychain";

function fingerprint(value: string): string {
  if (value.length <= 18) {
    return value;
  }

  return `${value.slice(0, 9)}...${value.slice(-9)}`;
}

function assertSignature(value: string): void {
  assert.ok(
    value.length > 0,
    "Signature must not be empty."
  );

  assert.equal(
    /\s/.test(value),
    false,
    "Signature must not contain whitespace."
  );
}

function main(): void {
  if (
    process.env.BOT_MODE === "execute" ||
    process.env.ENABLE_TRADING?.toLowerCase() === "true"
  ) {
    throw new Error(
      "Offline signing smoke test refuses to run while trading is enabled."
    );
  }

  /*
   * These keypairs exist only inside this process.
   * No private-key material is printed or written to disk.
   */
  const accountKeypair =
    new NativeKeypair();

  const agentKeypair =
    new NativeKeypair();

  const accountSigner =
    new NativeSigner(accountKeypair);

  const accountPubkey =
    accountKeypair.pubkey;

  const agentPubkey =
    agentKeypair.pubkey;

  assert.equal(
    accountSigner.pubkey,
    accountPubkey,
    "Signer and account keypair public keys must match."
  );

  assert.equal(
    validatePubkey(accountPubkey),
    true,
    "Generated account public key must be valid."
  );

  assert.equal(
    validatePubkey(agentPubkey),
    true,
    "Generated agent public key must be valid."
  );

  assert.notEqual(
    accountPubkey,
    agentPubkey,
    "Account and agent keys must be different."
  );

  /*
   * Ed25519 signing is checked with a fixed local message.
   */
  const testMessage =
    Buffer.from(
      "bulk-offline-signing-smoke:v1",
      "utf8"
    );

  const firstSignature =
    accountSigner.signBytes(testMessage);

  const secondSignature =
    accountSigner.signBytes(testMessage);

  const differentSignature =
    accountSigner.signBytes(
      Buffer.from(
        "bulk-offline-signing-smoke:v2",
        "utf8"
      )
    );

  assertSignature(firstSignature);
  assertSignature(secondSignature);
  assertSignature(differentSignature);

  assert.equal(
    firstSignature,
    secondSignature,
    "The same key and message must produce the same Ed25519 signature."
  );

  assert.notEqual(
    firstSignature,
    differentSignature,
    "Different messages must not produce the same signature."
  );

  /*
   * Clone testing avoids exporting private-key bytes or
   * converting secret material to an immutable string.
   */
  const clonedKeypair =
    accountKeypair.cloneKeypair();

  const clonedSigner =
    new NativeSigner(clonedKeypair);

  assert.equal(
    clonedSigner.pubkey,
    accountPubkey,
    "Cloned keypair must preserve the public key."
  );

  assert.equal(
    clonedSigner.signBytes(testMessage),
    firstSignature,
    "Cloned keypair must produce the same signature."
  );

  const baseNonce =
    currentTimestamp();

  /*
   * Prepare a faucet transaction locally.
   * It is signed but never submitted.
   */
  const preparedFaucet =
    prepareFaucetRequest({
      account: accountPubkey,
      signer: accountPubkey,
      nonce: baseNonce,
    });

  assert.equal(
    preparedFaucet.account,
    accountPubkey
  );

  assert.equal(
    preparedFaucet.signer,
    accountPubkey
  );

  assert.equal(
    preparedFaucet.nonce,
    baseNonce
  );

  assert.ok(
    preparedFaucet.messageBytes.length > 0,
    "Prepared faucet message must contain bytes."
  );

  assert.ok(
    preparedFaucet.actions.length > 0,
    "Prepared faucet transaction must contain actions."
  );

  const externalFaucetSignature =
    accountSigner.signBytes(
      preparedFaucet.messageBytes
    );

  const externallyFinalizedFaucet =
    finalizePreparedTransaction(
      preparedFaucet,
      externalFaucetSignature
    );

  const internallyFinalizedFaucet =
    accountSigner.signPrepared(
      preparedFaucet
    );

  assertSignature(
    externallyFinalizedFaucet.signature
  );

  assert.equal(
    externallyFinalizedFaucet.signature,
    internallyFinalizedFaucet.signature,
    "External and NativeSigner faucet signatures must match."
  );

  assert.equal(
    externallyFinalizedFaucet.actions,
    internallyFinalizedFaucet.actions
  );

  assert.equal(
    externallyFinalizedFaucet.account,
    accountPubkey
  );

  assert.equal(
    externallyFinalizedFaucet.signer,
    accountPubkey
  );

  assert.equal(
    externallyFinalizedFaucet.nonce,
    baseNonce
  );

  /*
   * Prepare agent-wallet authorization locally.
   * The account signer authorizes the temporary agent.
   */
  const agentAuthNonce =
    baseNonce + 1;

  const preparedAgentAuth =
    prepareAgentWalletAuth(
      agentPubkey,
      false,
      {
        account: accountPubkey,
        signer: accountPubkey,
        nonce: agentAuthNonce,
      }
    );

  const preparedAgentSignature =
    accountSigner.signBytes(
      preparedAgentAuth.messageBytes
    );

  const externallyFinalizedAgentAuth =
    finalizePreparedTransaction(
      preparedAgentAuth,
      preparedAgentSignature
    );

  const internallyFinalizedAgentAuth =
    accountSigner.signPrepared(
      preparedAgentAuth
    );

  const directlySignedAgentAuth =
    accountSigner.signAgentWallet(
      agentPubkey,
      false,
      agentAuthNonce
    );

  assertSignature(
    externallyFinalizedAgentAuth.signature
  );

  assert.equal(
    externallyFinalizedAgentAuth.signature,
    internallyFinalizedAgentAuth.signature,
    "External and signPrepared agent authorization signatures must match."
  );

  assert.equal(
    internallyFinalizedAgentAuth.signature,
    directlySignedAgentAuth.signature,
    "Prepared and direct agent authorization signatures must match."
  );

  assert.equal(
    externallyFinalizedAgentAuth.account,
    accountPubkey
  );

  assert.equal(
    externallyFinalizedAgentAuth.signer,
    accountPubkey
  );

  assert.equal(
    externallyFinalizedAgentAuth.nonce,
    agentAuthNonce
  );

  console.table([
    {
      nodeVersion:
        process.version,

      accountPubkey:
        fingerprint(accountPubkey),

      agentPubkey:
        fingerprint(agentPubkey),

      publicKeysValid:
        true,

      deterministicSignature:
        firstSignature === secondSignature,

      faucetPrepared:
        true,

      faucetSigned:
        true,

      agentAuthorizationPrepared:
        true,

      agentAuthorizationSigned:
        true,

      faucetMessageBytes:
        preparedFaucet.messageBytes.length,

      agentAuthMessageBytes:
        preparedAgentAuth.messageBytes.length,

      apiSubmission:
        false,

      privateKeyPrinted:
        false,
    },
  ]);

  console.log(
    "Offline Bulk signing smoke test completed successfully. Temporary keys were not saved and no transaction was submitted."
  );
}

try {
  main();
} catch (error: unknown) {
  const message =
    error instanceof Error
      ? error.message
      : "Unknown offline signing error.";

  console.error(
    `[OFFLINE SIGNING ERROR] ${message}`
  );

  process.exitCode = 1;
}
