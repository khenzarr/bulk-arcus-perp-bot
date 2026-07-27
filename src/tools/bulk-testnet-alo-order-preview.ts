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
  loadEnvironment,
} from "../config/env.js";

import {
  createOrderIntent,
  preparePassiveOrder,
} from "../strategy/order-intent.js";

import {
  unprotectSecret,
} from "../security/windows-dpapi-key-store.js";

import {
  createLogger,
} from "../telemetry/logger.js";

const identitySchema = z.object({
  version:
    z.literal(1),

  environment:
    z.literal("bulk-testnet"),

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
  }).passthrough();

const numericSchema =
  z.union([
    z.number(),
    z.string().min(1),
  ]).transform(
    (value) =>
      new Decimal(value)
  );

const marketSchema =
  z.object({
    symbol:
      z.string().min(1),

    status:
      z.string().min(1),

    pricePrecision:
      z.number()
        .int()
        .nonnegative(),

    sizePrecision:
      z.number()
        .int()
        .nonnegative(),

    tickSize:
      numericSchema,

    lotSize:
      numericSchema,

    minNotional:
      numericSchema,

    maxLeverage:
      numericSchema,

    timeInForces:
      z.array(
        z.string().min(1)
      ),
  }).passthrough();

const exchangeInfoSchema =
  z.array(
    marketSchema
  );

const levelSchema =
  z.object({
    px:
      numericSchema,

    sz:
      numericSchema,

    n:
      z.number()
        .int()
        .nonnegative()
        .optional(),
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
        z.number().positive(),
        z.string().min(1),
      ]),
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

const canonicalOrderActionsSchema =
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

function fingerprint(
  value: string
): string {
  return (
    `${value.slice(0, 9)}` +
    "..." +
    `${value.slice(-9)}`
  );
}

type JsonResponse = {
  data: unknown;
  requestedAtMs: number;
  receivedAtMs: number;
  requestDurationMs: number;
  rawTimestamp: string | null;
};

