import {
  readFile,
  writeFile,
} from "node:fs/promises";

import { resolve } from "node:path";

const declarationPath = resolve(
  "node_modules",
  "bulk-keychain",
  "index.d.ts"
);

const replacements = [
  {
    original:
      "prepareAgentWalletAuth(agentPubkey: string, delete: boolean, options: PrepareOptions)",
    patched:
      "prepareAgentWalletAuth(agentPubkey: string, deleteAgent: boolean, options: PrepareOptions)",
  },
  {
    original:
      "signAgentWallet(agentPubkey: string, delete: boolean, nonce?: number | undefined | null)",
    patched:
      "signAgentWallet(agentPubkey: string, deleteAgent: boolean, nonce?: number | undefined | null)",
  },
];

async function main() {
  let source = await readFile(
    declarationPath,
    "utf8"
  );

  let changed = false;

  for (const replacement of replacements) {
    if (
      source.includes(
        replacement.original
      )
    ) {
      source = source.replace(
        replacement.original,
        replacement.patched
      );

      changed = true;
      continue;
    }

    if (
      source.includes(
        replacement.patched
      )
    ) {
      continue;
    }

    throw new Error(
      `Expected bulk-keychain declaration was not found: ${replacement.original}`
    );
  }

  if (changed) {
    await writeFile(
      declarationPath,
      source,
      "utf8"
    );

    console.log(
      "bulk-keychain TypeScript declarations patched."
    );

    return;
  }

  console.log(
    "bulk-keychain TypeScript declarations already patched."
  );
}

main().catch((error) => {
  console.error(
    `[BULK TYPE PATCH ERROR] ${error.message}`
  );

  process.exitCode = 1;
});
