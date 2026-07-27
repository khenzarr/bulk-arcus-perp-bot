import {
  z,
} from "zod";

const numericTextSchema =
  z.union([
    z.string().min(1),
    z.number().finite(),
  ]).transform(
    (value) =>
      String(value)
  );

const allowedTargetLeverageSchema =
  z.union([
    z.literal(2),
    z.literal(3),
  ]);

export const leverageSettingsIntentV1Schema =
  z.object({
    version:
      z.literal(1),

    environment:
      z.literal(
        "bulk-testnet"
      ),

    createdAt:
      z.string().min(1),

    expiresAt:
      z.string().min(1),

    accountPubkey:
      z.string().min(1),

    current:
      z.object({
        symbol:
          z.literal(
            "BTC-USD"
          ),

        leverage:
          numericTextSchema,
      }),

    requested:
      z.object({
        symbol:
          z.literal(
            "BTC-USD"
          ),

        leverage:
          allowedTargetLeverageSchema,
      }),

    signerContract:
      z.object({
        package:
          z.literal(
            "bulk-keychain"
          ),

        packageVersion:
          z.literal(
            "0.1.21"
          ),

        method:
          z.literal(
            "signUserSettings"
          ),

        arguments:
          z.tuple([
            z.array(
              z.object({
                symbol:
                  z.literal(
                    "BTC-USD"
                  ),

                leverage:
                  allowedTargetLeverageSchema,
              })
            ).length(1),
          ]),

        nativeImplementationOpaque:
          z.literal(true),

        signedPayloadCreated:
          z.literal(false),
      }),

    confirmation:
      z.object({
        required:
          z.literal(true),

        exactPhrase:
          z.literal(
            "SET BTC-USD LEVERAGE TO 2X"
          ),

        confirmed:
          z.literal(false),

        submitImplemented:
          z.literal(false),
      }),

    safety:
      z.object({
        killSwitchRequired:
          z.literal(true),

        readOnlyFilesOnly:
          z.literal(true),

        networkRequests:
          z.literal(0),

        privateKeyLoaded:
          z.literal(false),

        signatureCreated:
          z.literal(false),

        tradingAction:
          z.literal(false),

        networkSubmission:
          z.literal(false),
      }),
  });

export type LeverageSettingsIntentV1 =
  z.infer<
    typeof leverageSettingsIntentV1Schema
  >;

export type BuildLeverageSettingsIntentV1Input = {
  createdAt: string;

  expiresAt: string;

  accountPubkey: string;

  currentLeverage:
    string |
    number;

  targetLeverage:
    2 |
    3;
};

export type LeverageIntentExpectation = {
  accountPubkey: string;

  currentLeverage:
    string |
    number;

  targetLeverage:
    2 |
    3;

  maxAgeMs: number;

  now?:
    Date |
    undefined;
};

function assertFinitePositive(
  value:
    string |
    number,
  label: string
): void {
  const parsed =
    Number(
      value
    );

  if (
    !Number.isFinite(
      parsed
    ) ||
    parsed <=
      0
  ) {
    throw new Error(
      `${label} must be a positive finite number.`
    );
  }
}

export function buildLeverageSettingsIntentV1(
  input:
    BuildLeverageSettingsIntentV1Input
): LeverageSettingsIntentV1 {
  assertFinitePositive(
    input.currentLeverage,
    "Current leverage"
  );

  if (
    input.targetLeverage !==
      2 &&
    input.targetLeverage !==
      3
  ) {
    throw new Error(
      "Target leverage must be 2x or 3x."
    );
  }

  const createdAtMs =
    Date.parse(
      input.createdAt
    );

  const expiresAtMs =
    Date.parse(
      input.expiresAt
    );

  if (
    !Number.isFinite(
      createdAtMs
    ) ||
    !Number.isFinite(
      expiresAtMs
    ) ||
    expiresAtMs <=
      createdAtMs
  ) {
    throw new Error(
      "Leverage intent timestamps are invalid."
    );
  }

  return leverageSettingsIntentV1Schema.parse({
    version:
      1,

    environment:
      "bulk-testnet",

    createdAt:
      input.createdAt,

    expiresAt:
      input.expiresAt,

    accountPubkey:
      input.accountPubkey,

    current: {
      symbol:
        "BTC-USD",

      leverage:
        String(
          input.currentLeverage
        ),
    },

    requested: {
      symbol:
        "BTC-USD",

      leverage:
        input.targetLeverage,
    },

    signerContract: {
      package:
        "bulk-keychain",

      packageVersion:
        "0.1.21",

      method:
        "signUserSettings",

      arguments: [
        [
          {
            symbol:
              "BTC-USD",

            leverage:
              input.targetLeverage,
          },
        ],
      ],

      nativeImplementationOpaque:
        true,

      signedPayloadCreated:
        false,
    },

    confirmation: {
      required:
        true,

      exactPhrase:
        "SET BTC-USD LEVERAGE TO 2X",

      confirmed:
        false,

      submitImplemented:
        false,
    },

    safety: {
      killSwitchRequired:
        true,

      readOnlyFilesOnly:
        true,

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
    },
  });
}

function assertTextEqual(
  actual:
    string |
    number,
  expected:
    string |
    number,
  field: string
): void {
  if (
    String(actual) !==
    String(expected)
  ) {
    throw new Error(
      `Leverage intent ${field} mismatch.`
    );
  }
}

export function assertLeverageSettingsIntentMatches(
  intent:
    LeverageSettingsIntentV1,
  expectation:
    LeverageIntentExpectation
): void {
  assertTextEqual(
    intent.accountPubkey,
    expectation.accountPubkey,
    "accountPubkey"
  );

  assertTextEqual(
    intent
      .current
      .leverage,
    expectation
      .currentLeverage,
    "current leverage"
  );

  assertTextEqual(
    intent
      .requested
      .leverage,
    expectation
      .targetLeverage,
    "target leverage"
  );

  const createdAtMs =
    Date.parse(
      intent.createdAt
    );

  const expiresAtMs =
    Date.parse(
      intent.expiresAt
    );

  const nowMs =
    (
      expectation.now ??
      new Date()
    ).getTime();

  const ageMs =
    nowMs -
    createdAtMs;

  if (
    !Number.isFinite(
      createdAtMs
    ) ||
    !Number.isFinite(
      expiresAtMs
    ) ||
    ageMs <
      0 ||
    ageMs >
      expectation
        .maxAgeMs ||
    nowMs >
      expiresAtMs
  ) {
    throw new Error(
      "Leverage intent is missing, invalid or stale."
    );
  }

  if (
    intent
      .signerContract
      .signedPayloadCreated ||
    intent
      .confirmation
      .confirmed ||
    intent
      .confirmation
      .submitImplemented ||
    intent
      .safety
      .networkRequests !==
      0 ||
    intent
      .safety
      .privateKeyLoaded ||
    intent
      .safety
      .signatureCreated ||
    intent
      .safety
      .tradingAction ||
    intent
      .safety
      .networkSubmission
  ) {
    throw new Error(
      "Leverage intent safety contract was violated."
    );
  }
}