async function fetchJson(
  url: URL
): Promise<JsonResponse> {
  const requestedAtMs =
    Date.now();

  const response =
    await fetch(
      url,
      {
        method: "GET",

        headers: {
          accept:
            "application/json",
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

  const timestampMatch =
    responseText.match(
      /"timestamp"\s*:\s*"?([0-9]+)"?/
    );

  return {
    data,

    requestedAtMs,

    receivedAtMs,

    requestDurationMs:
      receivedAtMs -
      requestedAtMs,

    rawTimestamp:
      timestampMatch?.[1] ??
      null,
  };
}

async function main(): Promise<void> {
  const environment =
    loadEnvironment();

  const logger =
    createLogger(environment);

  if (
    environment.BOT_MODE === "execute" ||
    environment.ENABLE_TRADING
  ) {
    throw new Error(
      "ALO preview refuses to run while trading is enabled."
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
      JSON.parse(
        readFileSync(
          resolve(
            ".state",
            "bulk-testnet-identity.json"
          ),
          "utf8"
        )
      )
    );

  const agentVerification =
    agentVerificationSchema.parse(
      JSON.parse(
        readFileSync(
          resolve(
            ".state",
            "bulk-testnet-agent-auth-verify.json"
          ),
          "utf8"
        )
      )
    );

  assert.equal(
    agentVerification
      .agentAuthorized,
    true,
    "Saved agent authorization verification is invalid."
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

  assert.notEqual(
    identity.accountPubkey,
    identity.agentPubkey,
    "Master and agent public keys must be different."
  );

  const exchangeInfoUrl =
    new URL(
      `${configuredBaseUrl}/exchangeInfo`
    );

  const l2BookUrl =
    new URL(
      `${configuredBaseUrl}/l2book`
    );

  l2BookUrl.searchParams.set(
    "type",
    "l2book"
  );

  l2BookUrl.searchParams.set(
    "coin",
    "BTC-USD"
  );

  l2BookUrl.searchParams.set(
    "nlevels",
    "10"
  );

  const [
    exchangeInfoResponse,
    l2BookResponse,
  ] =
    await Promise.all([
      fetchJson(
        exchangeInfoUrl
      ),

      fetchJson(
        l2BookUrl
      ),
    ]);

  const exchangeInfo =
    exchangeInfoSchema.parse(
      exchangeInfoResponse.data
    );

  const market =
    exchangeInfo.find(
      (entry) =>
        entry.symbol ===
        "BTC-USD"
    );

  assert.ok(
    market,
    "BTC-USD contract was not found."
  );

  assert.equal(
    market.status,
    "TRADING",
    "BTC-USD is not in TRADING status."
  );

  assert.equal(
    market.timeInForces
      .includes("ALO"),
    true,
    "BTC-USD does not advertise ALO support."
  );

  assert.equal(
    market.tickSize.gt(0),
    true,
    "BTC-USD tick size must be positive."
  );

  assert.equal(
    market.lotSize.gt(0),
    true,
    "BTC-USD lot size must be positive."
  );

  const l2Book =
    l2BookSchema.parse(
      l2BookResponse.data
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
    "BTC-USD order book has no bids."
  );

  assert.ok(
    bestAskLevel,
    "BTC-USD order book has no asks."
  );

  const bestBid =
    bestBidLevel.px;

  const bestAsk =
    bestAskLevel.px;

  assert.equal(
    bestBid.gt(0),
    true,
    "Best bid must be positive."
  );

  assert.equal(
    bestAsk.gt(bestBid),
    true,
    "BTC-USD order book is crossed or invalid."
  );

  assert.equal(
    l2BookResponse.receivedAtMs >=
    l2BookResponse.requestedAtMs,
    true,
    "L2 book HTTP timing is invalid."
  );

  assert.equal(
    l2BookResponse.requestDurationMs >=
    0,
    true,
    "L2 book request duration is negative."
  );

  assert.equal(
    l2BookResponse.requestDurationMs <=
    15_000,
    true,
    "L2 book request exceeded the timeout budget."
  );

  const orderBookTimestampRaw =
    l2BookResponse.rawTimestamp ??
    String(
      l2Book.timestamp
    );

  const previewSide =
    environment
      .BULK_TESTNET_PREVIEW_SIDE;

  const intent =
    createOrderIntent({
      symbol:
        "BTC-USD",

      side:
        previewSide,

      targetNotional:
        Decimal.max(
          market.minNotional
            .mul(2),

          new Decimal(2)
        ),

      passiveDistanceBps:
        new Decimal(50),

      reduceOnly:
        false,
    });

  const preparedIntent =
    preparePassiveOrder(
      intent,

      {
        bestBid,
        bestAsk,
      },

      {
        tickSize:
          market.tickSize,

        lotSize:
          market.lotSize,

        minNotional:
          market.minNotional,

        pricePrecision:
          market.pricePrecision,

        sizePrecision:
          market.sizePrecision,
      }
    );

  const isBuy =
    preparedIntent.isBuy;

  assert.equal(
    isBuy,
    previewSide ===
      "BUY",
    "Prepared intent direction does not match the preview side."
  );

  const price =
    preparedIntent.price;

  const referencePrice =
    isBuy
      ? bestBid
      : bestAsk;

  assert.equal(
    price.gt(0),
    true,
    "Calculated order price must be positive."
  );

  const remainsPassive =
    isBuy
      ? price.lt(
          bestBid
        )
      : price.gt(
          bestAsk
        );

  assert.equal(
    remainsPassive,
    true,
    isBuy
      ? "Preview buy price must remain below best bid."
      : "Preview sell price must remain above best ask."
  );

  const avoidsCrossing =
    isBuy
      ? price.lt(
          bestAsk
        )
      : price.gt(
          bestBid
        );

  assert.equal(
    avoidsCrossing,
    true,
    isBuy
      ? "Preview buy price must remain below best ask."
      : "Preview sell price must remain above best bid."
  );

  /*
   * Preserve the previous BUY calculation as a
   * temporary parity guard. SELL pricing comes only
   * from preparePassiveOrder().
   */
  if (isBuy) {
    const legacyBuyPrice =
      bestBid
        .mul("0.995")
        .div(
          market.tickSize
        )
        .floor()
        .mul(
          market.tickSize
        )
        .toDecimalPlaces(
          market.pricePrecision,
          Decimal.ROUND_DOWN
        );

    assert.equal(
      price.eq(
        legacyBuyPrice
      ),
      true,
      "OrderIntent BUY price diverged from the legacy preview price."
    );
  }

  const targetNotional =
    intent.targetNotional;

  const size =
    preparedIntent.size;

  const notional =
    preparedIntent.notional;

  const priceNumber =
    price.toNumber();

  const sizeNumber =
    size.toNumber();

  assert.equal(
    Number.isFinite(
      priceNumber
    ),
    true,
    "Prepared price number must be finite."
  );

  assert.equal(
    Number.isFinite(
      sizeNumber
    ),
    true,
    "Prepared size number must be finite."
  );

  assert.equal(
    notional.gte(
      targetNotional
    ),
    true,
    "Prepared notional is below the target."
  );
  const order:
    OrderInput = {
      type:
        "order",

      symbol:
        "BTC-USD",

      isBuy,

      price:
        priceNumber,

      size:
        sizeNumber,

      reduceOnly:
        false,

      orderType: {
        type:
          "limit",

        tif:
          "ALO",
      },
    };

  let agentSecret =
    unprotectSecret(
      resolve(
        ".secrets",
        "bulk-testnet-agent.dpapi"
      )
    );

  try {
    const agentKeypair =
      NativeKeypair.fromBase58(
        agentSecret
      );

    agentSecret = "";

    assert.equal(
      agentKeypair.pubkey,
      identity.agentPubkey,
      "Decrypted agent key does not match the identity."
    );

    const agentSigner =
      new NativeSigner(
        agentKeypair
      );

    agentSigner
      .setComputeOrderId(
        true
      );

    assert.equal(
      agentSigner
        .computesOrderId(),
      true,
      "Order ID computation was not enabled."
    );

    const nonce =
      currentTimestamp();

    const prepared =
      prepareOrder(
        order,
        {
          account:
            identity.accountPubkey,

          signer:
            identity.agentPubkey,

          nonce,
        }
      );

    const signed =
      signedTransactionSchema.parse(
        agentSigner.signPrepared(
          prepared
        )
      );

    assert.equal(
      signed.account,
      identity.accountPubkey,
      "Signed transaction account is not the master account."
    );

    assert.equal(
      signed.signer,
      identity.agentPubkey,
      "Signed transaction signer is not the agent."
    );

    assert.equal(
      signed.nonce,
      nonce,
      "Signed nonce does not match the prepared nonce."
    );

    assert.ok(
      signed.orderId,
      "bulk-keychain did not return a deterministic order ID."
    );

    assert.equal(
      validateHash(
        signed.orderId
      ),
      true,
      "Computed order ID is not a valid Bulk hash."
    );

    assert.equal(
      /\s/.test(
        signed.signature
      ),
      false,
      "Signature contains unexpected whitespace."
    );

    const rawCanonicalActions =
      JSON.parse(
        signed.actions
      ) as unknown;

    const actions =
      canonicalOrderActionsSchema.parse(
        rawCanonicalActions
      );

    const [
      canonicalAction,
    ] =
      actions;

    assert.ok(
      canonicalAction,
      "Canonical order action is missing."
    );

    assert.equal(
      canonicalAction.l.b,
      isBuy,
      "Canonical order side does not match the preview side."
    );

    assert.equal(
      new Decimal(
        canonicalAction
          .l.px
      ).eq(price),
      true,
      "Canonical order price does not match the preview price."
    );

    assert.equal(
      new Decimal(
        canonicalAction
          .l.sz
      ).eq(size),
      true,
      "Canonical order size does not match the preview size."
    );

    const distanceBps =
      isBuy
        ? referencePrice
            .minus(price)
            .div(
              referencePrice
            )
            .mul(10_000)
        : price
            .minus(
              referencePrice
            )
            .div(
              referencePrice
            )
            .mul(10_000);

    const preview = {
      version: 1,

      environment:
        identity.environment,

      createdAt:
        new Date().toISOString(),

      symbol:
        "BTC-USD",

      side:
        previewSide,

      orderType:
        "LIMIT",

      timeInForce:
        "ALO",

      reduceOnly:
        false,

      masterAccountPubkey:
        identity.accountPubkey,

      signerAgentPubkey:
        identity.agentPubkey,

      nonce:
        signed.nonce,

      orderId:
        signed.orderId,

      bestBid:
        bestBid.toString(),

      bestAsk:
        bestAsk.toString(),

      price:
        price.toFixed(
          market.pricePrecision
        ),

      size:
        size.toFixed(
          market.sizePrecision
        ),

      notional:
        notional.toFixed(8),

      targetNotional:
        targetNotional.toFixed(8),

      distanceReference:
        isBuy
          ? "bestBid"
          : "bestAsk",

      distanceFromReferenceBps:
        distanceBps.toFixed(4),

      /*
       * Compatibility alias for existing preview
       * consumers. Use distanceFromReferenceBps
       * for new integrations.
       */
      distanceBelowBestBidBps:
        distanceBps.toFixed(4),

      tickSize:
        market.tickSize.toString(),

      lotSize:
        market.lotSize.toString(),

      minNotional:
        market.minNotional.toString(),

      pricePrecision:
        market.pricePrecision,

      sizePrecision:
        market.sizePrecision,

      maxLeverage:
        market.maxLeverage.toString(),

      orderBookTimestampRaw,

      orderBookTimestampParsed:
        String(
          l2Book.timestamp
        ),

      orderBookTimestampSemantics:
        "opaque-server-value",

      orderBookRequestedAtMs:
        l2BookResponse
          .requestedAtMs,

      orderBookReceivedAtMs:
        l2BookResponse
          .receivedAtMs,

      orderBookRequestDurationMs:
        l2BookResponse
          .requestDurationMs,

      orderBookEndpoint:
        l2BookUrl.toString(),

      canonicalActions:
        actions,

      signaturePresent:
        signed.signature.length > 0,

      signatureLength:
        signed.signature.length,

      orderIdValid:
        true,

      agentAuthorizationVerified:
        true,

      readOnlyNetworkRequests:
        true,

      networkSubmission:
        false,

      signaturePersisted:
        false,

      privateKeyPrinted:
        false,

      signedPayloadPersisted:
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

    const previewPath =
      resolve(
        stateDirectory,
        "bulk-testnet-alo-order-preview.json"
      );

    writeFileSync(
      previewPath,
      `${
        JSON.stringify(
          preview,
          null,
          2
        )
      }\n`,
      "utf8"
    );

    console.table([
      {
        symbol:
          preview.symbol,

        side:
          preview.side,

        tif:
          preview.timeInForce,

        bestBid:
          preview.bestBid,

        bestAsk:
          preview.bestAsk,

        orderPrice:
          preview.price,

        distanceReference:
          preview
            .distanceReference,

        distanceBps:
          preview
            .distanceFromReferenceBps,

        size:
          preview.size,

        notional:
          preview.notional,

        orderId:
          fingerprint(
            preview.orderId
          ),

        masterAccount:
          fingerprint(
            preview
              .masterAccountPubkey
          ),

        signerAgent:
          fingerprint(
            preview
              .signerAgentPubkey
          ),

        orderIdValid:
          preview.orderIdValid,

        networkSubmission:
          preview.networkSubmission,

        signaturePersisted:
          preview.signaturePersisted,

        privateKeyPrinted:
          preview.privateKeyPrinted,
      },
    ]);

    logger.info(
      {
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

        orderId:
          fingerprint(
            preview.orderId
          ),

        orderBookRequestDurationMs:
          preview
            .orderBookRequestDurationMs,

        previewPath,
      },
      "Bulk testnet ALO order validated and agent-signed locally. No order was submitted."
    );
  } finally {
    agentSecret = "";
  }
}

void main().catch(
  (error: unknown) => {
    const message =
      error instanceof Error
        ? error.message
        : "Unknown ALO order preview error.";

    console.error(
      `[ALO ORDER PREVIEW ERROR] ${message}`
    );

    process.exitCode = 1;
  }
);







