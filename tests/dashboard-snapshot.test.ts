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
  afterEach,
  describe,
  expect,
  it,
} from "vitest";

import {
  buildDashboardSnapshot,
} from "../src/dashboard/dashboard-snapshot.js";

const temporaryDirectories:
  string[] = [];

function createStateDirectory(): string {
  const directory =
    mkdtempSync(
      join(
        tmpdir(),
        "bulk-dashboard-"
      )
    );

  temporaryDirectories.push(
    directory
  );

  return directory;
}

function writeJson(
  directory: string,
  name: string,
  value: unknown
): void {
  writeFileSync(
    join(
      directory,
      name
    ),
    `${JSON.stringify(
      value,
      null,
      2
    )}\n`,
    "utf8"
  );
}

afterEach(
  () => {
    for (
      const directory of
      temporaryDirectories.splice(
        0
      )
    ) {
      rmSync(
        directory,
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

describe(
  "dashboard snapshot",
  () => {
    it(
      "exposes only masked account identifiers and read-only evidence",
      () => {
        const stateDirectory =
          createStateDirectory();

        writeFileSync(
          join(
            stateDirectory,
            "BULK_KILL_SWITCH"
          ),
          "",
          "utf8"
        );

        writeJson(
          stateDirectory,
          "bulk-testnet-alo-order-preview.json",
          {
            createdAt:
              "2026-07-27T02:04:44.000Z",

            symbol:
              "BTC-USD",

            side:
              "BUY",

            timeInForce:
              "ALO",

            price:
              "64817.782",

            size:
              "0.000031",

            notional:
              "2.00935124",

            distanceReference:
              "bestBid",

            distanceFromReferenceBps:
              "50.0000",

            masterAccountPubkey:
              "MASTER_PUBLIC_KEY_123456789",

            signerAgentPubkey:
              "AGENT_PUBLIC_KEY_987654321",

            networkSubmission:
              false,

            signaturePersisted:
              false,

            privateKeyPrinted:
              false,
          }
        );

        writeJson(
          stateDirectory,
          "bulk-testnet-alo-preflight.json",
          {
            createdAt:
              "2026-07-27T02:04:49.000Z",

            readyForTestnetSubmit:
              true,

            accountPubkey:
              "MASTER_PUBLIC_KEY_123456789",

            agentPubkey:
              "AGENT_PUBLIC_KEY_987654321",

            totalBalance:
              "1000",

            availableBalance:
              "1000",

            marginUsed:
              "0",

            positionCount:
              0,

            fullAccountOpenOrderCount:
              0,

            openOrdersQueryCount:
              0,

            agentAuthorized:
              true,

            symbol:
              "BTC-USD",

            side:
              "BUY",

            timeInForce:
              "ALO",

            price:
              "64817.782",

            freshBestBid:
              "65138",

            freshBestAsk:
              "65138.5",

            freshDistanceBps:
              "49.1599",

            btcLeverage:
              "40",

            privateKeyLoaded:
              false,

            signatureCreated:
              false,

            networkSubmission:
              false,
          }
        );

        writeJson(
          stateDirectory,
          "bulk-testnet-shadow-soak.json",
          {
            configuredCycles:
              50,

            completedCycles:
              50,

            orderPostCount:
              0,

            cancelPostCount:
              0,

            lifecycleEvidenceUnchanged:
              true,

            networkSubmission:
              false,

            succeeded:
              true,
          }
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
                "2026-07-27T05:30:00.000Z"
              ),
          });

        const serialized =
          JSON.stringify(
            snapshot
          );

        expect(
          snapshot
            .safety
            .executionAllowed
        ).toBe(
          false
        );

        expect(
          snapshot
            .market
            .distanceBps
        ).toBe(
          "50.0000"
        );

        expect(
          snapshot
            .account
            .masterAccount
        ).not.toBe(
          "MASTER_PUBLIC_KEY_123456789"
        );

        expect(
          snapshot
            .account
            .signerAgent
        ).not.toBe(
          "AGENT_PUBLIC_KEY_987654321"
        );

        expect(
          serialized
        ).not.toContain(
          "MASTER_PUBLIC_KEY_123456789"
        );

        expect(
          serialized
        ).not.toContain(
          "AGENT_PUBLIC_KEY_987654321"
        );

        expect(
          snapshot
            .shadow
            .orderPostCount
        ).toBe(
          0
        );

        expect(
          snapshot
            .shadow
            .networkSubmission
        ).toBe(
          false
        );
      }
    );

    it(
      "blocks the conservative risk draft when leverage is 40x",
      () => {
        const stateDirectory =
          createStateDirectory();

        writeFileSync(
          join(
            stateDirectory,
            "BULK_KILL_SWITCH"
          ),
          "",
          "utf8"
        );

        writeJson(
          stateDirectory,
          "bulk-testnet-alo-preflight.json",
          {
            btcLeverage:
              "40",

            networkSubmission:
              false,
          }
        );

        const snapshot =
          buildDashboardSnapshot({
            stateDirectory,

            botMode:
              "read-only",

            tradingEnabled:
              false,
          });

        expect(
          snapshot
            .risk
            .status
        ).toBe(
          "BLOCKED"
        );

        expect(
          snapshot
            .risk
            .leverageAllowed
        ).toBe(
          false
        );

        expect(
          snapshot
            .risk
            .violations
        ).toContain(
          "current-leverage-not-allowed"
        );

        expect(
          snapshot
            .risk
            .violations
        ).toContain(
          "liquidation-distance-unavailable"
        );
      }
    );

    it(
      "keeps execution blocked even when leverage is 2x",
      () => {
        const stateDirectory =
          createStateDirectory();

        writeFileSync(
          join(
            stateDirectory,
            "BULK_KILL_SWITCH"
          ),
          "",
          "utf8"
        );

        writeJson(
          stateDirectory,
          "bulk-testnet-alo-preflight.json",
          {
            btcLeverage:
              "2",

            networkSubmission:
              false,
          }
        );

        const snapshot =
          buildDashboardSnapshot({
            stateDirectory,

            botMode:
              "read-only",

            tradingEnabled:
              false,
          });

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
            .risk
            .violations
        ).toEqual(
          [
            "liquidation-distance-unavailable",
          ]
        );
      }
    );
  }
);