const knownOrderStatuses = [
  "resting",
  "working",
  "filled",
  "partiallyFilled",
  "cancelled",
  "cancelledRiskLimit",
  "cancelledSelfCrossing",
  "cancelledReduceOnly",
  "cancelledIOC",
  "rejectedCrossing",
  "rejectedDuplicate",
  "rejectedRiskLimit",
  "rejectedInvalid",
  "error",
] as const;

export type BulkKnownOrderStatus =
  typeof knownOrderStatuses[number];

export type BulkSingleOrderStatus = {
  responseType: string;
  status:
    | BulkKnownOrderStatus
    | "unknown";
  rawStatusKey: string;
  oid: string | null;
  reason: string | null;
};

const knownOrderStatusSet =
  new Set<string>(
    knownOrderStatuses
  );

function asRecord(
  value: unknown
): Record<string, unknown> | null {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    return null;
  }

  return value as Record<
    string,
    unknown
  >;
}

function scalarToString(
  value: unknown
): string | null {
  if (
    typeof value === "string" ||
    typeof value === "number"
  ) {
    return String(value);
  }

  return null;
}

function extractErrorMessage(
  root: Record<string, unknown>
): string {
  const response =
    asRecord(root.response);

  return (
    scalarToString(
      response?.message
    ) ??
    scalarToString(
      root.message
    ) ??
    "Bulk returned a top-level error response."
  );
}

export function parseBulkSingleOrderStatus(
  payload: unknown
): BulkSingleOrderStatus {
  const root =
    asRecord(payload);

  if (root === null) {
    throw new Error(
      "Bulk order response must be an object."
    );
  }

  const topLevelStatus =
    scalarToString(
      root.status
    );

  if (topLevelStatus !== "ok") {
    throw new Error(
      extractErrorMessage(root)
    );
  }

  const response =
    asRecord(
      root.response
    );

  if (response === null) {
    throw new Error(
      "Bulk order response is missing response."
    );
  }

  const responseType =
    scalarToString(
      response.type
    );

  if (responseType !== "order") {
    throw new Error(
      `Unexpected Bulk response type: ${
        responseType ?? "missing"
      }.`
    );
  }

  const data =
    asRecord(
      response.data
    );

  if (data === null) {
    throw new Error(
      "Bulk order response is missing response.data."
    );
  }

  const statuses =
    data.statuses;

  if (!Array.isArray(statuses)) {
    throw new Error(
      "Bulk order response statuses must be an array."
    );
  }

  if (statuses.length !== 1) {
    throw new Error(
      `Expected exactly one order status, received ${statuses.length}.`
    );
  }

  const statusRow =
    asRecord(
      statuses[0]
    );

  if (statusRow === null) {
    throw new Error(
      "Bulk order status row must be an object."
    );
  }

  const statusKeys =
    Object.keys(
      statusRow
    );

  if (statusKeys.length !== 1) {
    throw new Error(
      `Expected exactly one status key, received ${statusKeys.length}.`
    );
  }

  const rawStatusKey =
    statusKeys[0];

  if (rawStatusKey === undefined) {
    throw new Error(
      "Bulk order status key is missing."
    );
  }

  const statusDetails =
    asRecord(
      statusRow[
        rawStatusKey
      ]
    );

  const oid =
    statusDetails === null
      ? null
      : scalarToString(
          statusDetails.oid
        );

  const reason =
    statusDetails === null
      ? null
      : (
          scalarToString(
            statusDetails.reason
          ) ??
          scalarToString(
            statusDetails.message
          )
        );

  const status:
    | BulkKnownOrderStatus
    | "unknown" =
    knownOrderStatusSet.has(
      rawStatusKey
    )
      ? rawStatusKey as
          BulkKnownOrderStatus
      : "unknown";

  return {
    responseType,

    status,

    rawStatusKey,

    oid,

    reason,
  };
}

export function assertBulkOrderResting(
  payload: unknown,
  expectedOrderId: string
): BulkSingleOrderStatus {
  const result =
    parseBulkSingleOrderStatus(
      payload
    );

  if (result.status !== "resting") {
    throw new Error(
      [
        "Bulk order did not enter resting state.",
        `Received status: ${result.rawStatusKey}.`,
        result.reason === null
          ? null
          : `Reason: ${result.reason}.`,
      ]
        .filter(
          (
            entry
          ): entry is string =>
            entry !== null
        )
        .join(" ")
    );
  }

  if (
    result.oid !==
    expectedOrderId
  ) {
    throw new Error(
      [
        "Bulk resting order ID mismatch.",
        `Expected: ${expectedOrderId}.`,
        `Received: ${
          result.oid ??
          "missing"
        }.`,
      ].join(" ")
    );
  }

  return result;
}

export function assertBulkOrderCancelled(
  payload: unknown,
  expectedOrderId: string
): BulkSingleOrderStatus {
  const result =
    parseBulkSingleOrderStatus(
      payload
    );

  if (
    result.status !==
    "cancelled"
  ) {
    throw new Error(
      [
        "Bulk order was not cancelled.",
        `Received status: ${result.rawStatusKey}.`,
        result.reason === null
          ? null
          : `Reason: ${result.reason}.`,
      ]
        .filter(
          (
            entry
          ): entry is string =>
            entry !== null
        )
        .join(" ")
    );
  }

  if (
    result.oid !==
    expectedOrderId
  ) {
    throw new Error(
      [
        "Bulk cancelled order ID mismatch.",
        `Expected: ${expectedOrderId}.`,
        `Received: ${
          result.oid ??
          "missing"
        }.`,
      ].join(" ")
    );
  }

  return result;
}
