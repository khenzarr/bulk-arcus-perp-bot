import {
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";

import {
  tmpdir,
} from "node:os";

import {
  join,
} from "node:path";

import {
  describe,
  expect,
  it,
} from "vitest";

import {
  buildDashboardSnapshot,
} from "../src/dashboard/dashboard-snapshot.js";

describe(
  "live dashboard snapshot",
  () => {
    it(
      "prefers live account data while keeping execution blocked",
      () => {
        const stateDirectory =
          mkdtempSync(
            join(
              tmpdir(),
              "bulk-live-snapshot-"
            )
          );

        try {
          writeFileSync(
            join(
              stateDirectory,
              "BULK_KILL_SWITCH"
            ),
            "",
            "utf8"
          );

          const snapshot =
            buildDashboardSnapshot({
              stateDirectory,

              botMode:
                "read-only",

              tradingEnabled:
                false,

              now:
                new Date(
                  "2026-07-27T10:30:02.000Z"
                ),

              live: {
                status:
                  "ok",

                pollIntervalMs:
                  5000,

                lastAttemptAt:
                  "2026-07-27T10:30:00.000Z",

                lastSuccessAt:
                  "2026-07-27T10:30:00.000Z",

                error:
                  null,

                data: {
                  fetchedAt:
                    "2026-07-27T10:30:00.000Z",

                  requestDurationMs:
                    50,

                  account: {
                    kind:
                      "MasterEOA",

                    accountPubkey:
                      "MASTER_ACCOUNT_PUBLIC_IDENTIFIER",

                    agentPubkey:
                      "AGENT_PUBLIC_IDENTIFIER",

                    totalBalance:
                      "1001",

                    availableBalance:
                      "998",

                    marginUsed:
                      "3",

                    notional:
                      "6",

                    positionCount:
                      1,

                    fullAccountOpenOrderCount:
                      1,

                    openOrdersQueryCount:
                      1,

                    authorizedAgentCount:
                      1,

                    agentAuthorized:
                      true,

                    currentLeverage:
                      "2",

                    accountQueryDurationMs:
                      20,

                    openOrdersQueryDurationMs:
                      21,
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
                      22,

                    maxLeverage:
                      40,
                  },

                  positions: [
                    {
                      symbol:
                        "BTC-USD",
                    },
                  ],

                  openOrders: [
                    {
                      symbol:
                        "BTC-USD",
                    },
                  ],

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
                },
              },
            });

          expect(
            snapshot
              .account
              .source
          ).toBe(
            "live"
          );

          expect(
            snapshot
              .account
              .availableBalance
          ).toBe(
            "998"
          );

          expect(
            snapshot
              .live
              .dataAgeMs
          ).toBe(
            2000
          );

          expect(
            snapshot
              .liveMarket
              .bestBid
          ).toBe(
            "65000"
          );

          expect(
            snapshot
              .risk
              .leverageAllowed
          ).toBe(
            true
          );

          expect(
            snapshot
              .risk
              .executionAllowed
          ).toBe(
            false
          );

          expect(
            snapshot
              .safety
              .observedNetworkSubmission
          ).toBe(
            false
          );

          expect(
            JSON.stringify(
              snapshot
            )
          ).not.toContain(
            "MASTER_ACCOUNT_PUBLIC_IDENTIFIER"
          );
        } finally {
          rmSync(
            stateDirectory,
            {
              recursive:
                true,

              force:
                true,
            }
          );
        }
      }
    );
  }
);