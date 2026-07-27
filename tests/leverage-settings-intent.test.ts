import {
  describe,
  expect,
  it,
} from "vitest";

import {
  assertLeverageSettingsIntentMatches,
  buildLeverageSettingsIntentV1,
} from "../src/risk/leverage-settings-intent.js";

function buildIntent(
  targetLeverage:
    2 |
    3 =
      2
) {
  return buildLeverageSettingsIntentV1({
    createdAt:
      "2026-07-27T12:00:00.000Z",

    expiresAt:
      "2026-07-27T12:10:00.000Z",

    accountPubkey:
      "master-account",

    currentLeverage:
      "40",

    targetLeverage,
  });
}

describe(
  "Leverage Settings Intent V1",
  () => {
    it(
      "builds a declarative 40x to 2x preview",
      () => {
        const intent =
          buildIntent();

        expect(
          intent.current
        ).toEqual({
          symbol:
            "BTC-USD",

          leverage:
            "40",
        });

        expect(
          intent.requested
        ).toEqual({
          symbol:
            "BTC-USD",

          leverage:
            2,
        });

        expect(
          intent
            .signerContract
            .method
        ).toBe(
          "signUserSettings"
        );

        expect(
          intent
            .signerContract
            .arguments
        ).toEqual([
          [
            {
              symbol:
                "BTC-USD",

              leverage:
                2,
            },
          ],
        ]);
      }
    );

    it(
      "accepts only 2x and 3x targets",
      () => {
        expect(
          buildIntent(
            2
          )
            .requested
            .leverage
        ).toBe(
          2
        );

        expect(
          buildIntent(
            3
          )
            .requested
            .leverage
        ).toBe(
          3
        );

        expect(
          () =>
            buildLeverageSettingsIntentV1({
              createdAt:
                "2026-07-27T12:00:00.000Z",

              expiresAt:
                "2026-07-27T12:10:00.000Z",

              accountPubkey:
                "master-account",

              currentLeverage:
                "40",

              targetLeverage:
                5 as 2,
            })
        ).toThrow(
          "2x or 3x"
        );
      }
    );

    it(
      "accepts a fresh matching preview",
      () => {
        const intent =
          buildIntent();

        expect(
          () =>
            assertLeverageSettingsIntentMatches(
              intent,
              {
                accountPubkey:
                  "master-account",

                currentLeverage:
                  "40",

                targetLeverage:
                  2,

                maxAgeMs:
                  600_000,

                now:
                  new Date(
                    "2026-07-27T12:05:00.000Z"
                  ),
              }
            )
        ).not.toThrow();
      }
    );

    it(
      "rejects a stale or mismatched preview",
      () => {
        const intent =
          buildIntent();

        expect(
          () =>
            assertLeverageSettingsIntentMatches(
              intent,
              {
                accountPubkey:
                  "different",

                currentLeverage:
                  "40",

                targetLeverage:
                  2,

                maxAgeMs:
                  600_000,

                now:
                  new Date(
                    "2026-07-27T12:05:00.000Z"
                  ),
              }
            )
        ).toThrow(
          "accountPubkey mismatch"
        );

        expect(
          () =>
            assertLeverageSettingsIntentMatches(
              intent,
              {
                accountPubkey:
                  "master-account",

                currentLeverage:
                  "40",

                targetLeverage:
                  2,

                maxAgeMs:
                  600_000,

                now:
                  new Date(
                    "2026-07-27T12:11:00.000Z"
                  ),
              }
            )
        ).toThrow(
          "stale"
        );
      }
    );

    it(
      "proves that preview performs no signing or submission",
      () => {
        const intent =
          buildIntent();

        expect(
          intent
            .signerContract
            .signedPayloadCreated
        ).toBe(
          false
        );

        expect(
          intent
            .confirmation
            .confirmed
        ).toBe(
          false
        );

        expect(
          intent
            .confirmation
            .submitImplemented
        ).toBe(
          false
        );

        expect(
          intent.safety
        ).toMatchObject({
          networkRequests:
            0,

          privateKeyLoaded:
            false,

          signatureCreated:
            false,

          tradingAction:
            false,

          networkSubmission:
            false,
        });
      }
    );
  }
);