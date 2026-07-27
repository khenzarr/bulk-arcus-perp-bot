import {
  existsSync,
  readFileSync,
} from "node:fs";

import {
  resolve,
} from "node:path";

import {
  validatePubkey,
} from "bulk-keychain";

import {
  z,
} from "zod";

import {
  BulkAccountReadClient,
} from "../adapters/bulk/bulk-account-read-client.js";

import {
  BulkHttpClient,
} from "../adapters/bulk/bulk-http-client.js";

import {
  summarizeOrderBook,
} from "../market-data/order-book-summary.js";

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

const blockedKeyPattern =
  /private|secret|mnemonic|seed|signature|signedpayload|keystore|authorization/i;

export type BulkLiveDashboardFetchOptions = {
  baseUrl: string;
  timeoutMs: number;
  symbol: string;
  l2Levels: number;
  stateDirectory?: string | undefined;
};

export type BulkLiveDashboardData = {
  fetchedAt: string;
  requestDurationMs: number;

  account: {
    kind: string;
    accountPubkey: string;
    agentPubkey: string;
    totalBalance: string;
    availableBalance: string;
    marginUsed: string;
    notional: string;
    positionCount: number;
    fullAccountOpenOrderCount: number;
    openOrdersQueryCount: number;
    authorizedAgentCount: number;
    agentAuthorized: boolean;
    currentLeverage: string | null;
    accountQueryDurationMs: number;
    openOrdersQueryDurationMs: number;
  };

  market: {
    symbol: string;
    status: string;
    bestBid: string;
    bestAsk: string;
    midPrice: string;
    spread: string;
    spreadBps: string;
    snapshotAgeMs: number;
    l2QueryDurationMs: number;
    maxLeverage: number;
  };

  positions: unknown[];
  openOrders: unknown[];

  safety: {
    readOnlyNetworkRequests: true;
    signedRequest: false;
    privateKeyLoaded: false;
    signatureCreated: false;
    tradingAction: false;
    networkSubmission: false;
  };
};

export type BulkLiveDashboardState = {
  status:
    | "starting"
    | "ok"
    | "stale"
    | "error";

  pollIntervalMs: number;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  error: string | null;
  data: BulkLiveDashboardData | null;
};

export type BulkLiveDashboardPollerOptions =
  BulkLiveDashboardFetchOptions & {
    pollIntervalMs: number;

    fetchData?:
      (
        options:
          BulkLiveDashboardFetchOptions
      ) => Promise<
        BulkLiveDashboardData
      >;
  };

function asRecord(
  value: unknown
): Record<
  string,
  unknown
> | null {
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

  return value as Record<
    string,
    unknown
  >;
}

export function sanitizeForDashboard(
  value: unknown,
  depth = 0
): unknown {
  if (
    depth > 5
  ) {
    return "[max-depth]";
  }

  if (
    value === null ||
    typeof value ===
      "boolean" ||
    typeof value ===
      "number"
  ) {
    return value;
  }

  if (
    typeof value ===
    "string"
  ) {
    return value.length <= 256
      ? value
      : `${value.slice(
          0,
          253
        )}...`;
  }

  if (
    Array.isArray(
      value
    )
  ) {
    return value
      .slice(
        0,
        50
      )
      .map(
        (entry) =>
          sanitizeForDashboard(
            entry,
            depth + 1
          )
      );
  }

  const record =
    asRecord(
      value
    );

  if (
    record === null
  ) {
    return String(
      value
    );
  }

  const safe:
    Record<
      string,
      unknown
    > = {};

  for (
    const [
      key,
      entry,
    ] of Object.entries(
      record
    )
  ) {
    if (
      blockedKeyPattern.test(
        key
      )
    ) {
      continue;
    }

    safe[key] =
      sanitizeForDashboard(
        entry,
        depth + 1
      );
  }

  return safe;
}

function readIdentity(
  stateDirectory: string
): z.infer<
  typeof identitySchema
