import { Decimal } from "decimal.js";
import { z } from "zod";

const decimalValueSchema = z
  .union([
    z.number().finite(),
    z.string().min(1),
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

export const bulkMarketSchema = z
  .object({
    symbol: z.string().min(1),
    baseAsset: z.string().min(1),
    quoteAsset: z.string().min(1),

    status: z.enum([
      "TRADING",
      "SUSPENDED",
      "CLOSED",
    ]),

    pricePrecision: z.number().int().nonnegative(),
    sizePrecision: z.number().int().nonnegative(),

    tickSize: decimalValueSchema,
    lotSize: decimalValueSchema,
    minNotional: decimalValueSchema,

    maxLeverage: z.number().int().positive(),

    orderTypes: z.array(z.string()),
    timeInForces: z.array(z.string()),
  })
  .passthrough();

export const bulkExchangeInfoSchema = z
  .array(bulkMarketSchema)
  .min(1);

export type BulkMarket = z.infer<typeof bulkMarketSchema>;

