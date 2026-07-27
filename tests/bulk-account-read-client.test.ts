import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  BulkAccountReadClient,
} from "../src/adapters/bulk/bulk-account-read-client.js";

afterEach(
  () => {
    vi.unstubAllGlobals();
  }
);

describe(
  "BulkAccountReadClient",
  () => {
    it(
      "uses unsigned read-only account query payloads",
      async () => {
        const requests:
          Array<{
            url: string;
            init: RequestInit | undefined;
          }> = [];

        const fetchMock =
          vi.fn(
            async (
              input:
                string |
                URL |
                Request,
              init?:
                RequestInit
            ) => {
              requests.push({
                url:
                  String(input),

                init,
              });

              const body =
                JSON.parse(
                  String(
                    init?.body
                  )
                ) as {
                  type: string;
                };

              const payload =
                body.type ===
                "fullAccount"
                  ? [
                      {
                        fullAccount: {
                          kind:
                            "MasterEOA",

                          authorizedAgentWallets:
                            [
                              "agent",
                            ],

                          margin: {
                            totalBalance:
                              1000,

                            availableBalance:
                              1000,

                            marginUsed:
                              0,

                            notional:
                              0,
                          },

                          positions:
                            [],

                          openOrders:
                            [],

                          leverageSettings:
                            [
                              {
                                symbol:
                                  "BTC-USD",

                                leverage:
                                  40,
                              },
                            ],
                        },
                      },
                    ]
                  : [];

              return new Response(
                JSON.stringify(
                  payload
                ),
                {
                  status:
                    200,

                  headers: {
                    "content-type":
                      "application/json",
                  },
                }
              );
            }
          );

        vi.stubGlobal(
          "fetch",
          fetchMock
        );

        const client =
          new BulkAccountReadClient({
            baseUrl:
              "https://exchange-api.bulk.trade/api/v1",

            timeoutMs:
              5000,
          });

        const fullAccount =
          await client
            .getFullAccount(
              "public-account"
            );

        const openOrders =
          await client
            .getOpenOrders(
              "public-account"
            );

        expect(
          fullAccount
            .data
            .margin
            .totalBalance
        ).toBe(
          "1000"
        );

        expect(
          openOrders.data
        ).toEqual(
          []
        );

        expect(
          requests
        ).toHaveLength(
          2
        );

        for (
          const request of
          requests
        ) {
          expect(
            request.url
          ).toBe(
            "https://exchange-api.bulk.trade/api/v1/account"
          );

          expect(
            request
              .init
              ?.method
          ).toBe(
            "POST"
          );

          const headers =
            new Headers(
              request
                .init
                ?.headers
            );

          expect(
            headers.has(
              "authorization"
            )
          ).toBe(
            false
          );

          expect(
            JSON.stringify(
              request.init
            )
          ).not.toMatch(
            /private|secret|signature|mnemonic/i
          );
        }
      }
    );

    it(
      "rejects malformed account responses",
      async () => {
        vi.stubGlobal(
          "fetch",
          vi.fn(
            async () =>
              new Response(
                JSON.stringify({
                  unexpected:
                    true,
                }),
                {
                  status:
                    200,
                }
              )
          )
        );

        const client =
          new BulkAccountReadClient({
            baseUrl:
              "https://exchange-api.bulk.trade/api/v1",

            timeoutMs:
              5000,
          });

        await expect(
          client.getFullAccount(
            "public-account"
          )
        ).rejects.toThrow();
      }
    );
  }
);