import {
  existsSync,
  readFileSync,
  statSync,
} from "node:fs";

import {
  resolve,
} from "node:path";

import {
  z,
} from "zod";

import type {
  BulkLiveDashboardState,
} from "./bulk-live-dashboard.js";

const numericTextSchema =
  z.union([
    z.string(),
    z.number(),
  ]).transform(
    (value) =>
      String(value)
  );

const previewSchema =
  z.object({
    createdAt:
      z.string().optional(),

    symbol:
      z.string().optional(),

    side:
      z.enum([
        "BUY",
        "SELL",
      ]).optional(),

    timeInForce:
      z.string().optional(),

    price:
      numericTextSchema.optional(),

    size:
      numericTextSchema.optional(),

    notional:
      numericTextSchema.optional(),

    distanceReference:
      z.string().optional(),

    distanceFromReferenceBps:
      numericTextSchema.optional(),

    distanceBps:
      numericTextSchema.optional(),

    masterAccountPubkey:
      z.string().optional(),

    signerAgentPubkey:
      z.string().optional(),

    orderIdValid:
      z.boolean().optional(),

    networkSubmission:
      z.boolean().optional(),

    signaturePersisted:
      z.boolean().optional(),

    privateKeyPrinted:
      z.boolean().optional(),
  }).passthrough();

const preflightSchema =
  z.object({
    createdAt:
      z.string().optional(),

    readyForTestnetSubmit:
      z.boolean().optional(),

    accountPubkey:
      z.string().optional(),

    agentPubkey:
      z.string().optional(),

    totalBalance:
      numericTextSchema.optional(),

    availableBalance:
      numericTextSchema.optional(),

    marginUsed:
      numericTextSchema.optional(),

    positionCount:
      z.number().int().nonnegative().optional(),

    fullAccountOpenOrderCount:
      z.number().int().nonnegative().optional(),

    openOrdersQueryCount:
      z.number().int().nonnegative().optional(),

    agentAuthorized:
      z.boolean().optional(),

    symbol:
      z.string().optional(),

    side:
      z.enum([
        "BUY",
        "SELL",
      ]).optional(),

    timeInForce:
      z.string().optional(),

    price:
      numericTextSchema.optional(),

    freshBestBid:
      numericTextSchema.optional(),

    freshBestAsk:
      numericTextSchema.optional(),

    freshDistanceBps:
      numericTextSchema.optional(),

    btcLeverage:
      numericTextSchema.optional(),

    privateKeyLoaded:
      z.boolean().optional(),

    signatureCreated:
      z.boolean().optional(),

    networkSubmission:
      z.boolean().optional(),
  }).passthrough();

const soakSchema =
  z.object({
    completedAt:
      z.string().optional(),

    configuredCycles:
      z.number().int().nonnegative().optional(),

    completedCycles:
      z.number().int().nonnegative().optional(),

    orderPostCount:
      z.number().int().nonnegative().optional(),

    cancelPostCount:
      z.number().int().nonnegative().optional(),

    lifecycleEvidenceUnchanged:
      z.boolean().optional(),

    privateKeyPersisted:
      z.boolean().optional(),

    signaturePersisted:
      z.boolean().optional(),

    networkSubmission:
      z.boolean().optional(),

    succeeded:
      z.boolean().optional(),
  }).passthrough();

type JsonReadResult<T> = {
  data: T | null;
  updatedAt: string | null;
  error: string | null;
};

export type DashboardSnapshotInput = {
  stateDirectory?: string | undefined;
  botMode: string;
  tradingEnabled: boolean;
  now?: Date | undefined;
  live?: BulkLiveDashboardState | null | undefined;
};

