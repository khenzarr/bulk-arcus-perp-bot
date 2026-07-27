import "dotenv/config";

import assert from "node:assert/strict";

import {
  createHash,
} from "node:crypto";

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
  NativeKeypair,
  NativeSigner,
  currentTimestamp,
  prepareOrder,
  validateHash,
  validatePubkey,
  type OrderInput,
} from "bulk-keychain";

import {
  z,
} from "zod";

import {
  parseBulkSingleOrderStatus,
} from "../adapters/bulk/bulk-order-response.js";

import {
  loadEnvironment,
} from "../config/env.js";

import {
  assertRiskEvidenceV3MatchesCandidate,
  riskEvidenceV3Schema,
} from "../risk/native-risk-evidence.js";

import {
  assertTradingRiskAllowed,
} from "../risk/trading-risk.js";

import {
  unprotectSecret,
} from "../security/windows-dpapi-key-store.js";

const MAX_PREFLIGHT_AGE_MS =
  60_000;

const MAX_ORDER_NOTIONAL =
  new Decimal(3);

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

    agentPubkey:
      z.string().min(1),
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

    orderIdValid:
      z.literal(true),

    agentAuthorizationVerified:
      z.literal(true),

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

    agentPubkey:
      z.string().min(1),

    orderId:
      z.string().min(1),

    symbol:
      z.literal("BTC-USD"),

    side:
      z.enum([
        "BUY",
        "SELL",
      ]),

    timeInForce:
      z.literal("ALO"),

    notional:
      z.string().min(1),

    freshDistanceBps:
      z.string().min(1),

    positionCount:
      z.literal(0),

    fullAccountOpenOrderCount:
      z.literal(0),

    openOrdersQueryCount:
      z.literal(0),

    agentAuthorized:
      z.literal(true),

    networkSubmission:
      z.literal(false),

    automaticRetry:
      z.literal(false),
  }).passthrough();

const signedTransactionSchema =
  z.object({
    actions:
      z.string().min(2),

    nonce:
      z.number()
        .int()
        .nonnegative(),

    account:
      z.string().min(1),

    signer:
      z.string().min(1),

    signature:
      z.string().min(1),

    orderId:
      z.string()
        .min(1)
        .optional(),

    orderIds:
      z.array(
        z.string().min(1)
      ).optional(),
  });

const canonicalOrderSchema =
  z.array(
    z.object({
      l:
        z.object({
          b:
            z.boolean(),

          c:
            z.literal("BTC-USD"),

          i:
            z.literal(false),

          px:
            z.number().positive(),

          r:
            z.literal(false),

          sz:
            z.number().positive(),

          tif:
            z.literal("ALO"),
        }).passthrough(),
    }).passthrough()
  ).length(1);

const canonicalCancelSchema =
  z.array(
    z.object({
      cx:
        z.object({
          c:
            z.literal("BTC-USD"),

          oid:
            z.string().min(1),
        }).passthrough(),
    }).passthrough()
  ).length(1);

const numericSchema =
  z.union([
    z.number(),
    z.string().min(1),
  ]).transform(
    (value) =>
      new Decimal(value)
  );

const fullAccountResponseSchema =
  z.array(
    z.object({
      fullAccount:
        z.object({
          kind:
            z.string().min(1),

          authorizedAgentWallets:
            z.array(
              z.string().min(1)
            ),

          margin:
            z.object({
              totalBalance:
                numericSchema,

              availableBalance:
                numericSchema,

              marginUsed:
                numericSchema,

              notional:
                numericSchema,
            }).passthrough(),

          positions:
            z.array(
              z.unknown()
            ),

          openOrders:
            z.array(
              z.unknown()
            ),
        }).passthrough(),
    }).passthrough()
  ).length(1);

const openOrdersResponseSchema =
  z.array(
    z.unknown()
  );

type SignedPostResult = {
  httpStatus: number;
  responseDigest: string;
  responseBytes: number;
  requestDurationMs: number;
  parsedResponse: unknown;
};

