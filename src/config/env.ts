import "dotenv/config";

import { z } from "zod";

const booleanFromString = z
  .enum(["true", "false"])
  .default("false")
  .transform((value) => value === "true");

const environmentSchema = z.object({
  APP_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),

  BOT_MODE: z
    .enum(["read-only", "shadow", "execute"])
    .default("read-only"),

  EXCHANGE: z
    .enum(["bulk", "arcus"])
    .default("bulk"),

  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace"])
    .default("info"),

  ENABLE_TRADING: booleanFromString,

  BULK_HTTP_BASE_URL: z
    .url()
    .default("https://exchange-api.bulk.trade/api/v1"),

  HTTP_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(1000)
    .max(30000)
    .default(10000),

  BULK_MARKET: z
    .string()
    .trim()
    .min(3)
    .default("BTC-USD"),

  BULK_TESTNET_PREVIEW_SIDE: z
    .enum(["BUY", "SELL"])
    .default("BUY"),

  BULK_L2_LEVELS: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .default(10),

  BULK_WS_URL: z
    .url()
    .refine(
      (value) =>
        value.startsWith("wss://") ||
        value.startsWith("ws://"),
      {
        message:
          "BULK_WS_URL must use the ws:// or wss:// protocol.",
      }
    )
    .default("wss://exchange-ws1.bulk.trade"),

  BULK_WS_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(3000)
    .max(60000)
    .default(10000),
});

export type AppEnvironment = z.infer<
  typeof environmentSchema
>;

export function loadEnvironment(): AppEnvironment {
  const result = environmentSchema.safeParse(process.env);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => {
        const field =
          issue.path.join(".") || "environment";

        return `${field}: ${issue.message}`;
      })
      .join("; ");

    throw new Error(
      `Environment validation failed: ${details}`
    );
  }

  return result.data;
}
