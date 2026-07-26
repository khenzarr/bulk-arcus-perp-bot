import { z } from "zod";

import {
  bulkL2BookSchema,
} from "../../domain/order-book.js";

export const bulkSubscriptionResponseSchema =
  z.object({
    type: z.literal("subscriptionResponse"),
    topics: z.array(z.string().min(1)).min(1),
  });

export const bulkL2SnapshotMessageSchema =
  z.object({
    type: z.literal("l2Snapshot"),

    data: z.object({
      book: bulkL2BookSchema,
    }),

    topic: z.string().min(1),
  });

export const bulkL2DeltaMessageSchema =
  z.object({
    type: z.literal("l2Delta"),

    data: z.object({
      book: bulkL2BookSchema,
    }),

    topic: z.string().min(1),
  });

export type BulkSubscriptionResponse = z.infer<
  typeof bulkSubscriptionResponseSchema
>;

export type BulkL2SnapshotMessage = z.infer<
  typeof bulkL2SnapshotMessageSchema
>;

export type BulkL2DeltaMessage = z.infer<
  typeof bulkL2DeltaMessageSchema
>;
