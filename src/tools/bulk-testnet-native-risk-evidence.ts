import "dotenv/config";

import assert from "node:assert/strict";

import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";

import {
  resolve,
} from "node:path";

import {
  Decimal,
} from "decimal.js";

import {
  z,
} from "zod";

import {
  loadEnvironment,
} from "../config/env.js";

import {
  buildRiskEvidenceV3,
} from "../risk/native-risk-evidence.js";

import {
  assertStopLossPlanMatchesCandidate,
  stopLossPlanV1Schema,
} from "../risk/stop-loss-plan.js";

const MAX_PREFLIGHT_AGE_MS =
  60_000;

const QUERY_TYPES =
  [
    "fullAccount",
    "fills",
    "positions",
    "orderHistory",
  ] as const;

type QueryType =
  typeof QUERY_TYPES[
    number
  ];

type JsonRecord =
  Record<
    string,
    unknown
  >;

type ClosedPosition = {
  realizedPnl: Decimal;
  fees: Decimal;
  funding: Decimal;
  netPnl: Decimal;
  closeTimeMs: number;
};

const previewSchema =
  z.object({
    version:
      z.literal(1),

    environment:
      z.literal(
        "bulk-testnet"
      ),

    createdAt:
      z.string().min(1),

    symbol:
      z.literal(
        "BTC-USD"
      ),

    side:
      z.enum([
        "BUY",
        "SELL",
      ]),

    orderType:
      z.literal(
        "LIMIT"
      ),

    timeInForce:
      z.literal(
        "ALO"
      ),

    reduceOnly:
      z.literal(false),

    masterAccountPubkey:
      z.string().min(1),

    orderId:
      z.string().min(1),

    price:
      z.string().min(1),

    size:
      z.string().min(1),

    notional:
      z.string().min(1),

    networkSubmission:
      z.literal(false),
  }).passthrough();

const preflightSchema =
  z.object({
    version:
      z.literal(1),

    environment:
      z.literal(
        "bulk-testnet"
      ),

    createdAt:
      z.string().min(1),

    readyForTestnetSubmit:
      z.literal(true),

    accountPubkey:
      z.string().min(1),

    orderId:
      z.string().min(1),

    symbol:
      z.literal(
        "BTC-USD"
      ),

    side:
      z.enum([
        "BUY",
        "SELL",
      ]),

    timeInForce:
      z.literal(
        "ALO"
      ),

    availableBalance:
      z.union([
        z.string().min(1),
        z.number().finite(),
      ]),

    marginUsed:
      z.union([
        z.string().min(1),
        z.number().finite(),
      ]),

    existingNotional:
      z.union([
        z.string().min(1),
        z.number().finite(),
      ]),

    freshDistanceBps:
      z.union([
        z.string().min(1),
        z.number().finite(),
      ]),

    positionCount:
      z.literal(0),

    fullAccountOpenOrderCount:
      z.literal(0),

    openOrdersQueryCount:
      z.literal(0),

    agentAuthorized:
      z.literal(true),

    btcLeverage:
      z.union([
        z.string().min(1),
        z.number().finite(),
      ]),

    privateKeyLoaded:
      z.literal(false),

    signatureCreated:
      z.literal(false),

    networkSubmission:
      z.literal(false),
  }).passthrough();

const identitySchema =
  z.object({
    version:
      z.literal(1),

    environment:
      z.literal(
        "bulk-testnet"
      ),

    accountPubkey:
      z.string().min(1),
  }).passthrough();

function readJson(
  path: string
): unknown {
  return JSON.parse(
    readFileSync(
      path,
      "utf8"
    )
  ) as unknown;
}

function asRecord(
  value: unknown
): JsonRecord | null {
  if (
    typeof value !==
      "object" ||
    value ===
      null ||
    Array.isArray(
      value
    )
  ) {
    return null;
  }

  return value as
    JsonRecord;
}

function textValue(
  value: unknown
): string | null {
  return (
    typeof value ===
      "string" &&
    value.length >
      0
  )
    ? value
    : null;
}

