import {
  describe,
  expect,
  it,
} from "vitest";

import {
  assertBulkOrderCancelled,
  assertBulkOrderResting,
  parseBulkSingleOrderStatus,
} from "../src/adapters/bulk/bulk-order-response.js";

const ORDER_ID =
  "AjpyoFr73Hytbcb5HEpDnwnyJYqaF6W5ifZv2t5Yr2pf";

function responseWithStatus(
  status: Record<
    string,
    unknown
  >
): unknown {
  return {
    status:
      "ok",

    response: {
      type:
        "order",

      data: {
        statuses: [
          status,
        ],
      },
    },
  };
}

describe(
  "Bulk order response parser",
  () => {
    it(
      "accepts an exact resting order",
      () => {
        const payload =
          responseWithStatus({
            resting: {
              oid:
                ORDER_ID,
            },
          });

        const result =
          assertBulkOrderResting(
            payload,
            ORDER_ID
          );

        expect(
          result.status
        ).toBe(
          "resting"
        );

        expect(
          result.oid
        ).toBe(
          ORDER_ID
        );
      }
    );

    it(
      "rejects a resting order ID mismatch",
      () => {
        const payload =
          responseWithStatus({
            resting: {
              oid:
                "different-order-id",
            },
          });

        expect(
          () =>
            assertBulkOrderResting(
              payload,
              ORDER_ID
            )
        ).toThrow(
          "Bulk resting order ID mismatch"
        );
      }
    );

    it(
      "does not accept rejectedCrossing as resting",
      () => {
        const payload =
          responseWithStatus({
            rejectedCrossing: {
              oid:
                ORDER_ID,
            },
          });

        expect(
          () =>
            assertBulkOrderResting(
              payload,
              ORDER_ID
            )
        ).toThrow(
          "Received status: rejectedCrossing"
        );
      }
    );

    it(
      "accepts an exact cancelled order",
      () => {
        const payload =
          responseWithStatus({
            cancelled: {
              oid:
                ORDER_ID,
            },
          });

        const result =
          assertBulkOrderCancelled(
            payload,
            ORDER_ID
          );

        expect(
          result.status
        ).toBe(
          "cancelled"
        );

        expect(
          result.oid
        ).toBe(
          ORDER_ID
        );
      }
    );

    it(
      "rejects a cancelled order ID mismatch",
      () => {
        const payload =
          responseWithStatus({
            cancelled: {
              oid:
                "different-order-id",
            },
          });

        expect(
          () =>
            assertBulkOrderCancelled(
              payload,
              ORDER_ID
            )
        ).toThrow(
          "Bulk cancelled order ID mismatch"
        );
      }
    );

    it(
      "preserves an unknown status without treating it as success",
      () => {
        const payload =
          responseWithStatus({
            futureStatus: {
              oid:
                ORDER_ID,

              reason:
                "new protocol state",
            },
          });

        const result =
          parseBulkSingleOrderStatus(
            payload
          );

        expect(
          result.status
        ).toBe(
          "unknown"
        );

        expect(
          result.rawStatusKey
        ).toBe(
          "futureStatus"
        );

        expect(
          result.reason
        ).toBe(
          "new protocol state"
        );
      }
    );

    it(
      "rejects a top-level Bulk error",
      () => {
        const payload = {
          status:
            "error",

          response: {
            message:
              "request rejected",
          },
        };

        expect(
          () =>
            parseBulkSingleOrderStatus(
              payload
            )
        ).toThrow(
          "request rejected"
        );
      }
    );

    it(
      "rejects multiple statuses for a single-order operation",
      () => {
        const payload = {
          status:
            "ok",

          response: {
            type:
              "order",

            data: {
              statuses: [
                {
                  resting: {
                    oid:
                      ORDER_ID,
                  },
                },
                {
                  cancelled: {
                    oid:
                      ORDER_ID,
                  },
                },
              ],
            },
          },
        };

        expect(
          () =>
            parseBulkSingleOrderStatus(
              payload
            )
        ).toThrow(
          "Expected exactly one order status"
        );
      }
    );
  }
);
