import "dotenv/config";

import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";

import {
  resolve,
} from "node:path";

import {
  NativeKeypair,
  validatePubkey,
} from "bulk-keychain";

import {
  protectSecret,
  unprotectSecret,
} from "../security/windows-dpapi-key-store.js";

interface BulkTestnetIdentity {
  version: 1;
  environment: "bulk-testnet";
  createdAt: string;
  accountPubkey: string;
  agentPubkey: string;
}

function fingerprint(
  value: string
): string {
  return `${value.slice(0, 9)}...${value.slice(-9)}`;
}

function main(): void {
  if (
    process.env.BOT_MODE === "execute" ||
    process.env.ENABLE_TRADING?.toLowerCase() === "true"
  ) {
    throw new Error(
      "Testnet keystore initialization refuses to run while trading is enabled."
    );
  }

  const secretDirectory =
    resolve(".secrets");

  const stateDirectory =
    resolve(".state");

  const accountSecretPath =
    resolve(
      secretDirectory,
      "bulk-testnet-account.dpapi"
    );

  const agentSecretPath =
    resolve(
      secretDirectory,
      "bulk-testnet-agent.dpapi"
    );

  const identityPath =
    resolve(
      stateDirectory,
      "bulk-testnet-identity.json"
    );

  const protectedPaths = [
    accountSecretPath,
    agentSecretPath,
    identityPath,
  ];

  const existingPaths =
    protectedPaths.filter(
      (path) => existsSync(path)
    );

  if (existingPaths.length > 0) {
    throw new Error(
      [
        "A Bulk testnet identity already exists.",
        "Existing files were not overwritten:",
        ...existingPaths,
      ].join("\n")
    );
  }

  mkdirSync(
    secretDirectory,
    {
      recursive: true,
    }
  );

  mkdirSync(
    stateDirectory,
    {
      recursive: true,
    }
  );

  const suffix =
    `.tmp-${process.pid}-${Date.now()}`;

  const temporaryAccountPath =
    `${accountSecretPath}${suffix}`;

  const temporaryAgentPath =
    `${agentSecretPath}${suffix}`;

  const temporaryIdentityPath =
    `${identityPath}${suffix}`;

  const temporaryPaths = [
    temporaryAccountPath,
    temporaryAgentPath,
    temporaryIdentityPath,
  ];

  const accountKeypair =
    new NativeKeypair();

  const agentKeypair =
    new NativeKeypair();

  const accountPubkey =
    accountKeypair.pubkey;

  const agentPubkey =
    agentKeypair.pubkey;

  if (
    !validatePubkey(accountPubkey) ||
    !validatePubkey(agentPubkey)
  ) {
    throw new Error(
      "Generated Bulk public keys are invalid."
    );
  }

  if (accountPubkey === agentPubkey) {
    throw new Error(
      "Account and agent public keys must be different."
    );
  }

  let accountSecret =
    accountKeypair.toBase58();

  let agentSecret =
    agentKeypair.toBase58();

  try {
    protectSecret(
      accountSecret,
      temporaryAccountPath
    );

    protectSecret(
      agentSecret,
      temporaryAgentPath
    );

    /*
     * Remove direct references as soon as the DPAPI
     * operations have completed.
     */
    accountSecret = "";
    agentSecret = "";

    let restoredAccountSecret =
      unprotectSecret(
        temporaryAccountPath
      );

    let restoredAgentSecret =
      unprotectSecret(
        temporaryAgentPath
      );

    const restoredAccount =
      NativeKeypair.fromBase58(
        restoredAccountSecret
      );

    const restoredAgent =
      NativeKeypair.fromBase58(
        restoredAgentSecret
      );

    restoredAccountSecret = "";
    restoredAgentSecret = "";

    if (
      restoredAccount.pubkey !==
      accountPubkey
    ) {
      throw new Error(
        "Restored account key does not match its public key."
      );
    }

    if (
      restoredAgent.pubkey !==
      agentPubkey
    ) {
      throw new Error(
        "Restored agent key does not match its public key."
      );
    }

    const identity: BulkTestnetIdentity = {
      version: 1,
      environment: "bulk-testnet",
      createdAt:
        new Date().toISOString(),
      accountPubkey,
      agentPubkey,
    };

    writeFileSync(
      temporaryIdentityPath,
      `${JSON.stringify(identity, null, 2)}\n`,
      {
        encoding: "utf8",
        flag: "wx",
      }
    );

    renameSync(
      temporaryAccountPath,
      accountSecretPath
    );

    renameSync(
      temporaryAgentPath,
      agentSecretPath
    );

    renameSync(
      temporaryIdentityPath,
      identityPath
    );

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

        accountSecretEncrypted:
          true,

        agentSecretEncrypted:
          true,

        roundTripVerified:
          true,

        apiSubmission:
          false,

        privateKeyPrinted:
          false,
      },
    ]);

    console.log(
      `Public identity saved to: ${identityPath}`
    );

    console.log(
      "Bulk testnet identity initialized. No network request was submitted."
    );
  } catch (error: unknown) {
    for (
      const temporaryPath
      of temporaryPaths
    ) {
      rmSync(
        temporaryPath,
        {
          force: true,
        }
      );
    }

    throw error;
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
      : "Unknown testnet keystore error.";

  console.error(
    `[TESTNET KEYSTORE ERROR] ${message}`
  );

  process.exitCode = 1;
}
