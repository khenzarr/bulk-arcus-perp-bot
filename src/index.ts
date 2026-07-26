import { BulkHttpClient } from "./adapters/bulk/bulk-http-client.js";
import { loadEnvironment } from "./config/env.js";
import { summarizeOrderBook } from "./market-data/order-book-summary.js";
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

  const markets = await bulkClient.getExchangeInfo();

  const selectedMarket = markets.find(
    (market) => market.symbol === environment.BULK_MARKET
  );

  if (selectedMarket === undefined) {
    throw new Error(
      `Configured market ${environment.BULK_MARKET} was not found on Bulk.`
    );
  }

  if (selectedMarket.status !== "TRADING") {
    throw new Error(
      `Configured market ${selectedMarket.symbol} is not trading.`
    );
  }

  logger.info(
    {
      totalMarkets: markets.length,
      selectedMarket: selectedMarket.symbol,
      tickSize: selectedMarket.tickSize,
      lotSize: selectedMarket.lotSize,
      minNotional: selectedMarket.minNotional,
      maxLeverage: selectedMarket.maxLeverage,
    },
    "Bulk market configuration validated."
  );

  const orderBook = await bulkClient.getL2Book({
    symbol: selectedMarket.symbol,
    levels: environment.BULK_L2_LEVELS,
  });

  const summary = summarizeOrderBook(orderBook);

  console.table([summary]);

  logger.info(
    {
      symbol: summary.symbol,
      bestBid: summary.bestBid,
      bestAsk: summary.bestAsk,
      midPrice: summary.midPrice,
      spread: summary.spread,
      spreadBps: summary.spreadBps,
      snapshotAgeMs: summary.snapshotAgeMs,
    },
    "Bulk L2 order book snapshot validated."
  );

  logger.info(
    "Read-only market data check completed. No wallet loaded and no order submitted."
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