> {
  const identityPath =
    resolve(
      stateDirectory,
      "bulk-testnet-identity.json"
    );

  const identity =
    identitySchema.parse(
      JSON.parse(
        readFileSync(
          identityPath,
          "utf8"
        )
      ) as unknown
    );

  if (
    !validatePubkey(
      identity.accountPubkey
    )
  ) {
    throw new Error(
      "Saved Bulk account public key is invalid."
    );
  }

  if (
    !validatePubkey(
      identity.agentPubkey
    )
  ) {
    throw new Error(
      "Saved Bulk agent public key is invalid."
    );
  }

  return identity;
}

function assertReadOnlyState(
  stateDirectory: string
): void {
  const killSwitchPath =
    resolve(
      stateDirectory,
      "BULK_KILL_SWITCH"
    );

  if (
    !existsSync(
      killSwitchPath
    )
  ) {
    throw new Error(
      "Live dashboard polling requires BULK_KILL_SWITCH to remain active."
    );
  }
}

export async function fetchBulkLiveDashboardData(
  options: BulkLiveDashboardFetchOptions
): Promise<
  BulkLiveDashboardData
> {
  const stateDirectory =
    resolve(
      options.stateDirectory ??
        ".state"
    );

  assertReadOnlyState(
    stateDirectory
  );

  const expectedBaseUrl =
    "https://exchange-api.bulk.trade/api/v1";

  const configuredBaseUrl =
    options.baseUrl.replace(
      /\/+$/,
      ""
    );

  if (
    configuredBaseUrl !==
    expectedBaseUrl
  ) {
    throw new Error(
      "Live dashboard polling refuses an unexpected Bulk HTTP endpoint."
    );
  }

  const identity =
    readIdentity(
      stateDirectory
    );

  const accountClient =
    new BulkAccountReadClient({
      baseUrl:
        configuredBaseUrl,

      timeoutMs:
        options.timeoutMs,
    });

  const marketClient =
    new BulkHttpClient({
      baseUrl:
        configuredBaseUrl,

      timeoutMs:
        options.timeoutMs,
    });

  const startedAtMs =
    Date.now();

  const [
    fullAccountResult,
    openOrdersResult,
    markets,
    orderBook,
  ] =
    await Promise.all([
      accountClient
        .getFullAccount(
          identity.accountPubkey
        ),

      accountClient
        .getOpenOrders(
          identity.accountPubkey
        ),

      marketClient
        .getExchangeInfo(),

      marketClient
        .getL2Book({
          symbol:
            options.symbol,

          levels:
            options.l2Levels,
        }),
    ]);

  const completedAtMs =
    Date.now();

  const selectedMarket =
    markets.find(
      (market) =>
        market.symbol ===
        options.symbol
    );

  if (
    selectedMarket ===
    undefined
  ) {
    throw new Error(
      `Configured market ${options.symbol} was not returned by Bulk.`
    );
  }

  const summary =
    summarizeOrderBook(
      orderBook
    );

  const leverage =
    fullAccountResult
      .data
      .leverageSettings
      .find(
        (entry) =>
          entry.symbol ===
          options.symbol
      )
      ?.leverage ??
    null;

  const agentAuthorized =
    fullAccountResult
      .data
      .authorizedAgentWallets
      .includes(
        identity.agentPubkey
      );

  return {
    fetchedAt:
      new Date(
        completedAtMs
      ).toISOString(),

    requestDurationMs:
      completedAtMs -
      startedAtMs,

    account: {
      kind:
        fullAccountResult
          .data
          .kind,

      accountPubkey:
        identity.accountPubkey,

      agentPubkey:
        identity.agentPubkey,

      totalBalance:
        fullAccountResult
          .data
          .margin
          .totalBalance,

      availableBalance:
        fullAccountResult
          .data
          .margin
          .availableBalance,

      marginUsed:
        fullAccountResult
          .data
          .margin
          .marginUsed,

      notional:
        fullAccountResult
          .data
          .margin
          .notional,

      positionCount:
        fullAccountResult
          .data
          .positions
          .length,

      fullAccountOpenOrderCount:
        fullAccountResult
          .data
          .openOrders
          .length,

      openOrdersQueryCount:
        openOrdersResult
          .data
          .length,

      authorizedAgentCount:
        fullAccountResult
          .data
          .authorizedAgentWallets
          .length,

      agentAuthorized,

      currentLeverage:
        leverage,

      accountQueryDurationMs:
        fullAccountResult
          .requestDurationMs,

      openOrdersQueryDurationMs:
        openOrdersResult
          .requestDurationMs,
    },

    market: {
      symbol:
        summary.symbol,

      status:
        selectedMarket.status,

      bestBid:
        summary.bestBid,

      bestAsk:
        summary.bestAsk,

      midPrice:
        summary.midPrice,

      spread:
        summary.spread,

      spreadBps:
        summary.spreadBps,

      snapshotAgeMs:
        summary.snapshotAgeMs,

      l2QueryDurationMs:
        completedAtMs -
        startedAtMs,

      maxLeverage:
        selectedMarket
          .maxLeverage,
    },

    positions:
      sanitizeForDashboard(
        fullAccountResult
          .data
          .positions
      ) as unknown[],

    openOrders:
      sanitizeForDashboard(
        openOrdersResult
          .data
      ) as unknown[],

    safety: {
      readOnlyNetworkRequests:
        true,

      signedRequest:
        false,

      privateKeyLoaded:
        false,

      signatureCreated:
        false,

      tradingAction:
        false,

      networkSubmission:
        false,
    },
  };
}

