import {
  bulkExchangeInfoSchema,
  type BulkMarket,
} from "../../domain/market.js";

export interface BulkHttpClientOptions {
  baseUrl: string;
  timeoutMs: number;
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
    const payload = await this.#getJson("exchangeInfo");

    return bulkExchangeInfoSchema.parse(payload);
  }

  async #getJson(path: string): Promise<unknown> {
    const url = new URL(path, this.#baseUrl);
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
