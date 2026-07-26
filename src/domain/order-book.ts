import { Decimal } from "decimal.js";
import { z } from "zod";

const decimalValueSchema = z
  .union([
    z.number().finite(),
    z.string().trim().min(1),
  ])
  .transform((value, context) => {
    try {
      const decimal = new Decimal(value);

      if (!decimal.isFinite()) {
        throw new Error("Decimal value is not finite.");
      }

      return decimal.toString();
    } catch {
      context.addIssue({
        code: "custom",
        message: "Expected a valid decimal value.",
      });

      return z.NEVER;
    }
  });

const bulkTimestampSchema = z
  .union([
    z.number().finite().positive(),
    z.string().trim().regex(/^\d+$/),
  ])
  .transform((value, context) => {
    const rawTimestamp =
      typeof value === "string"
        ? Number(value)
        : value;

    if (
      !Number.isFinite(rawTimestamp) ||
      rawTimestamp <= 0
    ) {
      context.addIssue({
        code: "custom",
        message: "Expected a valid positive timestamp.",
      });

      return z.NEVER;
    }

    let timestampMilliseconds: number;

    if (rawTimestamp >= 100_000_000_000_000_000) {
      // Nanoseconds -> milliseconds
      timestampMilliseconds = rawTimestamp / 1_000_000;
    } else if (rawTimestamp >= 100_000_000_000_000) {
      // Microseconds -> milliseconds
      timestampMilliseconds = rawTimestamp / 1_000;
    } else if (rawTimestamp >= 100_000_000_000) {
      // Already milliseconds
      timestampMilliseconds = rawTimestamp;
    } else {
      // Seconds -> milliseconds
      timestampMilliseconds = rawTimestamp * 1_000;
    }

    const normalizedTimestamp =
      Math.floor(timestampMilliseconds);

    if (!Number.isSafeInteger(normalizedTimestamp)) {
      context.addIssue({
        code: "custom",
        message: "Normalized timestamp is outside the safe integer range.",
      });

      return z.NEVER;
    }

    return normalizedTimestamp;
  });

export const bulkOrderBookLevelSchema = z.object({
  px: decimalValueSchema,
  sz: decimalValueSchema,
  n: z.number().int().nonnegative(),
});

export const bulkL2BookSchema = z.object({
  updateType: z.enum(["snapshot", "delta"]),
  symbol: z.string().min(1),

  levels: z.tuple([
    z.array(bulkOrderBookLevelSchema),
    z.array(bulkOrderBookLevelSchema),
  ]),

  timestamp: bulkTimestampSchema,
});

export type BulkL2Book = z.infer<
  typeof bulkL2BookSchema
>;

export type BulkOrderBookLevel = z.infer<
  typeof bulkOrderBookLevelSchema
>;
