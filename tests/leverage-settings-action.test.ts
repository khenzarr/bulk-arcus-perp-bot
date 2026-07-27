import {
  describe,
  expect,
  it,
} from "vitest";

import {
  inspectLeverageSettingsActions,
} from "../src/risk/leverage-settings-action.js";

function validAction(
  leverage:
    2 |
    3 =
      2
): string {
  return JSON.stringify([
    {
      updateUserSettings: {
        m: {
          "BTC-USD":
            leverage,
        },
      },
    },
  ]);
}

describe(
  "Native leverage settings action inspection",
  () => {
    it(
      "accepts the exact native BTC-USD 2x action",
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
          "updateUserSettings",
        ]);

        expect(
          result
            .symbolPaths
        ).toEqual([
          "$[0].updateUserSettings.m.BTC-USD",
        ]);

        expect(
          result
            .leveragePaths
        ).toEqual([
          "$[0].updateUserSettings.m.BTC-USD",
        ]);

        expect(
          result
            .actionBytes
        ).toBe(
          44
        );
      }
    );

    it(
      "produces the observed deterministic native digest",
      () => {
        const result =
          inspectLeverageSettingsActions(
            validAction(),
            "BTC-USD",
            2
          );

        expect(
          result.actionDigest
        ).toBe(
          "2678afe673be49ce5dfff05593475d9baf00592a91009bc95522f8b2ca178ddb"
        );
      }
    );

    it(
      "accepts the same native structure for an allowed 3x target",
      () => {
        const result =
          inspectLeverageSettingsActions(
            validAction(
              3
            ),
            "BTC-USD",
            3
          );

        expect(
          result.actions[0]
            .updateUserSettings
            .m[
              "BTC-USD"
            ]
        ).toBe(
          3
        );
      }
    );

    it(
      "rejects a wrong market key",
      () => {
        expect(
          () =>
            inspectLeverageSettingsActions(
              JSON.stringify([
                {
                  updateUserSettings: {
                    m: {
                      "ETH-USD":
                        2,
                    },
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
              validAction(
                3
              ),
              "BTC-USD",
              2
            )
        ).toThrow(
          "requested value"
        );
      }
    );

    it(
      "rejects multiple markets or any extra structure",
      () => {
        expect(
          () =>
            inspectLeverageSettingsActions(
              JSON.stringify([
                {
                  updateUserSettings: {
                    m: {
                      "BTC-USD":
                        2,

                      "ETH-USD":
                        2,
                    },
                  },
                },
              ]),
              "BTC-USD",
              2
            )
        ).toThrow(
          "exactly one market"
        );

        expect(
          () =>
            inspectLeverageSettingsActions(
              JSON.stringify([
                {
                  updateUserSettings: {
                    m: {
                      "BTC-USD":
                        2,
                    },

                    extra:
                      true,
                  },
                },
              ]),
              "BTC-USD",
              2
            )
        ).toThrow();

        expect(
          () =>
            inspectLeverageSettingsActions(
              JSON.stringify([
                {
                  updateUserSettings: {
                    m: {
                      "BTC-USD":
                        2,
                    },
                  },

                  extra:
                    true,
                },
              ]),
              "BTC-USD",
              2
            )
        ).toThrow();

        expect(
          () =>
            inspectLeverageSettingsActions(
              JSON.stringify([
                {
                  updateUserSettings: {
                    m: {
                      "BTC-USD":
                        2,
                    },
                  },
                },
                {
                  updateUserSettings: {
                    m: {
                      "BTC-USD":
                        2,
                    },
                  },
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