export class BulkLiveDashboardPoller {
  readonly #options:
    BulkLiveDashboardPollerOptions;

  readonly #fetchData:
    (
      options:
        BulkLiveDashboardFetchOptions
    ) => Promise<
      BulkLiveDashboardData
    >;

  #timer:
    ReturnType<
      typeof setInterval
    > | null =
      null;

  #running =
    false;

  #state:
    BulkLiveDashboardState;

  constructor(
    options:
      BulkLiveDashboardPollerOptions
  ) {
    this.#options =
      options;

    this.#fetchData =
      options.fetchData ??
      fetchBulkLiveDashboardData;

    this.#state = {
      status:
        "starting",

      pollIntervalMs:
        options.pollIntervalMs,

      lastAttemptAt:
        null,

      lastSuccessAt:
        null,

      error:
        null,

      data:
        null,
    };
  }

  start(): void {
    if (
      this.#timer !==
      null
    ) {
      return;
    }

    void this.refresh();

    this.#timer =
      setInterval(
        () => {
          void this.refresh();
        },
        this.#options
          .pollIntervalMs
      );
  }

  stop(): void {
    if (
      this.#timer ===
      null
    ) {
      return;
    }

    clearInterval(
      this.#timer
    );

    this.#timer =
      null;
  }

  getState():
    BulkLiveDashboardState {
    return this.#state;
  }

  async refresh(): Promise<void> {
    if (
      this.#running
    ) {
      return;
    }

    this.#running =
      true;

    const lastAttemptAt =
      new Date()
        .toISOString();

    try {
      const data =
        await this.#fetchData({
          baseUrl:
            this.#options
              .baseUrl,

          timeoutMs:
            this.#options
              .timeoutMs,

          symbol:
            this.#options
              .symbol,

          l2Levels:
            this.#options
              .l2Levels,

          stateDirectory:
            this.#options
              .stateDirectory,
        });

      this.#state = {
        status:
          "ok",

        pollIntervalMs:
          this.#options
            .pollIntervalMs,

        lastAttemptAt,

        lastSuccessAt:
          data.fetchedAt,

        error:
          null,

        data,
      };
    } catch (
      error: unknown
    ) {
      const message =
        error instanceof Error
          ? error.message
          : "Unknown live dashboard polling error.";

      this.#state = {
        status:
          this.#state.data ===
          null
            ? "error"
            : "stale",

        pollIntervalMs:
          this.#options
            .pollIntervalMs,

        lastAttemptAt,

        lastSuccessAt:
          this.#state
            .lastSuccessAt,

        error:
          message,

        data:
          this.#state.data,
      };
    } finally {
      this.#running =
        false;
    }
  }
}