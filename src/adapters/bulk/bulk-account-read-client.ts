import {
  Decimal,
} from "decimal.js";

import {
  z,
} from "zod";

const numericSchema =
  z.union([
    z.number().finite(),
    z.string().min(1),
  ]).transform(
    (
      value,
      context
    ) => {
      try {
        const decimal =
          new Decimal(
            value
          );

        if (
          !decimal.isFinite()
        ) {
          throw new Error(
            "Non-finite decimal."
          );
        }

        return decimal.toString();
      } catch {
        context.addIssue({
          code:
            "custom",

          message:
            "Expected a valid decimal value.",
        });

        return z.NEVER;
      }
    }
  );

const leverageSettingSchema =
  z.object({
    symbol:
      z.string().min(1),

    leverage:
      numericSchema,
  }).passthrough();

const marginSchema =
  z.object({
    totalBalance:
      numericSchema,

    availableBalance:
      numericSchema,

    marginUsed:
      numericSchema,

    notional:
      numericSchema,
  }).passthrough();

const fullAccountSchema =
  z.object({
    kind:
      z.string().min(1),

    authorizedAgentWallets:
      z.array(
        z.string().min(1)
      ),

    margin:
      marginSchema,

    positions:
      z.array(
        z.unknown()
      ),

    openOrders:
      z.array(
        z.unknown()
      ),

    leverageSettings:
      z.array(
        leverageSettingSchema
      ),
  }).passthrough();

const fullAccountResponseSchema =
  z.array(
    z.object({
      fullAccount:
        fullAccountSchema,
    }).passthrough()
  ).length(1);

const openOrdersResponseSchema =
  z.array(
    z.unknown()
  );

export type BulkFullAccount =
  z.infer<
    typeof fullAccountSchema
  >;

export type BulkAccountQueryResult<T> = {
  data: T;
  requestedAtMs: number;
  receivedAtMs: number;
  requestDurationMs: number;
  httpStatus: number;
};

export type BulkAccountReadClientOptions = {
  baseUrl: string;
  timeoutMs: number;
};

type BulkAccountQueryType =
  | "fullAccount"
  | "openOrders";

export class BulkAccountReadClient {
  readonly #accountEndpoint:
    URL;

  readonly #timeoutMs:
    number;

  constructor(
    options: BulkAccountReadClientOptions
  ) {
    const normalizedBaseUrl =
      options.baseUrl.endsWith(
        "/"
      )
        ? options.baseUrl
        : `${options.baseUrl}/`;

    this.#accountEndpoint =
      new URL(
        "account",
        normalizedBaseUrl
      );

    this.#timeoutMs =
      options.timeoutMs;
  }

  async getFullAccount(
    accountPubkey: string
  ): Promise<
    BulkAccountQueryResult<
      BulkFullAccount
    >
  > {
    const result =
      await this.#query(
        accountPubkey,
        "fullAccount"
      );

    const parsed =
      fullAccountResponseSchema.parse(
        result.data
      );

    const first =
      parsed[0];

    if (
      first === undefined
    ) {
      throw new Error(
        "Bulk fullAccount response is empty."
      );
    }

    return {
      ...result,

      data:
        first.fullAccount,
    };
  }

  async getOpenOrders(
    accountPubkey: string
  ): Promise<
    BulkAccountQueryResult<
      unknown[]
    >
  > {
    const result =
      await this.#query(
        accountPubkey,
        "openOrders"
      );

    return {
      ...result,

      data:
        openOrdersResponseSchema.parse(
          result.data
        ),
    };
  }

  async #query(
    accountPubkey: string,
    type: BulkAccountQueryType
  ): Promise<
    BulkAccountQueryResult<
      unknown
    >
  > {
    const requestedAtMs =
      Date.now();

    const response =
      await fetch(
        this.#accountEndpoint,
        {
          method:
            "POST",

          headers: {
            accept:
              "application/json",

            "content-type":
              "application/json",

            "user-agent":
              "bulk-arcus-perp-bot-dashboard/1.1",
          },

          body:
            JSON.stringify({
              type,

              user:
                accountPubkey,
            }),

          signal:
            AbortSignal.timeout(
              this.#timeoutMs
            ),
        }
      );

    const receivedAtMs =
      Date.now();

    const responseText =
      await response.text();

    if (
      !response.ok
    ) {
      throw new Error(
        [
          `Bulk account query failed: ${response.status} ${response.statusText}.`,
          `Query type: ${type}.`,
          `Response: ${responseText.slice(0, 300)}`,
        ].join(
          " "
        )
      );
    }

    let data:
      unknown;

    try {
      data =
        JSON.parse(
          responseText
        ) as unknown;
    } catch {
      throw new Error(
        "Bulk account query returned invalid JSON."
      );
    }

    return {
      data,

      requestedAtMs,

      receivedAtMs,

      requestDurationMs:
        receivedAtMs -
        requestedAtMs,

      httpStatus:
        response.status,
    };
  }
}