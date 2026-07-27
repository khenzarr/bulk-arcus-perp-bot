import {
  existsSync,
} from "node:fs";

import {
  resolve,
} from "node:path";

import {
  z,
} from "zod";

import {
  loadEnvironment,
} from "../config/env.js";

import {
  BulkLiveDashboardPoller,
} from "./bulk-live-dashboard.js";

import {
  assertDashboardRuntimeSafety,
  createDashboardServer,
} from "./dashboard-server.js";

const dashboardSettingsSchema =
  z.object({
    BULK_DASHBOARD_PORT:
      z.coerce
        .number()
        .int()
        .min(1024)
        .max(65535)
        .default(4310),

    BULK_DASHBOARD_POLL_INTERVAL_MS:
      z.coerce
        .number()
        .int()
        .min(2000)
        .max(60000)
        .default(5000),
  });

async function main(): Promise<void> {
  const environment =
    loadEnvironment();

  const settings =
    dashboardSettingsSchema.parse(
      process.env
    );

  assertDashboardRuntimeSafety({
    botMode:
      environment.BOT_MODE,

    tradingEnabled:
      environment.ENABLE_TRADING,
  });

  if (
    environment.EXCHANGE !==
    "bulk"
  ) {
    throw new Error(
      "Dashboard V1.1 supports the Bulk adapter only."
    );
  }

  const stateDirectory =
    resolve(
      ".state"
    );

  const killSwitchPath =
    resolve(
      stateDirectory,
      "BULK_KILL_SWITCH"
    );

  if (
    !existsSync(
      killSwitchPath
    )
  ) {
    throw new Error(
      "Dashboard V1.1 requires BULK_KILL_SWITCH to remain active."
    );
  }

  const host =
    "127.0.0.1";

  const poller =
    new BulkLiveDashboardPoller({
      baseUrl:
        environment
          .BULK_HTTP_BASE_URL,

      timeoutMs:
        environment
          .HTTP_TIMEOUT_MS,

      symbol:
        environment
          .BULK_MARKET,

      l2Levels:
        environment
          .BULK_L2_LEVELS,

      stateDirectory,

      pollIntervalMs:
        settings
          .BULK_DASHBOARD_POLL_INTERVAL_MS,
    });

  const server =
    createDashboardServer({
      stateDirectory,

      botMode:
        environment.BOT_MODE,

      tradingEnabled:
        environment
          .ENABLE_TRADING,

      getLiveState:
        () =>
          poller.getState(),
    });

  server.on(
    "error",
    (
      error
    ) => {
      poller.stop();

      console.error(
        `[DASHBOARD SERVER ERROR] ${error.message}`
      );

      process.exitCode =
        1;
    }
  );

  poller.start();

  server.listen(
    settings
      .BULK_DASHBOARD_PORT,
    host,
    () => {
      console.log(
        [
          "BulkTrade local dashboard V1.1 started.",
          `URL: http://${host}:${settings.BULK_DASHBOARD_PORT}`,
          `Live read-only poll interval: ${settings.BULK_DASHBOARD_POLL_INTERVAL_MS} ms`,
          "Account query: unsigned read-only fullAccount/openOrders",
          "Execution controls: none",
          "Signing and order submission: unavailable",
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

      poller.stop();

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