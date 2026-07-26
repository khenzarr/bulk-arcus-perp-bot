import { BulkHttpClient } from "./adapters/bulk/bulk-http-client.js";
import { loadEnvironment } from "./config/env.js";
import { createLogger } from "./telemetry/logger.js";

async function main(): Promise<void> {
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
      nodeVersion: process.version,
    },
    "Configuration validated."
  );

  if (environment.EXCHANGE !== "bulk") {
    logger.warn(
      "Arcus adapter is not enabled yet. Stopping safely."
    );

    return;
  }

  const bulkClient = new BulkHttpClient({
    baseUrl: environment.BULK_HTTP_BASE_URL,
    timeoutMs: environment.HTTP_TIMEOUT_MS,
  });

  logger.info(
    {
      endpoint: environment.BULK_HTTP_BASE_URL,
    },
    "Loading public Bulk exchange information."
  );

  const markets = await bulkClient.getExchangeInfo();

  const tradingMarkets = markets.filter(
    (market) => market.status === "TRADING"
  );

  logger.info(
    {
      totalMarkets: markets.length,
      tradingMarkets: tradingMarkets.length,
      suspendedMarkets: markets.filter(
        (market) => market.status === "SUSPENDED"
      ).length,
      closedMarkets: markets.filter(
        (market) => market.status === "CLOSED"
      ).length,
    },
    "Bulk exchange information validated."
  );

  console.table(
    markets.map((market) => ({
      symbol: market.symbol,
      status: market.status,
      tickSize: market.tickSize,
      lotSize: market.lotSize,
      minNotional: market.minNotional,
      maxLeverage: market.maxLeverage,
    }))
  );

  logger.info(
    "Read-only REST check completed. No wallet loaded and no order submitted."
  );
}

void main().catch((error: unknown) => {
  const message =
    error instanceof Error
      ? error.message
      : "Unknown startup error.";

  console.error(`[STARTUP ERROR] ${message}`);
  process.exitCode = 1;
});
