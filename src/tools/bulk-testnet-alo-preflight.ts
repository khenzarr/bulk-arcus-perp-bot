import "dotenv/config";

import assert from "node:assert/strict";

import {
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
  validateHash,
  validatePubkey,
} from "bulk-keychain";

import {
  z,
} from "zod";

import {
  loadEnvironment,
} from "../config/env.js";

const MAX_PREVIEW_AGE_MS =
  120_000;

const MIN_AVAILABLE_BALANCE =
  new Decimal(100);

const MIN_ORDER_NOTIONAL =
  new Decimal(1);

const MAX_ORDER_NOTIONAL =
  new Decimal(3);

const MIN_DISTANCE_BPS =
  new Decimal(10);

const MAX_DISTANCE_BPS =
  new Decimal(200);

const identitySchema =
  z.object({
    version:
      z.literal(1),

    environment:
      z.literal(
        "bulk-testnet"
      ),

    createdAt:
      z.string().min(1),

    accountPubkey:
      z.string().min(1),

    agentPubkey:
      z.string().min(1),
  });

const agentVerificationSchema =
  z.object({
    topicConfirmed:
      z.literal(true),

    snapshotReceived:
      z.literal(true),

    agentAuthorized:
      z.literal(true),

    matchingPaths:
      z.array(
        z.string().min(1)
      ),
  }).passthrough();

const orderPreviewSchema =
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
      z.literal("BTC-USD"),

    side:
      z.enum([
        "BUY",
        "SELL",
      ]),

    orderType:
      z.literal("LIMIT"),

    timeInForce:
      z.literal("ALO"),

    reduceOnly:
      z.literal(false),

    masterAccountPubkey:
      z.string().min(1),

    signerAgentPubkey:
      z.string().min(1),

    nonce:
      z.number()
        .int()
        .nonnegative(),

    orderId:
      z.string().min(1),

    price:
      z.string().min(1),

    size:
      z.string().min(1),

    notional:
      z.string().min(1),

    tickSize:
      z.string().min(1),

    lotSize:
      z.string().min(1),

    minNotional:
      z.string().min(1),

    orderIdValid:
      z.literal(true),

    agentAuthorizationVerified:
      z.literal(true),

    networkSubmission:
      z.literal(false),

    signaturePersisted:
      z.literal(false),

    privateKeyPrinted:
      z.literal(false),

    signedPayloadPersisted:
      z.literal(false),
  }).passthrough();

const cancelPreviewSchema =
  z.object({
    version:
      z.literal(1),

    environment:
      z.literal(
        "bulk-testnet"
      ),

    createdAt:
      z.string().min(1),

    operation:
      z.literal(
        "cancel-order"
      ),

    symbol:
      z.literal("BTC-USD"),

    targetOrderId:
      z.string().min(1),

    masterAccountPubkey:
      z.string().min(1),

    signerAgentPubkey:
      z.string().min(1),

    agentAuthorizationVerified:
      z.literal(true),

    networkSubmission:
      z.literal(false),

    signaturePersisted:
      z.literal(false),

    privateKeyPrinted:
      z.literal(false),

    privateKeyPersisted:
      z.literal(false),

    signedPayloadPersisted:
      z.literal(false),
  }).passthrough();

const numericSchema =
  z.union([
    z.number(),
    z.string().min(1),
  ]).transform(
    (value) =>
      new Decimal(value)
  );

const marginSchema =
  z.object({
    totalBalance:
      numericSchema,

    availableBalance:
      numericSchema,

    marginUsed:
      numericSchema,

    notional:
      numericSchema,
  }).passthrough();

const fullAccountSchema =
  z.object({
    kind:
      z.string().min(1),

    authorizedAgentWallets:
      z.array(
        z.string().min(1)
      ),

    margin:
      marginSchema,

    positions:
      z.array(
        z.unknown()
      ),

    openOrders:
      z.array(
        z.unknown()
      ),

    leverageSettings:
      z.array(
        z.object({
          symbol:
            z.string().min(1),

          leverage:
            numericSchema,
        }).passthrough()
      ),
  }).passthrough();

