import { loadEnvironment } from "./config/env.js";
import { createLogger } from "./telemetry/logger.js";

function main(): void {
  const environment = loadEnvironment();
  const logger = createLogger(environment);

  if (
    environment.BOT_MODE === "execute" &&
    environment.ENABLE_TRADING !== true
  ) {
    logger.fatal(
      "Execute mode is locked because ENABLE_TRADING is not true."
    );

    process.exitCode = 1;
    return;
  }

  logger.info(
    {
      appEnvironment: environment.APP_ENV,
      exchange: environment.EXCHANGE,
      botMode: environment.BOT_MODE,
      tradingEnabled: environment.ENABLE_TRADING,
      nodeVersion: process.version
    },
    "Configuration validated."
  );

  logger.info(
    "Local bootstrap completed. No wallet loaded, no exchange connection opened, and no order submitted."
  );
}

try {
  main();
} catch (error: unknown) {
  const message =
    error instanceof Error
      ? error.message
      : "Unknown startup error.";

  console.error(`[STARTUP ERROR] ${message}`);
  process.exitCode = 1;
}