export type DashboardSnapshot = {
  generatedAt: string;

  safety: {
    localhostOnly: true;
    readOnlyDashboard: true;
    botMode: string;
    tradingEnabled: boolean;
    killSwitchActive: boolean;
    observedNetworkSubmission: boolean;
    executionAllowed: false;
  };

  live: {
    status:
      | "disabled"
      | "starting"
      | "ok"
      | "stale"
      | "error";

    pollIntervalMs: number | null;
    lastAttemptAt: string | null;
    lastSuccessAt: string | null;
    dataAgeMs: number | null;
    requestDurationMs: number | null;
    error: string | null;
    readOnlyNetworkRequests: boolean | null;
    signedRequest: boolean | null;
    privateKeyLoaded: boolean | null;
    signatureCreated: boolean | null;
    tradingAction: boolean | null;
    networkSubmission: boolean | null;
  };

  account: {
    source:
      | "live"
      | "evidence";

    masterAccount: string | null;
    signerAgent: string | null;
    totalBalance: string | null;
    availableBalance: string | null;
    marginUsed: string | null;
    notional: string | null;
    positions: number | null;
    openOrders: number | null;
    agentAuthorized: boolean | null;
    authorizedAgentCount: number | null;
    currentLeverage: string | null;
    evidenceUpdatedAt: string | null;
  };

  liveMarket: {
    symbol: string | null;
    status: string | null;
    bestBid: string | null;
    bestAsk: string | null;
    midPrice: string | null;
    spread: string | null;
    spreadBps: string | null;
    snapshotAgeMs: number | null;
    maxLeverage: number | null;
  };

  market: {
    symbol: string | null;
    side: "BUY" | "SELL" | null;
    timeInForce: string | null;
    price: string | null;
    size: string | null;
    notional: string | null;
    bestBid: string | null;
    bestAsk: string | null;
    distanceReference: string | null;
    distanceBps: string | null;
    candidateCreatedAt: string | null;
  };

  positions: unknown[];
  openOrders: unknown[];

  shadow: {
    readyForTestnetSubmit: boolean | null;
    configuredCycles: number | null;
    completedCycles: number | null;
    orderPostCount: number | null;
    cancelPostCount: number | null;
    lifecycleEvidenceUnchanged: boolean | null;
    networkSubmission: boolean | null;
    succeeded: boolean | null;
    completedAt: string | null;
  };

  risk: {
    profile: "conservative-v1-draft";
    enforcement: "dashboard-observation-only";
    status: "BLOCKED";
    allowedLeverage: readonly [2, 3];
    currentLeverage: string | null;
    leverageAllowed: boolean;
    minLongLiquidationDistancePct: 30;
    minShortLiquidationDistancePct: 50;
    liquidationDistanceAvailable: false;
    executionAllowed: false;
    violations: string[];
  };

  sources: {
    preview: string;
    preflight: string;
    soak: string;
    errors: string[];
  };
};

function readJson<T>(
  path: string,
  schema: z.ZodType<T>
): JsonReadResult<T> {
  if (
    !existsSync(
      path
    )
  ) {
    return {
      data:
        null,

      updatedAt:
        null,

      error:
        "file-not-found",
    };
  }

  try {
    const payload =
      JSON.parse(
        readFileSync(
          path,
          "utf8"
        )
      ) as unknown;

    return {
      data:
        schema.parse(
          payload
        ),

      updatedAt:
        statSync(
          path
        ).mtime.toISOString(),

      error:
        null,
    };
  } catch (
    error: unknown
  ) {
    return {
      data:
        null,

      updatedAt:
        null,

      error:
        error instanceof Error
          ? error.message
          : "unknown-json-read-error",
    };
  }
}

function maskIdentifier(
  value: string | undefined
): string | null {
  if (
    value === undefined ||
    value.length === 0
  ) {
    return null;
  }

  if (
    value.length <= 16
  ) {
    return `${value.slice(
      0,
      4
    )}...`;
  }

  return `${value.slice(
    0,
    8
  )}...${value.slice(
    -8
  )}`;
}

function parseLeverage(
  value: string | undefined
): number | null {
  if (
    value === undefined
  ) {
    return null;
  }

  const parsed =
    Number(value);

  return Number.isFinite(
    parsed
  )
    ? parsed
    : null;
}