type AccountState = {
  positionCount: number;
  fullAccountOpenOrderCount: number;
  openOrdersQueryCount: number;
  marginNotional: string;
  marginUsed: string;
  availableBalance: string;
  agentAuthorized: boolean;
  targetOrderPresent: boolean;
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

function digest(
  value: string
): string {
  return createHash(
    "sha256"
  )
    .update(value)
    .digest("hex");
}

function errorMessage(
  error: unknown
): string {
  return (
    error instanceof Error
      ? error.message
      : "Unknown lifecycle error."
  ).slice(
    0,
    700
  );
}

function sleep(
  milliseconds: number
): Promise<void> {
  return new Promise(
    (resolvePromise) => {
      setTimeout(
        resolvePromise,
        milliseconds
      );
    }
  );
}

function containsExactString(
  value: unknown,
  target: string
): boolean {
  if (value === target) {
    return true;
  }

  if (Array.isArray(value)) {
    return value.some(
      (entry) =>
        containsExactString(
          entry,
          target
        )
    );
  }

  if (
    typeof value !== "object" ||
    value === null
  ) {
    return false;
  }

  return Object
    .values(
      value as Record<
        string,
        unknown
      >
    )
    .some(
      (entry) =>
        containsExactString(
          entry,
          target
        )
    );
}

async function fetchJson(
  url: URL,
  init: RequestInit,
  timeoutMs: number
): Promise<unknown> {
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
            timeoutMs
          ),
      }
    );

  const responseText =
    await response.text();

  if (!response.ok) {
    throw new Error(
      [
        `HTTP ${response.status}`,
        url.toString(),
        responseText.slice(
          0,
          500
        ),
      ].join(" | ")
    );
  }

  try {
    return JSON.parse(
      responseText
    ) as unknown;
  } catch {
    throw new Error(
      `Non-JSON response from ${url.toString()}.`
    );
  }
}

async function queryAccountState(
  baseUrl: string,
  accountPubkey: string,
  agentPubkey: string,
  targetOrderId: string,
  timeoutMs: number
): Promise<AccountState> {
  const endpoint =
    new URL(
      `${baseUrl}/account`
    );

  const [
    fullAccountPayload,
    openOrdersPayload,
  ] =
    await Promise.all([
      fetchJson(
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
              type:
                "fullAccount",

              user:
                accountPubkey,
            }),
        },
        timeoutMs
      ),

      fetchJson(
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
              type:
                "openOrders",

              user:
                accountPubkey,
            }),
        },
        timeoutMs
      ),
    ]);

  const fullAccountResponse =
    fullAccountResponseSchema.parse(
      fullAccountPayload
    );

  const fullAccountEntry =
    fullAccountResponse[0];

  assert.ok(
    fullAccountEntry,
    "Full account response is empty."
  );

  const fullAccount =
    fullAccountEntry
      .fullAccount;

  const openOrders =
    openOrdersResponseSchema.parse(
      openOrdersPayload
    );

  return {
    positionCount:
      fullAccount
        .positions.length,

    fullAccountOpenOrderCount:
      fullAccount
        .openOrders.length,

    openOrdersQueryCount:
      openOrders.length,

    marginNotional:
      fullAccount
        .margin
        .notional
        .toString(),

    marginUsed:
      fullAccount
        .margin
        .marginUsed
        .toString(),

    availableBalance:
      fullAccount
        .margin
        .availableBalance
        .toString(),

    agentAuthorized:
      fullAccount
        .authorizedAgentWallets
        .includes(
          agentPubkey
        ),

    targetOrderPresent:
      containsExactString(
        fullAccount.openOrders,
        targetOrderId
      ) ||
      containsExactString(
        openOrdersPayload,
        targetOrderId
      ),
  };
}

async function waitForState(
  reader:
    () => Promise<AccountState>,

  predicate:
    (state: AccountState) =>
      boolean,

  attempts = 20,
  intervalMs = 500
): Promise<AccountState> {
  let latest =
    await reader();

  for (
    let attempt = 1;
    attempt < attempts;
    attempt += 1
  ) {
    if (predicate(latest)) {
      return latest;
    }

    await sleep(
      intervalMs
    );

    latest =
      await reader();
  }

  return latest;
}

