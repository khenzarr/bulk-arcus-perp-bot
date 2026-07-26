import {
  existsSync,
} from "node:fs";

import {
  resolve,
} from "node:path";

import {
  spawnSync,
} from "node:child_process";

function requireWindows(): void {
  if (process.platform !== "win32") {
    throw new Error(
      "Windows DPAPI key store can only run on Windows."
    );
  }
}

function runPowerShell(
  scriptName: string,
  arguments_: string[],
  input?: string
): string {
  requireWindows();

  const scriptPath = resolve(
    "scripts",
    scriptName
  );

  if (!existsSync(scriptPath)) {
    throw new Error(
      `PowerShell security script was not found: ${scriptPath}`
    );
  }

  const result = spawnSync(
    "pwsh.exe",
    [
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      scriptPath,
      ...arguments_,
    ],
    {
      input,
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 1024 * 1024,
      timeout: 15_000,
      killSignal: "SIGTERM",
    }
  );

  if (result.error !== undefined) {
    throw result.error;
  }

  if (result.status !== 0) {
    const errorMessage =
      result.stderr.trim() ||
      result.stdout.trim() ||
      `PowerShell exited with status ${result.status}.`;

    throw new Error(errorMessage);
  }

  return result.stdout;
}

export function protectSecret(
  secret: string,
  outputPath: string
): void {
  if (secret.length === 0) {
    throw new Error(
      "Cannot protect an empty secret."
    );
  }

  const absoluteOutputPath =
    resolve(outputPath);

  runPowerShell(
    "protect-secret.ps1",
    [
      "-OutputPath",
      absoluteOutputPath,
    ],
    secret
  );
}

export function unprotectSecret(
  inputPath: string
): string {
  const absoluteInputPath =
    resolve(inputPath);

  if (!existsSync(absoluteInputPath)) {
    throw new Error(
      `Encrypted secret file was not found: ${absoluteInputPath}`
    );
  }

  const secret = runPowerShell(
    "unprotect-secret.ps1",
    [
      "-InputPath",
      absoluteInputPath,
    ]
  );

  if (secret.length === 0) {
    throw new Error(
      "DPAPI returned an empty secret."
    );
  }

  return secret;
}


