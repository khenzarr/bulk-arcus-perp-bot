import {
  createHash,
} from "node:crypto";

import {
  z,
} from "zod";

const actionObjectSchema =
  z.record(
    z.string(),
    z.unknown()
  );

const actionEnvelopeSchema =
  z.array(
    actionObjectSchema
  ).length(1);

export type LeverageSettingsActionInspection = {
  actions:
    Array<
      Record<
        string,
        unknown
      >
    >;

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

function collectExactScalarPaths(
  value: unknown,
  predicate:
    (
      candidate: unknown
    ) => boolean,
  path =
    "$"
): string[] {
  if (
    predicate(
      value
    )
  ) {
    return [
      path,
    ];
  }

  if (
    Array.isArray(
      value
    )
  ) {
    return value.flatMap(
      (
        entry,
        index
      ) =>
        collectExactScalarPaths(
          entry,
          predicate,
          `${path}[${index}]`
        )
    );
  }

  if (
    typeof value !==
      "object" ||
    value ===
      null
  ) {
    return [];
  }

  return Object
    .entries(
      value as Record<
        string,
        unknown
      >
    )
    .flatMap(
      (
        [
          key,
          entry,
        ]
      ) =>
        collectExactScalarPaths(
          entry,
          predicate,
          `${path}.${key}`
        )
    );
}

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
    actionEnvelopeSchema.parse(
      parsed
    );

  const action =
    actions[0];

  if (
    action ===
      undefined
  ) {
    throw new Error(
      "Leverage settings action is missing."
    );
  }

  const topLevelActionKeys =
    Object.keys(
      action
    ).sort();

  if (
    topLevelActionKeys.length !==
      1
  ) {
    throw new Error(
      "Leverage settings transaction must contain exactly one top-level action."
    );
  }

  const symbolPaths =
    collectExactScalarPaths(
      action,
      (value) =>
        value ===
        expectedSymbol
    );

  if (
    symbolPaths.length ===
      0
  ) {
    throw new Error(
      "Leverage settings action does not contain the expected BTC-USD symbol."
    );
  }

  const leveragePaths =
    collectExactScalarPaths(
      action,
      (value) =>
        value ===
          expectedLeverage ||
        value ===
          String(
            expectedLeverage
          )
    );

  if (
    leveragePaths.length ===
      0
  ) {
    throw new Error(
      "Leverage settings action does not contain the expected leverage value."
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

    topLevelActionKeys,

    symbolPaths,

    leveragePaths,
  };
}