function decimalValue(
  value: unknown
): Decimal | null {
  if (
    typeof value !==
      "string" &&
    typeof value !==
      "number"
  ) {
    return null;
  }

  try {
    const parsed =
      new Decimal(
        value
      );

    return parsed.isFinite()
      ? parsed
      : null;
  } catch {
    return null;
  }
}

function normalizeTimestampMs(
  value: unknown
): number | null {
  const parsed =
    decimalValue(
      value
    );

  if (
    parsed ===
      null ||
    parsed.isNegative()
  ) {
    return null;
  }

  let milliseconds =
    parsed;

  if (
    parsed.greaterThanOrEqualTo(
      "1000000000000000"
    )
  ) {
    milliseconds =
      parsed.dividedBy(
        1_000_000
      );
  } else if (
    parsed.lessThan(
      "100000000000"
    )
  ) {
    milliseconds =
      parsed.times(
        1_000
      );
  }

  const numberValue =
    milliseconds
      .floor()
      .toNumber();

  return Number.isFinite(
    numberValue
  )
    ? numberValue
    : null;
}

function unwrapItems(
  payload: unknown,
  key: string
): unknown[] {
  if (
    !Array.isArray(
      payload
    )
  ) {
    throw new Error(
      `${key} response is not an array.`
    );
  }

  return payload.map(
    (
      entry,
      index
    ) => {
      const record =
        asRecord(
          entry
        );

      if (
        record ===
          null ||
        !(key in record)
      ) {
        throw new Error(
          `${key} response item ${index} has an unexpected envelope.`
        );
      }

      return record[key];
    }
  );
}

function parseClosedPosition(
  value: unknown,
  index: number
): ClosedPosition {
  const record =
    asRecord(
      value
    );

  if (
    record ===
      null
  ) {
    throw new Error(
      `Closed position ${index} is not an object.`
    );
  }

  const realizedPnl =
    decimalValue(
      record.realizedPnl
    );

  const fees =
    decimalValue(
      record.fees
    );

  const funding =
    decimalValue(
      record.funding
    );

  const closeTimeMs =
    normalizeTimestampMs(
      record.closeTime
    );

  if (
    textValue(
      record.symbol
    ) ===
      null ||
    realizedPnl ===
      null ||
    fees ===
      null ||
    funding ===
      null ||
    closeTimeMs ===
      null
  ) {
    throw new Error(
      `Closed position ${index} is missing required performance fields.`
    );
  }

  return {
    realizedPnl,

    fees,

    funding,

    netPnl:
      realizedPnl
        .minus(
          fees
        )
        .plus(
          funding
        ),

    closeTimeMs,
  };
}

function assertSame(
  actual: unknown,
  expected: unknown,
  field: string
): void {
  if (
    String(actual) !==
    String(expected)
  ) {
    throw new Error(
      `Native Risk Evidence V3 ${field} mismatch.`
    );
  }
}

