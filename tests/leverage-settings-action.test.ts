import {
  describe,
  expect,
  it,
} from "vitest";

import {
  inspectLeverageSettingsActions,
} from "../src/risk/leverage-settings-action.js";

function validAction():
  string {
  return JSON.stringify([
    {
      userSettings: {
        maxLeverage: [
          {
            symbol:
              "BTC-USD",

            leverage:
              2,
          },
        ],
      },
    },
  ]);
}

describe(
  "Leverage settings action inspection",
  () => {
    it(
      "accepts one exact BTC-USD 2x settings action",
      () => {
        const result =
          inspectLeverageSettingsActions(
            validAction(),
            "BTC-USD",
            2
          );

        expect(
          result
            .topLevelActionKeys
        ).toEqual([
          "userSettings",
        ]);

        expect(
          result
            .symbolPaths
            .length
        ).toBeGreaterThan(
          0
        );

        expect(
          result
            .leveragePaths
            .length
        ).toBeGreaterThan(
          0
        );
      }
    );

    it(
      "produces a deterministic canonical digest",
      () => {
        const first =
          inspectLeverageSettingsActions(
            validAction(),
            "BTC-USD",
            2
          );

        const second =
          inspectLeverageSettingsActions(
            validAction(),
            "BTC-USD",
            2
          );

        expect(
          first.actionDigest
        ).toBe(
          second.actionDigest
        );

        expect(
          first.actionDigest
        ).toMatch(
          /^[a-f0-9]{64}$/
        );
      }
    );

    it(
      "rejects a missing BTC-USD symbol",
      () => {
        expect(
          () =>
            inspectLeverageSettingsActions(
              JSON.stringify([
                {
                  userSettings: {
                    leverage:
                      2,
                  },
                },
              ]),
              "BTC-USD",
              2
            )
        ).toThrow(
          "BTC-USD"
        );
      }
    );

    it(
      "rejects a wrong leverage value",
      () => {
        expect(
          () =>
            inspectLeverageSettingsActions(
              JSON.stringify([
                {
                  userSettings: {
                    symbol:
                      "BTC-USD",

                    leverage:
                      3,
                  },
                },
              ]),
              "BTC-USD",
              2
            )
        ).toThrow(
          "leverage value"
        );
      }
    );

    it(
      "rejects multiple or structurally ambiguous actions",
      () => {
        expect(
          () =>
            inspectLeverageSettingsActions(
              JSON.stringify([
                {
                  first: {
                    symbol:
                      "BTC-USD",

                    leverage:
                      2,
                  },

                  second:
                    true,
                },
              ]),
              "BTC-USD",
              2
            )
        ).toThrow(
          "one top-level action"
        );

        expect(
          () =>
            inspectLeverageSettingsActions(
              JSON.stringify([
                {
                  userSettings: {
                    symbol:
                      "BTC-USD",

                    leverage:
                      2,
                  },
                },
                {
                  extra:
                    true,
                },
              ]),
              "BTC-USD",
              2
            )
        ).toThrow();
      }
    );
  }
);