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

function normalizeStringTimestamp(
  value: string
): number {
  const rawTimestamp = BigInt(value);

  if (rawTimestamp <= 0n) {
    throw new Error("Timestamp must be positive.");
  }

  let timestampMilliseconds: bigint;

  if (rawTimestamp >= 100_000_000_000_000_000n) {
    // Nanoseconds -> milliseconds
    timestampMilliseconds =
      rawTimestamp / 1_000_000n;
  } else if (
    rawTimestamp >= 100_000_000_000_000n
  ) {
    // Microseconds -> milliseconds
    timestampMilliseconds =
      rawTimestamp / 1_000n;
  } else if (
    rawTimestamp >= 100_000_000_000n
  ) {
    // Already milliseconds
    timestampMilliseconds = rawTimestamp;
  } else {
    // Seconds -> milliseconds
    timestampMilliseconds =
      rawTimestamp * 1_000n;
  }

  if (
    timestampMilliseconds >
    BigInt(Number.MAX_SAFE_INTEGER)
  ) {
    throw new Error(
      "Normalized timestamp is outside the safe integer range."
    );
  }

  return Number(timestampMilliseconds);
}

function normalizeNumberTimestamp(
  value: number
): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error("Timestamp must be positive.");
  }

  /*
   * Large JSON integers may already contain a very small
   * floating-point error. Math.round prevents a valid
   * millisecond timestamp from drifting down by 1 ms.
   */
  if (value >= 100_000_000_000_000_000) {
    // Nanoseconds -> milliseconds
    return Math.round(value / 1_000_000);
  }

  if (value >= 100_000_000_000_000) {
    // Microseconds -> milliseconds
    return Math.round(value / 1_000);
  }

  if (value >= 100_000_000_000) {
    // Already milliseconds
    return Math.round(value);
  }

  // Seconds -> milliseconds
  return Math.round(value * 1_000);
}

const bulkTimestampSchema = z
  .union([
    z.number().finite().positive(),
    z.string().trim().regex(/^\d+$/),
  ])
  .transform((value, context) => {
    try {
      const normalizedTimestamp =
        typeof value === "string"
          ? normalizeStringTimestamp(value)
          : normalizeNumberTimestamp(value);

      if (
        !Number.isSafeInteger(normalizedTimestamp) ||
        normalizedTimestamp <= 0
      ) {
        throw new Error(
          "Normalized timestamp is not a safe positive integer."
        );
      }

      return normalizedTimestamp;
    } catch {
      context.addIssue({
        code: "custom",
        message:
          "Expected a valid seconds, milliseconds, microseconds, or nanoseconds timestamp.",
      });

      return z.NEVER;
    }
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