async function postSignedOnce(
  endpoint: URL,
  requestJson: string,
  timeoutMs: number
): Promise<SignedPostResult> {
  const startedAt =
    Date.now();

  const response =
    await fetch(
      endpoint,
      {
        method:
          "POST",

        headers: {
          "content-type":
            "application/json",

          accept:
            "application/json",
        },

        body:
          requestJson,

        signal:
          AbortSignal.timeout(
            timeoutMs
          ),
      }
    );

  const responseText =
    await response.text();

  const requestDurationMs =
    Date.now() -
    startedAt;

  let parsedResponse:
    unknown;

  try {
    parsedResponse =
      JSON.parse(
        responseText
      ) as unknown;
  } catch {
    throw new Error(
      `Bulk returned non-JSON data. HTTP ${response.status}.`
    );
  }

  if (!response.ok) {
    throw new Error(
      [
        `Bulk returned HTTP ${response.status}.`,
        responseText.slice(
          0,
          500
        ),
      ].join(" ")
    );
  }

  return {
    httpStatus:
      response.status,

    responseDigest:
      digest(
        responseText
      ),

    responseBytes:
      Buffer.byteLength(
        responseText,
        "utf8"
      ),

    requestDurationMs,

    parsedResponse,
  };
}

async function main(): Promise<void> {
  const environment =
    loadEnvironment();

  /*
   * This is a dedicated testnet canary.
   * The general trading engine must remain disabled.
   */
  if (
    environment.BOT_MODE ===
      "execute" ||
    environment.ENABLE_TRADING
  ) {
    throw new Error(
      "Global trading must remain disabled for the testnet lifecycle."
    );
  }

  const expectedBaseUrl =
    "https://exchange-api.bulk.trade/api/v1";

  const baseUrl =
    environment
      .BULK_HTTP_BASE_URL
      .replace(/\/+$/, "");

  assert.equal(
    baseUrl,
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

  const preview =
    orderPreviewSchema.parse(
      readJson(
        resolve(
          ".state",
          "bulk-testnet-alo-order-preview.json"
        )
      )
    );

  const preflight =
    preflightSchema.parse(
      readJson(
        resolve(
          ".state",
          "bulk-testnet-alo-preflight.json"
        )
      )
    );

  assert.equal(
    validatePubkey(
      identity.accountPubkey
    ),
    true
  );

  assert.equal(
    validatePubkey(
      identity.agentPubkey
    ),
    true
  );

  assert.equal(
    validateHash(
      preview.orderId
    ),
    true
  );

  assert.equal(
    preview.masterAccountPubkey,
    identity.accountPubkey
  );

  assert.equal(
    preview.signerAgentPubkey,
    identity.agentPubkey
  );

  assert.equal(
    preflight.accountPubkey,
    identity.accountPubkey
  );

  assert.equal(
    preflight.agentPubkey,
    identity.agentPubkey
  );

  assert.equal(
    preflight.orderId,
    preview.orderId
  );

  assert.equal(
    preflight.side,
    preview.side,
    "Preflight side does not match the order preview side."
  );

  const preflightAgeMs =
    Date.now() -
    Date.parse(
      preflight.createdAt
    );

  assert.equal(
    preflightAgeMs >= 0 &&
    preflightAgeMs <=
      MAX_PREFLIGHT_AGE_MS,
    true,
    "Preflight is stale. Regenerate preview, cancel preview and preflight."
  );

  const notional =
    new Decimal(
      preview.notional
    );

  assert.equal(
    notional.gt(0) &&
    notional.lte(
      MAX_ORDER_NOTIONAL
    ),
    true,
    "Order notional exceeds the $3 testnet cap."
  );

  if (
    process.env
      .BULK_TESTNET_ALO_LIFECYCLE_CONFIRM !==
    "SUBMIT AND CANCEL TESTNET ALO"
  ) {
    throw new Error(
      "Missing lifecycle confirmation phrase."
    );
  }

  if (
    process.env
      .BULK_TESTNET_ALO_ACCOUNT_CONFIRM !==
    identity.accountPubkey
  ) {
    throw new Error(
      "Lifecycle account confirmation mismatch."
    );
  }

  if (
    process.env
      .BULK_TESTNET_ALO_AGENT_CONFIRM !==
    identity.agentPubkey
  ) {
    throw new Error(
      "Lifecycle agent confirmation mismatch."
    );
  }

  if (
    process.env
      .BULK_TESTNET_ALO_ORDER_ID_CONFIRM !==
    preview.orderId
  ) {
    throw new Error(
      "Lifecycle order ID confirmation mismatch."
    );
  }

  const initialState =
    await queryAccountState(
      baseUrl,
      identity.accountPubkey,
      identity.agentPubkey,
      preview.orderId,
      environment.HTTP_TIMEOUT_MS
    );

  assert.equal(
    initialState.positionCount,
    0,
    "Account already has a position."
  );

  assert.equal(
    initialState
      .fullAccountOpenOrderCount,
    0,
    "Account already has an open order."
  );

  assert.equal(
    initialState
      .openOrdersQueryCount,
    0,
    "Open-orders query is not empty."
  );

  assert.equal(
    new Decimal(
      initialState.marginNotional
    ).eq(0),
    true,
    "Account already has non-zero notional."
  );

  assert.equal(
    initialState.agentAuthorized,
    true,
    "Agent authorization disappeared."
  );

  const riskEvidencePath =
    resolve(
      ".state",
      "bulk-testnet-risk-evidence-v3.json"
    );

  if (
    !existsSync(
      riskEvidencePath
    )
  ) {
    throw new Error(
      "Risk Evidence V3 is missing. Run risk:testnet:prepare before any lifecycle audit."
    );
  }

  const riskEvidence =
    riskEvidenceV3Schema.parse(
      readJson(
        riskEvidencePath
      )
    );

  assertRiskEvidenceV3MatchesCandidate(
    riskEvidence,
    {
      orderId:
        preview.orderId,

      symbol:
        preview.symbol,

      side:
        preview.side,

      price:
        preview.price,

      size:
        preview.size,

      notional:
        preview.notional,

      maxAgeMs:
        MAX_PREFLIGHT_AGE_MS,
    }
  );

  const riskDecision =
    assertTradingRiskAllowed({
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

      orderNotional:
        preview.notional,

      distanceBps:
        preflight
          .freshDistanceBps,

      marketDataAgeMs:
        preflightAgeMs,

      account: {
        availableBalance:
          initialState
            .availableBalance,

        grossNotional:
          initialState
            .marginNotional,

        marginUsed:
          initialState
            .marginUsed,

        positionCount:
          initialState
            .positionCount,

        openOrderCount:
          Math.max(
            initialState
              .fullAccountOpenOrderCount,

            initialState
              .openOrdersQueryCount
          ),

        agentAuthorized:
          initialState
            .agentAuthorized,
      },

      leverage:
        riskEvidence
          .evidence
          .leverage
          .status ===
        "available"
          ? riskEvidence
              .evidence
              .leverage
              .value
          : null,

      stopLoss: {
        present:
          riskEvidence
            .evidence
            .stopLoss
            .status ===
          "available" &&
          riskEvidence
            .evidence
            .stopLoss
            .present,

        price:
          riskEvidence
            .evidence
            .stopLoss
            .status ===
          "available"
            ? riskEvidence
                .evidence
                .stopLoss
                .price
            : null,
      },

      liquidationPrice:
        riskEvidence
          .evidence
          .liquidation
          .status ===
        "available"
          ? riskEvidence
              .evidence
              .liquidation
              .price
          : null,

      flatEntryLiquidationProtection:
        riskEvidence
          .evidence
          .liquidation
          .status ===
        "flat-entry" &&
        riskEvidence
          .evidence
          .liquidation
          .flatAccountVerified,

      selfTradePrevention:
        riskEvidence
          .evidence
          .selfTradePrevention
          .status ===
        "available" &&
        riskEvidence
          .evidence
          .selfTradePrevention
          .enabled,

      performance: {
        dailyRealizedPnl:
          riskEvidence
            .evidence
            .performance
            .status ===
          "available"
            ? riskEvidence
                .evidence
                .performance
                .dailyRealizedPnl
            : null,

        consecutiveLosses:
          riskEvidence
            .evidence
            .performance
            .status ===
          "available"
            ? riskEvidence
                .evidence
                .performance
                .consecutiveLosses
            : null,
      },
    });

  const stateDirectory =
    resolve(".state");

  mkdirSync(
    stateDirectory,
    {
      recursive: true,
    }
  );

  const lockPath =
    resolve(
      stateDirectory,
      `bulk-testnet-alo-lifecycle-${preview.orderId}.json`
    );

  if (existsSync(lockPath)) {
    throw new Error(
      [
        "A lifecycle submission record already exists.",
        "No order will be submitted again.",
        `Inspect: ${lockPath}`,
      ].join("\n")
    );
  }

  let agentSecret =
    unprotectSecret(
      resolve(
        ".secrets",
        "bulk-testnet-agent.dpapi"
      )
    );

  let lockCreated =
    false;

  let lifecycleCompleted =
    false;

  const baseRecord = {
    version: 1,

    environment:
      identity.environment,

    startedAt:
      new Date()
        .toISOString(),

    endpoint:
      `${baseUrl}/order`,

    accountPubkey:
      identity.accountPubkey,

    agentPubkey:
      identity.agentPubkey,

    orderId:
      preview.orderId,

    symbol:
      preview.symbol,

    side:
      preview.side,

    timeInForce:
      preview.timeInForce,

    price:
      preview.price,

    size:
      preview.size,

    notional:
      preview.notional,

    maxOrderNotional:
      MAX_ORDER_NOTIONAL
        .toString(),

    riskAllowed:
      riskDecision.allowed,

    riskViolations:
      riskDecision.violations,

    riskMetrics:
      riskDecision.metrics,

    orderPostCount:
      0,

    cancelPostCount:
      0,

    automaticRetry:
      false,

    signaturePersisted:
      false,

    signedPayloadPersisted:
      false,

    privateKeyPersisted:
      false,

    privateKeyPrinted:
      false,
  };

  function persist(
    status: string,
    extra: Record<
      string,
      unknown
    > = {}
  ): void {
    writeFileSync(
      lockPath,
      `${
        JSON.stringify(
          {
            ...baseRecord,

            updatedAt:
              new Date()
                .toISOString(),

            status,

            ...extra,
          },
          null,
          2
        )
      }\n`,
      "utf8"
    );
  }

  try {
    const keypair =
      NativeKeypair.fromBase58(
        agentSecret
      );

    agentSecret = "";

    assert.equal(
      keypair.pubkey,
      identity.agentPubkey,
      "Decrypted agent key mismatch."
    );

    const signer =
      new NativeSigner(
        keypair
      );

    signer.setComputeOrderId(
      true
    );

    const isBuy =
      preview.side ===
      "BUY";

    const orderInput:
      OrderInput = {
      type:
        "order",

      symbol:
        "BTC-USD",

      isBuy,

      price:
        Number(
          preview.price
        ),

      size:
        Number(
          preview.size
        ),

      reduceOnly:
        false,

      iso:
        false,

      orderType: {
        type:
          "limit",

        tif:
          "ALO",
      },
    };

    const preparedOrder =
      prepareOrder(
        orderInput,
        {
          account:
            identity.accountPubkey,

          signer:
            identity.agentPubkey,

          nonce:
            preview.nonce,
        }
      );

    const signedOrder =
      signedTransactionSchema.parse(
        signer.signPrepared(
          preparedOrder
        )
      );

    assert.equal(
      signedOrder.account,
      identity.accountPubkey
    );

    assert.equal(
      signedOrder.signer,
      identity.agentPubkey
    );

    assert.equal(
      signedOrder.orderId,
      preview.orderId,
      "Reconstructed order ID does not match the preview."
    );

    const orderActions =
      canonicalOrderSchema.parse(
        JSON.parse(
          signedOrder.actions
        )
      );

    const canonicalOrder =
      orderActions[0];

    assert.ok(
      canonicalOrder
    );

    assert.equal(
      canonicalOrder.l.b,
      isBuy,
      "Canonical order side does not match the preview side."
    );

    assert.equal(
      new Decimal(
        canonicalOrder.l.px
      ).eq(
        preview.price
      ),
      true
    );

    assert.equal(
      new Decimal(
        canonicalOrder.l.sz
      ).eq(
        preview.size
      ),
      true
    );

    const orderEnvelope = {
      actions:
        orderActions,

      nonce:
        signedOrder.nonce,

      account:
        signedOrder.account,

      signer:
        signedOrder.signer,

      signature:
        signedOrder.signature,
    };

    const orderRequestJson =
      JSON.stringify(
        orderEnvelope
      );

    const orderRequestDigest =
      digest(
        orderRequestJson
      );

    writeFileSync(
      lockPath,
      `${
        JSON.stringify(
          {
            ...baseRecord,

            updatedAt:
              new Date()
                .toISOString(),

            status:
              "order-submitting",

            orderPostCount:
              1,

            orderRequestDigest,

            orderPayloadBytes:
              Buffer.byteLength(
                orderRequestJson,
                "utf8"
              ),
          },
          null,
          2
        )
      }\n`,
      {
        encoding:
          "utf8",

        flag:
          "wx",
      }
    );

    lockCreated =
      true;

    const orderResult =
      await postSignedOnce(
        new URL(
          `${baseUrl}/order`
        ),

        orderRequestJson,

        environment.HTTP_TIMEOUT_MS
      );

    const orderStatus =
      parseBulkSingleOrderStatus(
        orderResult.parsedResponse
      );

    persist(
      "order-response-received",
      {
        orderPostCount:
          1,

        orderRequestDigest,

        orderHttpStatus:
          orderResult.httpStatus,

        orderResponseDigest:
          orderResult
            .responseDigest,

        orderResponseBytes:
          orderResult
            .responseBytes,

        orderRequestDurationMs:
          orderResult
            .requestDurationMs,

        orderResponseStatus:
          orderStatus
            .rawStatusKey,

        orderResponseOrderId:
          orderStatus.oid,
      }
    );

    assert.equal(
      orderStatus.status,
      "resting",
      [
        "Testnet order did not enter resting state.",
        `Received: ${orderStatus.rawStatusKey}.`,
      ].join(" ")
    );

    assert.equal(
      orderStatus.oid,
      preview.orderId,
      "Resting response order ID mismatch."
    );

    const visibleState =
      await waitForState(
        () =>
          queryAccountState(
            baseUrl,
            identity.accountPubkey,
            identity.agentPubkey,
            preview.orderId,
            environment.HTTP_TIMEOUT_MS
          ),

        (state) =>
          state.targetOrderPresent,

        12,
        250
      );

    persist(
      "order-resting",
      {
        orderPostCount:
          1,

        cancelPostCount:
          0,

        orderRequestDigest,

        orderResponseStatus:
          orderStatus
            .rawStatusKey,

        restingOrderVisible:
          visibleState
            .targetOrderPresent,

        restingOpenOrderCount:
          visibleState
            .openOrdersQueryCount,

        restingPositionCount:
          visibleState
            .positionCount,
      }
    );

    const cancelNonce =
      currentTimestamp();

    const cancelInput:
      OrderInput = {
      type:
        "cancel",

      symbol:
        "BTC-USD",

      orderId:
        preview.orderId,
    };

    const preparedCancel =
      prepareOrder(
        cancelInput,
        {
          account:
            identity.accountPubkey,

          signer:
            identity.agentPubkey,

          nonce:
            cancelNonce,
        }
      );

    const signedCancel =
      signedTransactionSchema.parse(
        signer.signPrepared(
          preparedCancel
        )
      );

    assert.equal(
      signedCancel.account,
      identity.accountPubkey
    );

    assert.equal(
      signedCancel.signer,
      identity.agentPubkey
    );

    const cancelActions =
      canonicalCancelSchema.parse(
        JSON.parse(
          signedCancel.actions
        )
      );

    const canonicalCancel =
      cancelActions[0];

    assert.ok(
      canonicalCancel
    );

    assert.equal(
      canonicalCancel.cx.oid,
      preview.orderId
    );

    const cancelEnvelope = {
      actions:
        cancelActions,

      nonce:
        signedCancel.nonce,

      account:
        signedCancel.account,

      signer:
        signedCancel.signer,

      signature:
        signedCancel.signature,
    };

    const cancelRequestJson =
      JSON.stringify(
        cancelEnvelope
      );

    const cancelRequestDigest =
      digest(
        cancelRequestJson
      );

    persist(
      "cancel-submitting",
      {
        orderPostCount:
          1,

        cancelPostCount:
          1,

        orderRequestDigest,

        cancelRequestDigest,

        cancelPayloadBytes:
          Buffer.byteLength(
            cancelRequestJson,
            "utf8"
          ),
      }
    );

    const cancelResult =
      await postSignedOnce(
        new URL(
          `${baseUrl}/order`
        ),

        cancelRequestJson,

        environment.HTTP_TIMEOUT_MS
      );

    const cancelStatus =
      parseBulkSingleOrderStatus(
        cancelResult.parsedResponse
      );

    persist(
      "cancel-response-received",
      {
        orderPostCount:
          1,

        cancelPostCount:
          1,

        orderRequestDigest,

        cancelRequestDigest,

        cancelHttpStatus:
          cancelResult.httpStatus,

        cancelResponseDigest:
          cancelResult
            .responseDigest,

        cancelResponseBytes:
          cancelResult
            .responseBytes,

        cancelRequestDurationMs:
          cancelResult
            .requestDurationMs,

        cancelResponseStatus:
          cancelStatus
            .rawStatusKey,

        cancelResponseOrderId:
          cancelStatus.oid,
      }
    );

    assert.equal(
      cancelStatus.status,
      "cancelled",
      [
        "Testnet order was not cancelled.",
        `Received: ${cancelStatus.rawStatusKey}.`,
      ].join(" ")
    );

    assert.equal(
      cancelStatus.oid,
      preview.orderId,
      "Cancelled response order ID mismatch."
    );

    const finalState =
      await waitForState(
        () =>
          queryAccountState(
            baseUrl,
            identity.accountPubkey,
            identity.agentPubkey,
            preview.orderId,
            environment.HTTP_TIMEOUT_MS
          ),

        (state) =>
          !state.targetOrderPresent &&
          state.positionCount === 0 &&
          state.fullAccountOpenOrderCount ===
            0 &&
          state.openOrdersQueryCount ===
            0 &&
          new Decimal(
            state.marginNotional
          ).eq(0),

        20,
        500
      );

    assert.equal(
      finalState
        .targetOrderPresent,
      false,
      "Cancelled order is still visible."
    );

    assert.equal(
      finalState.positionCount,
      0,
      "A testnet position remains after cancellation."
    );

    assert.equal(
      finalState
        .fullAccountOpenOrderCount,
      0,
      "Full account still contains an open order."
    );

    assert.equal(
      finalState
        .openOrdersQueryCount,
      0,
      "Open-orders query is not empty."
    );

    assert.equal(
      new Decimal(
        finalState.marginNotional
      ).eq(0),
      true,
      "Account retains non-zero notional exposure."
    );

    persist(
      "succeeded",
      {
        completedAt:
          new Date()
            .toISOString(),

        orderPostCount:
          1,

        cancelPostCount:
          1,

        orderRequestDigest,

        cancelRequestDigest,

        orderResponseStatus:
          orderStatus
            .rawStatusKey,

        cancelResponseStatus:
          cancelStatus
            .rawStatusKey,

        restingOrderVisible:
          visibleState
            .targetOrderPresent,

        finalTargetOrderPresent:
          finalState
            .targetOrderPresent,

        finalPositionCount:
          finalState
            .positionCount,

        finalFullAccountOpenOrderCount:
          finalState
            .fullAccountOpenOrderCount,

        finalOpenOrdersQueryCount:
          finalState
            .openOrdersQueryCount,

        finalMarginNotional:
          finalState
            .marginNotional,

        finalMarginUsed:
          finalState
            .marginUsed,

        lifecycleVerified:
          true,
      }
    );

    lifecycleCompleted =
      true;

    console.table([
      {
        symbol:
          preview.symbol,

        side:
          preview.side,

        tif:
          preview.timeInForce,

        notional:
          preview.notional,

        orderStatus:
          orderStatus
            .rawStatusKey,

        cancelStatus:
          cancelStatus
            .rawStatusKey,

        finalPositions:
          finalState
            .positionCount,

        finalOpenOrders:
          finalState
            .openOrdersQueryCount,

        finalNotional:
          finalState
            .marginNotional,

        orderPosts:
          1,

        cancelPosts:
          1,

        automaticRetry:
          false,

        lifecycleVerified:
          true,
      },
    ]);

    console.log(
      "Bulk testnet ALO lifecycle completed: submitted, rested, cancelled and reconciled."
    );
  } catch (error: unknown) {
    if (
      lockCreated &&
      !lifecycleCompleted
    ) {
      persist(
        "failed-or-unknown",
        {
          failure:
            errorMessage(error),

          manualVerificationRequired:
            true,
        }
      );
    }

    throw error;
  } finally {
    agentSecret = "";
  }
}

void main().catch(
  (error: unknown) => {
    console.error(
      `[ALO LIFECYCLE ERROR] ${
        errorMessage(error)
      }`
    );

    process.exitCode = 1;
  }
);

