import {
  readFileSync,
} from "node:fs";

import {
  resolve,
} from "node:path";

import {
  NativeKeypair,
  validatePubkey,
} from "bulk-keychain";

import {
  z,
} from "zod";

import {
  unprotectSecret,
} from "../security/windows-dpapi-key-store.js";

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

function fingerprint(
  value: string
): string {
  return `${value.slice(0, 9)}...${value.slice(-9)}`;
}

function main(): void {
  const accountSecretPath =
    resolve(
      ".secrets",
      "bulk-testnet-account.dpapi"
    );

  const agentSecretPath =
    resolve(
      ".secrets",
      "bulk-testnet-agent.dpapi"
    );

  const identityPath =
    resolve(
      ".state",
      "bulk-testnet-identity.json"
    );

  const identity =
    identitySchema.parse(
      JSON.parse(
        readFileSync(
          identityPath,
          "utf8"
        )
      )
    );

  let accountSecret =
    unprotectSecret(
      accountSecretPath
    );

  let agentSecret =
    unprotectSecret(
      agentSecretPath
    );

  try {
    const accountKeypair =
      NativeKeypair.fromBase58(
        accountSecret
      );

    const agentKeypair =
      NativeKeypair.fromBase58(
        agentSecret
      );

    if (
      accountKeypair.pubkey !==
      identity.accountPubkey
    ) {
      throw new Error(
        "Encrypted account key does not match the saved identity."
      );
    }

    if (
      agentKeypair.pubkey !==
      identity.agentPubkey
    ) {
      throw new Error(
        "Encrypted agent key does not match the saved identity."
      );
    }

    if (
      !validatePubkey(
        identity.accountPubkey
      ) ||
      !validatePubkey(
        identity.agentPubkey
      )
    ) {
      throw new Error(
        "Saved Bulk public key is invalid."
      );
    }

    console.table([
      {
        environment:
          identity.environment,

        accountPubkey:
          fingerprint(
            identity.accountPubkey
          ),

        agentPubkey:
          fingerprint(
            identity.agentPubkey
          ),

        accountKeyVerified:
          true,

        agentKeyVerified:
          true,

        secretsEncryptedAtRest:
          true,

        apiSubmission:
          false,

        privateKeyPrinted:
          false,
      },
    ]);

    console.log(
      "Bulk testnet DPAPI keystore validation completed successfully."
    );
  } finally {
    accountSecret = "";
    agentSecret = "";
  }
}

try {
  main();
} catch (error: unknown) {
  const message =
    error instanceof Error
      ? error.message
      : "Unknown keystore validation error.";

  console.error(
    `[KEYSTORE CHECK ERROR] ${message}`
  );

  process.exitCode = 1;
}