const fullAccountResponseSchema =
  z.array(
    z.object({
      fullAccount:
        fullAccountSchema,
    }).passthrough()
  ).length(1);

const openOrdersResponseSchema =
  z.array(
    z.unknown()
  );

const levelSchema =
  z.object({
    px:
      numericSchema,

    sz:
      numericSchema,
  }).passthrough();

const l2BookSchema =
  z.object({
    updateType:
      z.literal("snapshot"),

    symbol:
      z.literal("BTC-USD"),

    levels:
      z.tuple([
        z.array(levelSchema),
        z.array(levelSchema),
      ]),

    timestamp:
      z.union([
        z.number(),
        z.string(),
      ]),
  }).passthrough();

type HttpResult = {
  requestedAtMs: number;
  receivedAtMs: number;
  requestDurationMs: number;
  httpStatus: number;
  data: unknown;
};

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

function parseIsoTime(
  value: string,
  label: string
): number {
  const parsed =
    Date.parse(value);

  if (
    !Number.isFinite(parsed)
  ) {
    throw new Error(
      `${label} is not a valid ISO timestamp.`
    );
  }

  return parsed;
}

async function requestJson(
  url: URL,
  init: RequestInit
): Promise<HttpResult> {
  const requestedAtMs =
    Date.now();

  const response =
    await fetch(
      url,
      {
        ...init,

        headers: {
          accept:
            "application/json",

          ...(init.headers ?? {}),
        },

        signal:
          AbortSignal.timeout(
            15_000
          ),
      }
    );

  const receivedAtMs =
    Date.now();

  const responseText =
    await response.text();

  if (!response.ok) {
    throw new Error(
      [
        `HTTP request failed: ${response.status}`,
        `URL: ${url.toString()}`,
        `Response: ${responseText.slice(0, 500)}`,
      ].join("\n")
    );
  }

  let data:
    unknown;

  try {
    data =
      JSON.parse(
        responseText
      ) as unknown;
  } catch {
    throw new Error(
      `Non-JSON response received from ${url.toString()}.`
    );
  }

  return {
    requestedAtMs,

    receivedAtMs,

    requestDurationMs:
      receivedAtMs -
      requestedAtMs,

    httpStatus:
      response.status,

    data,
  };
}

async function queryAccount(
  endpoint: URL,
  accountPubkey: string,
  type:
    | "fullAccount"
    | "openOrders"
): Promise<HttpResult> {
  return requestJson(
    endpoint,
    {
      method:
        "POST",

      headers: {
        "content-type":
          "application/json",
      },

      body:
        JSON.stringify({
          type,
          user:
            accountPubkey,
        }),
    }
  );
}

