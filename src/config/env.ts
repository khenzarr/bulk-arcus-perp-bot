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
});

export type AppEnvironment = z.infer<typeof environmentSchema>;

export function loadEnvironment(): AppEnvironment {
  const result = environmentSchema.safeParse(process.env);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => {
        const field = issue.path.join(".") || "environment";
        return `${field}: ${issue.message}`;
      })
      .join("; ");

    throw new Error(`Environment validation failed: ${details}`);
  }

  return result.data;
}
