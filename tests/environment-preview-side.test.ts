import {
  afterEach,
  describe,
  expect,
  it,
} from "vitest";

import {
  loadEnvironment,
} from "../src/config/env.js";

const originalPreviewSide =
  process.env
    .BULK_TESTNET_PREVIEW_SIDE;

function restorePreviewSide(): void {
  if (
    originalPreviewSide ===
    undefined
  ) {
    delete process.env
      .BULK_TESTNET_PREVIEW_SIDE;

    return;
  }

  process.env
    .BULK_TESTNET_PREVIEW_SIDE =
      originalPreviewSide;
}

afterEach(
  restorePreviewSide
);

describe(
  "BULK_TESTNET_PREVIEW_SIDE",
  () => {
    it(
      "defaults to BUY when unset",
      () => {
        delete process.env
          .BULK_TESTNET_PREVIEW_SIDE;

        const environment =
          loadEnvironment();

        expect(
          environment
            .BULK_TESTNET_PREVIEW_SIDE
        ).toBe(
          "BUY"
        );
      }
    );

    it(
      "accepts an explicit BUY value",
      () => {
        process.env
          .BULK_TESTNET_PREVIEW_SIDE =
            "BUY";

        const environment =
          loadEnvironment();

        expect(
          environment
            .BULK_TESTNET_PREVIEW_SIDE
        ).toBe(
          "BUY"
        );
      }
    );

    it(
      "accepts an explicit SELL value",
      () => {
        process.env
          .BULK_TESTNET_PREVIEW_SIDE =
            "SELL";

        const environment =
          loadEnvironment();

        expect(
          environment
            .BULK_TESTNET_PREVIEW_SIDE
        ).toBe(
          "SELL"
        );
      }
    );

    it(
      "rejects an unsupported value",
      () => {
        process.env
          .BULK_TESTNET_PREVIEW_SIDE =
            "INVALID";

        expect(
          () =>
            loadEnvironment()
        ).toThrow(
          /Environment validation failed: BULK_TESTNET_PREVIEW_SIDE/
        );
      }
    );
  }
);