export function buildDashboardSnapshot(
  input: DashboardSnapshotInput
): DashboardSnapshot {
  const stateDirectory =
    resolve(
      input.stateDirectory ??
        ".state"
    );

  const previewPath =
    resolve(
      stateDirectory,
      "bulk-testnet-alo-order-preview.json"
    );

  const preflightPath =
    resolve(
      stateDirectory,
      "bulk-testnet-alo-preflight.json"
    );

  const soakPath =
    resolve(
      stateDirectory,
      "bulk-testnet-shadow-soak.json"
    );

  const killSwitchPath =
    resolve(
      stateDirectory,
      "BULK_KILL_SWITCH"
    );

  const preview =
    readJson(
      previewPath,
      previewSchema
    );

  const preflight =
    readJson(
      preflightPath,
      preflightSchema
    );

  const soak =
    readJson(
      soakPath,
      soakSchema
    );

  const liveState =
    input.live ??
    null;

  const liveData =
    liveState
      ?.data ??
    null;

  const killSwitchActive =
    existsSync(
      killSwitchPath
    );

  const observedNetworkSubmission =
    preview.data
      ?.networkSubmission ===
        true ||
    preflight.data
      ?.networkSubmission ===
        true ||
    soak.data
      ?.networkSubmission ===
        true ||
    Boolean(
      liveData
        ?.safety
        .networkSubmission
    );

  const currentLeverage =
    liveData
      ?.account
      .currentLeverage ??
    preflight.data
      ?.btcLeverage;

  const parsedLeverage =
    parseLeverage(
      currentLeverage ??
      undefined
    );

  const leverageAllowed =
    parsedLeverage === 2 ||
    parsedLeverage === 3;

  const violations:
    string[] = [];

  if (
    input.botMode ===
    "execute"
  ) {
    violations.push(
      "execute-mode-active"
    );
  }

  if (
    input.tradingEnabled
  ) {
    violations.push(
      "global-trading-enabled"
    );
  }

  if (
    !killSwitchActive
  ) {
    violations.push(
      "kill-switch-inactive"
    );
  }

  if (
    observedNetworkSubmission
  ) {
    violations.push(
      "network-submission-detected"
    );
  }

  if (
    liveState !== null &&
    liveState.status !==
      "ok"
  ) {
    violations.push(
      `live-account-data-${liveState.status}`
    );
  }

  if (
    currentLeverage ===
      undefined ||
    currentLeverage ===
      null
  ) {
    violations.push(
      "current-leverage-unavailable"
    );
  } else if (
    !leverageAllowed
  ) {
    violations.push(
      "current-leverage-not-allowed"
    );
  }

  violations.push(
    "liquidation-distance-unavailable"
  );

  const sourceErrors =
    [
      preview.error === null
        ? null
        : `preview: ${preview.error}`,

      preflight.error === null
        ? null
        : `preflight: ${preflight.error}`,

      soak.error === null
        ? null
        : `soak: ${soak.error}`,

      liveState
        ?.error ===
        null ||
      liveState ===
        null
        ? null
        : `live: ${liveState.error}`,
    ].filter(
      (
        value
      ): value is string =>
        value !== null
    );

  const now =
    input.now ??
    new Date();

  const lastSuccessMs =
    liveState
      ?.lastSuccessAt ===
        null ||
    liveState ===
      null
      ? null
      : Date.parse(
          liveState.lastSuccessAt
        );

  const dataAgeMs =
    lastSuccessMs === null ||
    !Number.isFinite(
      lastSuccessMs
    )
      ? null
      : Math.max(
          0,
          now.getTime() -
          lastSuccessMs
        );

  return {
    generatedAt:
      now.toISOString(),

    safety: {
      localhostOnly:
        true,

      readOnlyDashboard:
        true,

      botMode:
        input.botMode,

      tradingEnabled:
        input.tradingEnabled,

      killSwitchActive,

      observedNetworkSubmission,

      executionAllowed:
        false,
    },

    live: {
      status:
        liveState
          ?.status ??
        "disabled",

      pollIntervalMs:
        liveState
          ?.pollIntervalMs ??
        null,

      lastAttemptAt:
        liveState
          ?.lastAttemptAt ??
        null,

      lastSuccessAt:
        liveState
          ?.lastSuccessAt ??
        null,

      dataAgeMs,

      requestDurationMs:
        liveData
          ?.requestDurationMs ??
        null,

      error:
        liveState
          ?.error ??
        null,

      readOnlyNetworkRequests:
        liveData
          ?.safety
          .readOnlyNetworkRequests ??
        null,

      signedRequest:
        liveData
          ?.safety
          .signedRequest ??
        null,

      privateKeyLoaded:
        liveData
          ?.safety
          .privateKeyLoaded ??
        null,

      signatureCreated:
        liveData
          ?.safety
          .signatureCreated ??
        null,

      tradingAction:
        liveData
          ?.safety
          .tradingAction ??
        null,

      networkSubmission:
        liveData
          ?.safety
          .networkSubmission ??
        null,
    },

    account: {
      source:
        liveData ===
        null
          ? "evidence"
          : "live",

      masterAccount:
        maskIdentifier(
          liveData
            ?.account
            .accountPubkey ??
          preflight.data
            ?.accountPubkey ??
          preview.data
            ?.masterAccountPubkey
        ),

      signerAgent:
        maskIdentifier(
          liveData
            ?.account
            .agentPubkey ??
          preflight.data
            ?.agentPubkey ??
          preview.data
            ?.signerAgentPubkey
        ),

      totalBalance:
        liveData
          ?.account
          .totalBalance ??
        preflight.data
          ?.totalBalance ??
        null,

      availableBalance:
        liveData
          ?.account
          .availableBalance ??
        preflight.data
          ?.availableBalance ??
        null,

      marginUsed:
        liveData
          ?.account
          .marginUsed ??
        preflight.data
          ?.marginUsed ??
        null,

      notional:
        liveData
          ?.account
          .notional ??
        null,

      positions:
        liveData
          ?.account
          .positionCount ??
        preflight.data
          ?.positionCount ??
        null,

      openOrders:
        liveData
          ?.account
          .openOrdersQueryCount ??
        preflight.data
          ?.openOrdersQueryCount ??
        preflight.data
          ?.fullAccountOpenOrderCount ??
        null,

      agentAuthorized:
        liveData
          ?.account
          .agentAuthorized ??
        preflight.data
          ?.agentAuthorized ??
        null,

      authorizedAgentCount:
        liveData
          ?.account
          .authorizedAgentCount ??
        null,

      currentLeverage:
        currentLeverage ??
        null,

      evidenceUpdatedAt:
        liveData
          ?.fetchedAt ??
        preflight.updatedAt,
    },

    liveMarket: {
      symbol:
        liveData
          ?.market
          .symbol ??
        null,

      status:
        liveData
          ?.market
          .status ??
        null,

      bestBid:
        liveData
          ?.market
          .bestBid ??
        null,

      bestAsk:
        liveData
          ?.market
          .bestAsk ??
        null,

      midPrice:
        liveData
          ?.market
          .midPrice ??
        null,

      spread:
        liveData
          ?.market
          .spread ??
        null,

      spreadBps:
        liveData
          ?.market
          .spreadBps ??
        null,

      snapshotAgeMs:
        liveData
          ?.market
          .snapshotAgeMs ??
        null,

      maxLeverage:
        liveData
          ?.market
          .maxLeverage ??
        null,
    },

    market: {
      symbol:
        preflight.data
          ?.symbol ??
        preview.data
          ?.symbol ??
        null,

      side:
        preflight.data
          ?.side ??
        preview.data
          ?.side ??
        null,

      timeInForce:
        preflight.data
          ?.timeInForce ??
        preview.data
          ?.timeInForce ??
        null,

      price:
        preflight.data
          ?.price ??
        preview.data
          ?.price ??
        null,

      size:
        preview.data
          ?.size ??
        null,

      notional:
        preview.data
          ?.notional ??
        null,

      bestBid:
        preflight.data
          ?.freshBestBid ??
        null,

      bestAsk:
        preflight.data
          ?.freshBestAsk ??
        null,

      distanceReference:
        preview.data
          ?.distanceReference ??
        null,

      distanceBps:
        preview.data
          ?.distanceFromReferenceBps ??
        preview.data
          ?.distanceBps ??
        preflight.data
          ?.freshDistanceBps ??
        null,

      candidateCreatedAt:
        preview.data
          ?.createdAt ??
        null,
    },

    positions:
      liveData
        ?.positions ??
      [],

    openOrders:
      liveData
        ?.openOrders ??
      [],

    shadow: {
      readyForTestnetSubmit:
        preflight.data
          ?.readyForTestnetSubmit ??
        null,

      configuredCycles:
        soak.data
          ?.configuredCycles ??
        null,

      completedCycles:
        soak.data
          ?.completedCycles ??
        null,

      orderPostCount:
        soak.data
          ?.orderPostCount ??
        null,

      cancelPostCount:
        soak.data
          ?.cancelPostCount ??
        null,

      lifecycleEvidenceUnchanged:
        soak.data
          ?.lifecycleEvidenceUnchanged ??
        null,

      networkSubmission:
        soak.data
          ?.networkSubmission ??
        null,

      succeeded:
        soak.data
          ?.succeeded ??
        null,

      completedAt:
        soak.data
          ?.completedAt ??
        null,
    },

    risk: {
      profile:
        "conservative-v1-draft",

      enforcement:
        "dashboard-observation-only",

      status:
        "BLOCKED",

      allowedLeverage:
        [
          2,
          3,
        ],

      currentLeverage:
        currentLeverage ??
        null,

      leverageAllowed,

      minLongLiquidationDistancePct:
        30,

      minShortLiquidationDistancePct:
        50,

      liquidationDistanceAvailable:
        false,

      executionAllowed:
        false,

      violations,
    },

    sources: {
      preview:
        previewPath,

      preflight:
        preflightPath,

      soak:
        soakPath,

      errors:
        sourceErrors,
    },
  };
}