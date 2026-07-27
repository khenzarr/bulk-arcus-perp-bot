import {
  describe,
  expect,
  it,
} from "vitest";

import {
  renderDashboardPage,
} from "../src/dashboard/dashboard-page.js";

import {
  assertDashboardRuntimeSafety,
  resolveDashboardRoute,
} from "../src/dashboard/dashboard-server.js";

describe(
  "dashboard security",
  () => {
    it(
      "allows only non-execute runtime modes with global trading disabled",
      () => {
        expect(
          () =>
            assertDashboardRuntimeSafety({
              botMode:
                "read-only",

              tradingEnabled:
                false,
            })
        ).not.toThrow();

        expect(
          () =>
            assertDashboardRuntimeSafety({
              botMode:
                "shadow",

              tradingEnabled:
                false,
            })
        ).not.toThrow();

        expect(
          () =>
            assertDashboardRuntimeSafety({
              botMode:
                "execute",

              tradingEnabled:
                false,
            })
        ).toThrow(
          "BOT_MODE=execute"
        );

        expect(
          () =>
            assertDashboardRuntimeSafety({
              botMode:
                "read-only",

              tradingEnabled:
                true,
            })
        ).toThrow(
          "ENABLE_TRADING=true"
        );
      }
    );

    it(
      "exposes GET routes only",
      () => {
        expect(
          resolveDashboardRoute(
            "GET",
            "/"
          )
        ).toBe(
          "page"
        );

        expect(
          resolveDashboardRoute(
            "GET",
            "/api/status"
          )
        ).toBe(
          "status"
        );

        expect(
          resolveDashboardRoute(
            "GET",
            "/healthz"
          )
        ).toBe(
          "health"
        );

        expect(
          resolveDashboardRoute(
            "POST",
            "/api/status"
          )
        ).toBe(
          "method-not-allowed"
        );

        expect(
          resolveDashboardRoute(
            "GET",
            "/orders"
          )
        ).toBe(
          "not-found"
        );
      }
    );

    it(
      "renders no wallet-secret or execution form",
      () => {
        const page =
          renderDashboardPage();

        expect(
          page
        ).toContain(
          "/api/status"
        );

        expect(
          page
        ).not.toMatch(
          /<form/i
        );

        expect(
          page
        ).not.toMatch(
          /type=["']password/i
        );

        expect(
          page
        ).not.toMatch(
          /method=["']post/i
        );

        expect(
          page
        ).not.toContain(
          "order:testnet:lifecycle"
        );

        expect(
          page
        ).not.toContain(
          "bot:testnet:canary"
        );
      }
    );
  }
);