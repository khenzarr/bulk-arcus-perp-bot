import {
  describe,
  expect,
  it,
} from "vitest";

import {
  BulkLiveDashboardPoller,
  sanitizeForDashboard,
  type BulkLiveDashboardData,
} from "../src/dashboard/bulk-live-dashboard.js";

function createLiveData():
  BulkLiveDashboardData {
  return {
    fetchedAt:
      "2026-07-27T10:30:00.000Z",

    requestDurationMs:
      45,

    account: {
      kind:
        "MasterEOA",

      accountPubkey:
        "account",

      agentPubkey:
        "agent",

      totalBalance:
        "1000",

      availableBalance:
        "1000",

      marginUsed:
        "0",

      notional:
        "0",

      positionCount:
        0,

      fullAccountOpenOrderCount:
        0,

      openOrdersQueryCount:
        0,

      authorizedAgentCount:
        1,

      agentAuthorized:
        true,

      currentLeverage:
        "40",

      accountQueryDurationMs:
        12,

      openOrdersQueryDurationMs:
        13,
    },

    market: {
      symbol:
        "BTC-USD",

      status:
        "TRADING",

      bestBid:
        "65000",

      bestAsk:
        "65000.5",

      midPrice:
        "65000.25",

      spread:
        "0.5",

      spreadBps:
        "0.0769",

      snapshotAgeMs:
        25,

      l2QueryDurationMs:
        20,

      maxLeverage:
        40,
    },

    positions:
      [],

    openOrders:
      [],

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

describe(
  "Bulk live dashboard",
  () => {
    it(
      "redacts sensitive-looking fields from account details",
      () => {
        const sanitized =
          sanitizeForDashboard({
            symbol:
              "BTC-USD",

            privateKey:
              "do-not-expose",

            signature:
              "do-not-expose",

            nested: {
              mnemonic:
                "do-not-expose",

              size:
                "1",
            },
          });

        const serialized =
          JSON.stringify(
            sanitized
          );

        expect(
          serialized
        ).toContain(
          "BTC-USD"
        );

        expect(
          serialized
        ).toContain(
          "\"size\":\"1\""
        );

        expect(
          serialized
        ).not.toContain(
          "do-not-expose"
        );
      }
    );

    it(
      "keeps the last good data when a later poll fails",
      async () => {
        let attempts =
          0;

        const poller =
          new BulkLiveDashboardPoller({
            baseUrl:
              "https://exchange-api.bulk.trade/api/v1",

            timeoutMs:
              5000,

            symbol:
              "BTC-USD",

            l2Levels:
              10,

            stateDirectory:
              ".state",

            pollIntervalMs:
              5000,

            fetchData:
              async () => {
                attempts += 1;

                if (
                  attempts === 1
                ) {
                  return createLiveData();
                }

                throw new Error(
                  "temporary failure"
                );
              },
          });

        await poller.refresh();

        expect(
          poller
            .getState()
            .status
        ).toBe(
          "ok"
        );

        await poller.refresh();

        const state =
          poller.getState();

        expect(
          state.status
        ).toBe(
          "stale"
        );

        expect(
          state.data
            ?.account
            .totalBalance
        ).toBe(
          "1000"
        );

        expect(
          state.error
        ).toBe(
          "temporary failure"
        );
      }
    );
  }
);