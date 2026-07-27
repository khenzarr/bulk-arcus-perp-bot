import {
  resolve,
} from "node:path";

import {
  loadEnvironment,
} from "../config/env.js";

import {
  assertDashboardRuntimeSafety,
  createDashboardServer,
} from "./dashboard-server.js";

async function main(): Promise<void> {
  const environment =
    loadEnvironment();

  assertDashboardRuntimeSafety({
    botMode:
      environment.BOT_MODE,

    tradingEnabled:
      environment.ENABLE_TRADING,
  });

  const portText =
    process.env
      .BULK_DASHBOARD_PORT ??
    "4310";

  const port =
    Number(portText);

  if (
    !Number.isInteger(
      port
    ) ||
    port < 1024 ||
    port > 65535
  ) {
    throw new Error(
      "BULK_DASHBOARD_PORT must be an integer between 1024 and 65535."
    );
  }

  const host =
    "127.0.0.1";

  const server =
    createDashboardServer({
      stateDirectory:
        resolve(
          ".state"
        ),

      botMode:
        environment.BOT_MODE,

      tradingEnabled:
        environment
          .ENABLE_TRADING,
    });

  server.on(
    "error",
    (
      error
    ) => {
      console.error(
        `[DASHBOARD SERVER ERROR] ${error.message}`
      );

      process.exitCode =
        1;
    }
  );

  server.listen(
    port,
    host,
    () => {
      console.log(
        [
          "BulkTrade local dashboard started.",
          `URL: http://${host}:${port}`,
          "Mode: read-only evidence viewer",
          "Execution controls: none",
          "Network order submission: unavailable",
        ].join(
          "\n"
        )
      );
    }
  );

  const shutdown =
    () => {
      console.log(
        "\nStopping local dashboard..."
      );

      server.close(
        () => {
          process.exitCode =
            0;
        }
      );
    };

  process.once(
    "SIGINT",
    shutdown
  );

  process.once(
    "SIGTERM",
    shutdown
  );
}

void main().catch(
  (
    error: unknown
  ) => {
    const message =
      error instanceof Error
        ? error.message
        : "Unknown dashboard startup error.";

    console.error(
      `[DASHBOARD ERROR] ${message}`
    );

    process.exitCode =
      1;
  }
);