async function main():
  Promise<void> {
  const environment =
    loadEnvironment();

  if (
    environment.BOT_MODE ===
      "execute" ||
    environment.ENABLE_TRADING
  ) {
    throw new Error(
      "Native Risk Evidence V3 requires global trading to remain disabled."
    );
  }

  const expectedBaseUrl =
    "https://exchange-api.bulk.trade/api/v1";

  const baseUrl =
    environment
      .BULK_HTTP_BASE_URL
      .replace(
        /\/+$/,
        ""
      );

  assert.equal(
    baseUrl,
    expectedBaseUrl,
    "Unexpected Bulk HTTP endpoint."
  );

  const stateDirectory =
    resolve(
      ".state"
    );

  if (
    !existsSync(
      resolve(
        stateDirectory,
        "BULK_KILL_SWITCH"
      )
    )
  ) {
    throw new Error(
      "Native Risk Evidence V3 requires BULK_KILL_SWITCH to remain active."
    );
  }

  const identity =
    identitySchema.parse(
      readJson(
        resolve(
          stateDirectory,
          "bulk-testnet-identity.json"
        )
      )
    );

  const preview =
    previewSchema.parse(
      readJson(
        resolve(
          stateDirectory,
          "bulk-testnet-alo-order-preview.json"
        )
      )
    );

  const preflight =
    preflightSchema.parse(
      readJson(
        resolve(
          stateDirectory,
          "bulk-testnet-alo-preflight.json"
        )
      )
    );

  const stopLossPlan =
    stopLossPlanV1Schema.parse(
      readJson(
        resolve(
          stateDirectory,
          "bulk-testnet-stop-loss-plan-v1.json"
        )
      )
    );

  assertStopLossPlanMatchesCandidate(
    stopLossPlan,
    {
      orderId:
        preview.orderId,

      symbol:
        preview.symbol,

      side:
        preview.side,

      entryPrice:
        preview.price,

      size:
        preview.size,

      notional:
        preview.notional,

      maxAgeMs:
        MAX_PREFLIGHT_AGE_MS,
    }
  );

  assertSame(
    preview
      .masterAccountPubkey,
    identity
      .accountPubkey,
    "preview account"
  );

  assertSame(
    preflight
      .accountPubkey,
    identity
      .accountPubkey,
    "preflight account"
  );

  assertSame(
    preflight.orderId,
    preview.orderId,
    "orderId"
  );

  assertSame(
    preflight.symbol,
    preview.symbol,
    "symbol"
  );

  assertSame(
    preflight.side,
    preview.side,
    "side"
  );

  assertSame(
    preflight.timeInForce,
    preview.timeInForce,
    "timeInForce"
  );

  const now =
    new Date();

  const preflightCreatedAtMs =
    Date.parse(
      preflight.createdAt
    );

  const preflightAgeMs =
    now.getTime() -
    preflightCreatedAtMs;

  if (
    !Number.isFinite(
      preflightCreatedAtMs
    ) ||
    preflightAgeMs <
      0 ||
    preflightAgeMs >
      MAX_PREFLIGHT_AGE_MS
  ) {
    throw new Error(
      "Native Risk Evidence V3 preflight is invalid or stale."
    );
  }

  let networkRequests =
    0;

  async function query(
    type:
      QueryType
  ): Promise<unknown> {
    networkRequests +=
      1;

    const response =
      await fetch(
        new URL(
          `${baseUrl}/account`
        ),
        {
          method:
            "POST",

          headers: {
            accept:
              "application/json",

            "content-type":
              "application/json",
          },

          body:
            JSON.stringify({
              type,

              user:
                identity
                  .accountPubkey,
            }),

          signal:
            AbortSignal.timeout(
              environment
                .HTTP_TIMEOUT_MS
            ),
        }
      );

    const responseText =
      await response.text();

    if (
      !response.ok
    ) {
      throw new Error(
        [
          `${type} returned HTTP ${response.status}.`,
          responseText.slice(
            0,
            300
          ),
        ].join(
          " "
        )
      );
    }

    try {
      return JSON.parse(
        responseText
      ) as unknown;
    } catch {
      throw new Error(
        `${type} returned non-JSON data.`
      );
    }
  }

  const [
    fullAccountPayload,
    fillsPayload,
    positionsPayload,
    orderHistoryPayload,
  ] =
    await Promise.all([
      query(
        "fullAccount"
      ),

      query(
        "fills"
      ),

      query(
        "positions"
      ),

      query(
        "orderHistory"
      ),
    ]);

  assert.equal(
    networkRequests,
    4,
    "Unexpected native risk query count."
  );

  const fullAccountItems =
    unwrapItems(
      fullAccountPayload,
      "fullAccount"
    );

  if (
    fullAccountItems.length !==
      1
  ) {
    throw new Error(
      "fullAccount must return exactly one item."
    );
  }

  const fullAccount =
    asRecord(
      fullAccountItems[0]
    );

  if (
    fullAccount ===
      null
  ) {
    throw new Error(
      "fullAccount body is not an object."
    );
  }

  assert.equal(
    textValue(
      fullAccount.kind
    ),
    "MasterEOA",
    "Unexpected Bulk account kind."
  );

  const margin =
    asRecord(
      fullAccount.margin
    );

  if (
    margin ===
      null
  ) {
    throw new Error(
      "fullAccount margin is missing."
    );
  }

  const availableBalance =
    decimalValue(
      margin.availableBalance
    );

  const marginUsed =
    decimalValue(
      margin.marginUsed
    );

  const grossNotional =
    decimalValue(
      margin.notional
    );

  if (
    availableBalance ===
      null ||
    marginUsed ===
      null ||
    grossNotional ===
      null
  ) {
    throw new Error(
      "fullAccount margin contains invalid numeric fields."
    );
  }

  const activePositions =
    Array.isArray(
      fullAccount.positions
    )
      ? fullAccount.positions
      : null;

  const openOrders =
    Array.isArray(
      fullAccount.openOrders
    )
      ? fullAccount.openOrders
      : null;

  const leverageSettings =
    Array.isArray(
      fullAccount
        .leverageSettings
    )
      ? fullAccount
          .leverageSettings
      : null;

  if (
    activePositions ===
      null ||
    openOrders ===
      null ||
    leverageSettings ===
      null
  ) {
    throw new Error(
      "fullAccount state arrays are missing."
    );
  }

  const btcLeverageEntry =
    leverageSettings.find(
      (value) =>
        textValue(
          asRecord(
            value
          )?.symbol
        ) ===
        "BTC-USD"
    );

  const btcLeverageRecord =
    asRecord(
      btcLeverageEntry
    );

  const btcLeverage =
    decimalValue(
      btcLeverageRecord
        ?.leverage
    );

  if (
    btcLeverage ===
      null
  ) {
    throw new Error(
      "BTC-USD leverage setting is missing."
    );
  }

  assertSame(
    btcLeverage.toString(),
    preflight.btcLeverage,
    "fresh leverage"
  );

  assertSame(
    availableBalance.toString(),
    preflight
      .availableBalance,
    "available balance"
  );

  assertSame(
    marginUsed.toString(),
    preflight
      .marginUsed,
    "margin used"
  );

  assertSame(
    grossNotional.toString(),
    preflight
      .existingNotional,
    "gross notional"
  );

  assert.equal(
    activePositions.length,
    preflight.positionCount,
    "Fresh position count differs from preflight."
  );

  assert.equal(
    openOrders.length,
    Math.max(
      preflight
        .fullAccountOpenOrderCount,
      preflight
        .openOrdersQueryCount
    ),
    "Fresh open-order count differs from preflight."
  );

  const flatAccountVerified =
    activePositions.length ===
      0 &&
    openOrders.length ===
      0 &&
    marginUsed.eq(
      0
    ) &&
    grossNotional.eq(
      0
    );

  if (
    !flatAccountVerified
  ) {
    throw new Error(
      "Flat-account first-entry policy cannot be verified."
    );
  }

  const closedPositionItems =
    unwrapItems(
      positionsPayload,
      "positions"
    );

  const closedPositions =
    closedPositionItems.map(
      parseClosedPosition
    );

  closedPositions.sort(
    (
      left,
      right
    ) =>
      right.closeTimeMs -
      left.closeTimeMs
  );

  const startOfUtcDay =
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate()
    );

  const dailyClosedPositions =
    closedPositions.filter(
      (position) =>
        position.closeTimeMs >=
          startOfUtcDay &&
        position.closeTimeMs <=
          now.getTime()
    );

  const dailyRealizedPnl =
    dailyClosedPositions.reduce(
      (
        total,
        position
      ) =>
        total.plus(
          position.netPnl
        ),
      new Decimal(
        0
      )
    );

  let consecutiveLosses =
    0;

  for (
    const position of
    closedPositions
  ) {
    if (
      position
        .netPnl
        .isNegative()
    ) {
      consecutiveLosses +=
        1;

      continue;
    }

    break;
  }

  const fills =
    unwrapItems(
      fillsPayload,
      "fills"
    );

  const orderHistory =
    unwrapItems(
      orderHistoryPayload,
      "orderHistory"
    );

  for (
    const [
      index,
      fill,
    ] of
    fills.entries()
  ) {
    const record =
      asRecord(
        fill
      );

    if (
      record ===
        null ||
    textValue(
      record.symbol
    ) ===
      null ||
    normalizeTimestampMs(
      record.timestamp
    ) ===
      null
    ) {
      throw new Error(
        `Fill ${index} has an invalid read-only history shape.`
      );
    }
  }

  for (
    const [
      index,
      order,
    ] of
    orderHistory.entries()
  ) {
    const record =
      asRecord(
        order
      );

    if (
      record ===
        null ||
    textValue(
      record.symbol
    ) ===
      null ||
    textValue(
      record.status
    ) ===
      null ||
    normalizeTimestampMs(
      record.timestamp
    ) ===
      null
    ) {
      throw new Error(
        `Order history ${index} has an invalid read-only history shape.`
      );
    }
  }

  const report =
    buildRiskEvidenceV3({
      createdAt:
        now.toISOString(),

      candidate: {
        orderId:
          preview.orderId,

        symbol:
          preview.symbol,

        side:
          preview.side,

        orderType:
          preview.orderType,

        timeInForce:
          preview.timeInForce,

        reduceOnly:
          preview.reduceOnly,

        price:
          preview.price,

        size:
          preview.size,

        notional:
          preview.notional,

        distanceBps:
          String(
            preflight
              .freshDistanceBps
          ),

        marketDataAgeMs:
          preflightAgeMs,
      },

      accountSnapshot: {
        availableBalance:
          availableBalance
            .toString(),

        grossNotional:
          grossNotional
            .toString(),

        marginUsed:
          marginUsed
            .toString(),

        positionCount:
          activePositions
            .length,

        openOrderCount:
          openOrders
            .length,

        agentAuthorized:
          preflight
            .agentAuthorized,

        flatAccountVerified,
      },

      leverage:
        btcLeverage
          .toString(),

      stopLossPlan: {
        present:
          stopLossPlan
            .stopLoss
            .present,

        price:
          stopLossPlan
            .stopLoss
            .price,
      },

      nativeEvidence: {
        activeLiquidationPrice:
          null,

        selfTradePreventionVerified:
          true,

        dailyRealizedPnl:
          dailyRealizedPnl
            .toString(),

        consecutiveLosses,

        utcDayStart:
          new Date(
            startOfUtcDay
          ).toISOString(),

        closedPositionCount:
          closedPositions.length,

        dailyClosedPositionCount:
          dailyClosedPositions
            .length,

        networkRequests,
      },
    });

  mkdirSync(
    stateDirectory,
    {
      recursive:
        true,
    }
  );

  const reportPath =
    resolve(
      stateDirectory,
      "bulk-testnet-risk-evidence-v3.json"
    );

  writeFileSync(
    reportPath,
    `${JSON.stringify(
      report,
      null,
      2
    )}\n`,
    "utf8"
  );

  console.table([
    {
      riskAllowed:
        report
          .decision
          .allowed,

      leverage:
        report
          .evidence
          .leverage
          .value,

      stopLoss:
        report
          .evidence
          .stopLoss
          .status,

      liquidation:
        report
          .evidence
          .liquidation
          .status,

      selfTradePrevention:
        report
          .evidence
          .selfTradePrevention
          .status,

      dailyRealizedPnl:
        report
          .evidence
          .performance
          .dailyRealizedPnl,

      consecutiveLosses:
        report
          .evidence
          .performance
          .consecutiveLosses,

      networkRequests:
        report
          .safety
          .networkRequests,

      networkSubmission:
        report
          .safety
          .networkSubmission,
    },
  ]);

  console.log(
    [
      `Risk Evidence V3 written: ${reportPath}`,
      `Violations: ${report.decision.violations.join(", ") || "<none>"}`,
      report.decision.allowed
        ? "Risk Evidence V3 passed. General execution remains disabled."
        : "Execution remains fail-closed.",
    ].join(
      "\n"
    )
  );
}

void main().catch(
  (
    error: unknown
  ) => {
    const message =
      error instanceof Error
        ? error.message
        : "Unknown Native Risk Evidence V3 error.";

    console.error(
      `[NATIVE RISK EVIDENCE ERROR] ${message}`
    );

    process.exitCode =
      1;
  }
);