async function main(): Promise<void> {
  const environment =
    loadEnvironment();

  if (
    environment.BOT_MODE ===
      "execute" ||
    environment.ENABLE_TRADING
  ) {
    throw new Error(
      "Canary preflight requires global trading to remain disabled."
    );
  }

  const expectedBaseUrl =
    "https://exchange-api.bulk.trade/api/v1";

  const configuredBaseUrl =
    environment
      .BULK_HTTP_BASE_URL
      .replace(/\/+$/, "");

  assert.equal(
    configuredBaseUrl,
    expectedBaseUrl,
    "Unexpected Bulk HTTP endpoint."
  );

  const identity =
    identitySchema.parse(
      readJson(
        resolve(
          ".state",
          "bulk-testnet-identity.json"
        )
      )
    );

  const agentVerification =
    agentVerificationSchema.parse(
      readJson(
        resolve(
          ".state",
          "bulk-testnet-agent-auth-verify.json"
        )
      )
    );

  const orderPreview =
    orderPreviewSchema.parse(
      readJson(
        resolve(
          ".state",
          "bulk-testnet-alo-order-preview.json"
        )
      )
    );

  const cancelPreview =
    cancelPreviewSchema.parse(
      readJson(
        resolve(
          ".state",
          "bulk-testnet-alo-cancel-preview.json"
        )
      )
    );

  assert.equal(
    validatePubkey(
      identity.accountPubkey
    ),
    true,
    "Master account public key is invalid."
  );

  assert.equal(
    validatePubkey(
      identity.agentPubkey
    ),
    true,
    "Agent public key is invalid."
  );

  assert.equal(
    validateHash(
      orderPreview.orderId
    ),
    true,
    "Order preview contains an invalid order ID."
  );

  assert.equal(
    orderPreview
      .masterAccountPubkey,
    identity.accountPubkey,
    "Order preview master account mismatch."
  );

  assert.equal(
    orderPreview
      .signerAgentPubkey,
    identity.agentPubkey,
    "Order preview agent mismatch."
  );

  assert.equal(
    cancelPreview
      .masterAccountPubkey,
    identity.accountPubkey,
    "Cancel preview master account mismatch."
  );

  assert.equal(
    cancelPreview
      .signerAgentPubkey,
    identity.agentPubkey,
    "Cancel preview agent mismatch."
  );

  assert.equal(
    cancelPreview
      .targetOrderId,
    orderPreview.orderId,
    "Cancel preview does not target the current order preview."
  );

  const nowMs =
    Date.now();

  const orderPreviewAgeMs =
    nowMs -
    parseIsoTime(
      orderPreview.createdAt,
      "Order preview createdAt"
    );

  const cancelPreviewAgeMs =
    nowMs -
    parseIsoTime(
      cancelPreview.createdAt,
      "Cancel preview createdAt"
    );

  assert.equal(
    orderPreviewAgeMs >= 0 &&
    orderPreviewAgeMs <=
      MAX_PREVIEW_AGE_MS,
    true,
    "Order preview is stale. Regenerate order and cancel previews."
  );

  assert.equal(
    cancelPreviewAgeMs >= 0 &&
    cancelPreviewAgeMs <=
      MAX_PREVIEW_AGE_MS,
    true,
    "Cancel preview is stale. Regenerate order and cancel previews."
  );

  const accountEndpoint =
    new URL(
      `${configuredBaseUrl}/account`
    );

  const l2BookEndpoint =
    new URL(
      `${configuredBaseUrl}/l2book`
    );

  l2BookEndpoint
    .searchParams
    .set(
      "type",
      "l2book"
    );

  l2BookEndpoint
    .searchParams
    .set(
      "coin",
      "BTC-USD"
    );

  l2BookEndpoint
    .searchParams
    .set(
      "nlevels",
      "10"
    );

  const [
    fullAccountResult,
    openOrdersResult,
    l2BookResult,
  ] =
    await Promise.all([
      queryAccount(
        accountEndpoint,
        identity.accountPubkey,
        "fullAccount"
      ),

      queryAccount(
        accountEndpoint,
        identity.accountPubkey,
        "openOrders"
      ),

      requestJson(
        l2BookEndpoint,
        {
          method:
            "GET",
        }
      ),
    ]);

  const fullAccountResponse =
    fullAccountResponseSchema.parse(
      fullAccountResult.data
    );

  const firstFullAccountEntry =
    fullAccountResponse[0];

  assert.ok(
    firstFullAccountEntry,
    "Full account response is empty."
  );

  const fullAccount =
    firstFullAccountEntry
      .fullAccount;

  const openOrders =
    openOrdersResponseSchema.parse(
      openOrdersResult.data
    );

  const l2Book =
    l2BookSchema.parse(
      l2BookResult.data
    );

  assert.equal(
    fullAccount.kind,
    "MasterEOA",
    "Unexpected Bulk account kind."
  );

  assert.equal(
    fullAccount
      .authorizedAgentWallets
      .includes(
        identity.agentPubkey
      ),
    true,
    "Authorized agent is missing from the fresh account state."
  );

  assert.equal(
    fullAccount
      .positions.length,
    0,
    "Account has an existing position."
  );

  assert.equal(
    fullAccount
      .openOrders.length,
    0,
    "Full account state contains an existing open order."
  );

  assert.equal(
    openOrders.length,
    0,
    "Open-orders query contains an existing order."
  );

  assert.equal(
    fullAccount
      .margin
      .totalBalance
      .gte(
        MIN_AVAILABLE_BALANCE
      ),
    true,
    "Total balance is below the canary requirement."
  );

  assert.equal(
    fullAccount
      .margin
      .availableBalance
      .gte(
        MIN_AVAILABLE_BALANCE
      ),
    true,
    "Available balance is below the canary requirement."
  );

  assert.equal(
    fullAccount
      .margin
      .marginUsed
      .eq(0),
    true,
    "Margin is already in use."
  );

  assert.equal(
    fullAccount
      .margin
      .notional
      .eq(0),
    true,
    "Account already has non-zero notional exposure."
  );

  const btcLeverage =
    fullAccount
      .leverageSettings
      .find(
        (entry) =>
          entry.symbol ===
          "BTC-USD"
      );

  assert.ok(
    btcLeverage,
    "BTC-USD leverage setting is missing."
  );

  assert.equal(
    btcLeverage.leverage.gt(0) &&
    btcLeverage.leverage.lte(40),
    true,
    "BTC-USD leverage setting is outside the accepted range."
  );

  const previewPrice =
    new Decimal(
      orderPreview.price
    );

  const previewSize =
    new Decimal(
      orderPreview.size
    );

  const previewNotional =
    new Decimal(
      orderPreview.notional
    );

  const calculatedNotional =
    previewPrice.mul(
      previewSize
    );

  assert.equal(
    calculatedNotional
      .minus(
        previewNotional
      )
      .abs()
      .lte(
        new Decimal(
          "0.00000001"
        )
      ),
    true,
    "Preview notional does not match price multiplied by size."
  );

  assert.equal(
    previewNotional.gte(
      MIN_ORDER_NOTIONAL
    ),
    true,
    "Canary order is below minimum notional."
  );

  assert.equal(
    previewNotional.lte(
      MAX_ORDER_NOTIONAL
    ),
    true,
    "Canary order exceeds the $3 notional cap."
  );

  const [
    bids,
    asks,
  ] =
    l2Book.levels;

  const bestBidLevel =
    bids[0];

  const bestAskLevel =
    asks[0];

  assert.ok(
    bestBidLevel,
    "Fresh L2 book has no bids."
  );

  assert.ok(
    bestAskLevel,
    "Fresh L2 book has no asks."
  );

  const bestBid =
    bestBidLevel.px;

  const bestAsk =
    bestAskLevel.px;

  assert.equal(
    bestAsk.gt(bestBid),
    true,
    "Fresh L2 order book is crossed."
  );

  const isBuy =
    orderPreview.side ===
    "BUY";

  const referencePrice =
    isBuy
      ? bestBid
      : bestAsk;

  const remainsPassive =
    isBuy
      ? previewPrice.lt(
          bestBid
        )
      : previewPrice.gt(
          bestAsk
        );

  assert.equal(
    remainsPassive,
    true,
    isBuy
      ? "Preview buy price is no longer below the fresh best bid."
      : "Preview sell price is no longer above the fresh best ask."
  );

  const avoidsCrossing =
    isBuy
      ? previewPrice.lt(
          bestAsk
        )
      : previewPrice.gt(
          bestBid
        );

  assert.equal(
    avoidsCrossing,
    true,
    isBuy
      ? "Preview buy price would cross the fresh best ask."
      : "Preview sell price would cross the fresh best bid."
  );

  const distanceBps =
    isBuy
      ? referencePrice
          .minus(
            previewPrice
          )
          .div(
            referencePrice
          )
          .mul(10_000)
      : previewPrice
          .minus(
            referencePrice
          )
          .div(
            referencePrice
          )
          .mul(10_000);

  assert.equal(
    distanceBps.gte(
      MIN_DISTANCE_BPS
    ),
    true,
    "Preview price is too close to the fresh market reference."
  );

  assert.equal(
    distanceBps.lte(
      MAX_DISTANCE_BPS
    ),
    true,
    "Preview price is too far from the fresh market reference."
  );

  const report = {
    version: 1,

    environment:
      identity.environment,

    createdAt:
      new Date()
        .toISOString(),

    readyForTestnetSubmit:
      true,

    accountPubkey:
      identity.accountPubkey,

    agentPubkey:
      identity.agentPubkey,

    orderId:
      orderPreview.orderId,

    symbol:
      orderPreview.symbol,

    side:
      orderPreview.side,

    timeInForce:
      orderPreview.timeInForce,

    price:
      previewPrice.toString(),

    size:
      previewSize.toString(),

    notional:
      previewNotional.toFixed(8),

    freshBestBid:
      bestBid.toString(),

    freshBestAsk:
      bestAsk.toString(),

    freshDistanceBps:
      distanceBps.toFixed(4),

    orderPreviewAgeMs,

    cancelPreviewAgeMs,

    accountKind:
      fullAccount.kind,

    totalBalance:
      fullAccount
        .margin
        .totalBalance
        .toString(),

    availableBalance:
      fullAccount
        .margin
        .availableBalance
        .toString(),

    marginUsed:
      fullAccount
        .margin
        .marginUsed
        .toString(),

    existingNotional:
      fullAccount
        .margin
        .notional
        .toString(),

    positionCount:
      fullAccount
        .positions.length,

    fullAccountOpenOrderCount:
      fullAccount
        .openOrders.length,

    openOrdersQueryCount:
      openOrders.length,

    agentAuthorized:
      true,

    btcLeverage:
      btcLeverage
        .leverage
        .toString(),

    maxAllowedOrderNotional:
      MAX_ORDER_NOTIONAL
        .toString(),

    accountQueryDurationMs:
      fullAccountResult
        .requestDurationMs,

    openOrdersQueryDurationMs:
      openOrdersResult
        .requestDurationMs,

    l2BookQueryDurationMs:
      l2BookResult
        .requestDurationMs,

    readOnlyNetworkRequests:
      true,

    privateKeyLoaded:
      false,

    signatureCreated:
      false,

    signedPayloadCreated:
      false,

    tradingAction:
      false,

    networkSubmission:
      false,

    automaticRetry:
      false,
  };

  const stateDirectory =
    resolve(".state");

  mkdirSync(
    stateDirectory,
    {
      recursive: true,
    }
  );

  const reportPath =
    resolve(
      stateDirectory,
      "bulk-testnet-alo-preflight.json"
    );

  writeFileSync(
    reportPath,
    `${
      JSON.stringify(
        report,
        null,
        2
      )
    }\n`,
    "utf8"
  );

  console.table([
    {
      readyForTestnetSubmit:
        report
          .readyForTestnetSubmit,

      totalBalance:
        report.totalBalance,

      availableBalance:
        report.availableBalance,

      positions:
        report.positionCount,

      openOrders:
        report
          .openOrdersQueryCount,

      agentAuthorized:
        report.agentAuthorized,

      symbol:
        report.symbol,

      side:
        report.side,

      tif:
        report.timeInForce,

      price:
        report.price,

      freshBestBid:
        report.freshBestBid,

      freshBestAsk:
        report.freshBestAsk,

      distanceBps:
        report
          .freshDistanceBps,

      notional:
        report.notional,

      privateKeyLoaded:
        report.privateKeyLoaded,

      signatureCreated:
        report.signatureCreated,

      networkSubmission:
        report.networkSubmission,
    },
  ]);

  console.log(
    `Bulk testnet ALO preflight passed: ${reportPath}`
  );
}

void main().catch(
  (error: unknown) => {
    const message =
      error instanceof Error
        ? error.message
        : "Unknown canary preflight error.";

    console.error(
      `[ALO PREFLIGHT ERROR] ${message}`
    );

    process.exitCode = 1;
  }
);
