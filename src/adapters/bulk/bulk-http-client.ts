import {
  bulkExchangeInfoSchema,
  type BulkMarket,
} from "../../domain/market.js";

import {
  bulkL2BookSchema,
  type BulkL2Book,
} from "../../domain/order-book.js";

export interface BulkHttpClientOptions {
  baseUrl: string;
  timeoutMs: number;
}

export interface GetL2BookOptions {
  symbol: string;
  levels: number;
}

export class BulkHttpClient {
  readonly #baseUrl: URL;
  readonly #timeoutMs: number;

  constructor(options: BulkHttpClientOptions) {
    const normalizedBaseUrl = options.baseUrl.endsWith("/")
      ? options.baseUrl
      : `${options.baseUrl}/`;

    this.#baseUrl = new URL(normalizedBaseUrl);
    this.#timeoutMs = options.timeoutMs;
  }

  async getExchangeInfo(): Promise<BulkMarket[]> {
    const url = new URL("exchangeInfo", this.#baseUrl);
    const payload = await this.#getJson(url);

    return bulkExchangeInfoSchema.parse(payload);
  }

  async getL2Book(
    options: GetL2BookOptions
  ): Promise<BulkL2Book> {
    const url = new URL("l2book", this.#baseUrl);

    url.searchParams.set("type", "l2book");
    url.searchParams.set("coin", options.symbol);
    url.searchParams.set(
      "nlevels",
      options.levels.toString()
    );

    const payload = await this.#getJson(url);

    return bulkL2BookSchema.parse(payload);
  }

  async #getJson(url: URL): Promise<unknown> {
    const abortController = new AbortController();

    const timeout = setTimeout(() => {
      abortController.abort();
    }, this.#timeoutMs);

    try {
      const response = await fetch(url, {
        method: "GET",

        headers: {
          accept: "application/json",
          "user-agent": "bulk-arcus-perp-bot/0.1.0",
        },

        signal: abortController.signal,
      });

      const responseText = await response.text();

      if (!response.ok) {
        const preview = responseText.slice(0, 300);

        throw new Error(
          `Bulk HTTP ${response.status} ${response.statusText}: ${preview}`
        );
      }

      try {
        return JSON.parse(responseText) as unknown;
      } catch {
        throw new Error(
          `Bulk returned invalid JSON from ${url.pathname}.`
        );
      }
    } catch (error: unknown) {
      if (
        error instanceof Error &&
        error.name === "AbortError"
      ) {
        throw new Error(
          `Bulk HTTP request timed out after ${this.#timeoutMs} ms.`
        );
      }

      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
}
