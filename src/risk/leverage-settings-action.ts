import {
  createHash,
} from "node:crypto";

import {
  z,
} from "zod";

const allowedTargetLeverageSchema =
  z.union([
    z.literal(2),
    z.literal(3),
  ]);

const nativeLeverageSettingsActionsSchema =
  z.tuple([
    z.object({
      updateUserSettings:
        z.object({
          m:
            z.record(
              z.string(),
              allowedTargetLeverageSchema
            ),
        }).strict(),
    }).strict(),
  ]);

export type NativeLeverageSettingsActions =
  z.infer<
    typeof nativeLeverageSettingsActionsSchema
  >;

export type LeverageSettingsActionInspection = {
  actions:
    NativeLeverageSettingsActions;

  canonicalActionsJson:
    string;

  actionDigest:
    string;

  actionBytes:
    number;

  topLevelActionKeys:
    string[];

  symbolPaths:
    string[];

  leveragePaths:
    string[];
};

function digest(
  value: string
): string {
  return createHash(
    "sha256"
  )
    .update(
      value
    )
    .digest(
      "hex"
    );
}

export function inspectLeverageSettingsActions(
  actionsText: string,
  expectedSymbol:
    "BTC-USD",
  expectedLeverage:
    2 |
    3
): LeverageSettingsActionInspection {
  let parsed:
    unknown;

  try {
    parsed =
      JSON.parse(
        actionsText
      ) as unknown;
  } catch {
    throw new Error(
      "Leverage settings actions are not valid JSON."
    );
  }

  const actions =
    nativeLeverageSettingsActionsSchema.parse(
      parsed
    );

  const action =
    actions[0];

  const leverageMap =
    action
      .updateUserSettings
      .m;

  const symbols =
    Object.keys(
      leverageMap
    );

  if (
    symbols.length !==
      1
  ) {
    throw new Error(
      "Native leverage settings action must contain exactly one market."
    );
  }

  const [
    actualSymbol,
  ] =
    symbols;

  if (
    actualSymbol !==
      expectedSymbol
  ) {
    throw new Error(
      "Native leverage settings action market does not match BTC-USD."
    );
  }

  const actualLeverage =
    leverageMap[
      expectedSymbol
    ];

  if (
    actualLeverage !==
      expectedLeverage
  ) {
    throw new Error(
      "Native leverage settings action leverage does not match the requested value."
    );
  }

  const canonicalActionsJson =
    JSON.stringify(
      actions
    );

  return {
    actions,

    canonicalActionsJson,

    actionDigest:
      digest(
        canonicalActionsJson
      ),

    actionBytes:
      Buffer.byteLength(
        canonicalActionsJson,
        "utf8"
      ),

    topLevelActionKeys: [
      "updateUserSettings",
    ],

    symbolPaths: [
      "$[0].updateUserSettings.m.BTC-USD",
    ],

    leveragePaths: [
      "$[0].updateUserSettings.m.BTC-USD",
    ],
  };
}