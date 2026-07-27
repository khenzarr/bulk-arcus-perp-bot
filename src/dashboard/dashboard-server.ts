import {
  createServer,
  type Server,
  type ServerResponse,
} from "node:http";

import type {
  BulkLiveDashboardState,
} from "./bulk-live-dashboard.js";

import {
  buildDashboardSnapshot,
} from "./dashboard-snapshot.js";

import {
  renderDashboardPage,
} from "./dashboard-page.js";

export type DashboardRuntimeSafety = {
  botMode: string;
  tradingEnabled: boolean;
};

export type DashboardServerOptions =
  DashboardRuntimeSafety & {
    stateDirectory?: string | undefined;

    getLiveState?:
      (
        () =>
          BulkLiveDashboardState
      ) | undefined;
  };

export type DashboardRoute =
  | "page"
  | "status"
  | "health"
  | "method-not-allowed"
  | "not-found";

export function assertDashboardRuntimeSafety(
  input: DashboardRuntimeSafety
): void {
  if (
    input.botMode ===
    "execute"
  ) {
    throw new Error(
      "Dashboard refuses to start while BOT_MODE=execute."
    );
  }

  if (
    input.tradingEnabled
  ) {
    throw new Error(
      "Dashboard refuses to start while ENABLE_TRADING=true."
    );
  }
}

export function resolveDashboardRoute(
  method: string | undefined,
  requestUrl: string | undefined
): DashboardRoute {
  if (
    method !==
    "GET"
  ) {
    return "method-not-allowed";
  }

  let pathname:
    string;

  try {
    pathname =
      new URL(
        requestUrl ??
          "/",
        "http://127.0.0.1"
      ).pathname;
  } catch {
    return "not-found";
  }

  if (
    pathname ===
    "/"
  ) {
    return "page";
  }

  if (
    pathname ===
    "/api/status"
  ) {
    return "status";
  }

  if (
    pathname ===
    "/healthz"
  ) {
    return "health";
  }

  return "not-found";
}

function writeResponse(
  response: ServerResponse,
  statusCode: number,
  contentType: string,
  body: string
): void {
  response.writeHead(
    statusCode,
    {
      "content-type":
        contentType,

      "cache-control":
        "no-store",

      "x-content-type-options":
        "nosniff",

      "x-frame-options":
        "DENY",

      "referrer-policy":
        "no-referrer",

      "content-security-policy":
        [
          "default-src 'self'",
          "connect-src 'self'",
          "img-src 'self' data:",
          "style-src 'self' 'unsafe-inline'",
          "script-src 'self' 'unsafe-inline'",
          "frame-ancestors 'none'",
          "base-uri 'none'",
          "form-action 'none'",
        ].join("; "),
    }
  );

  response.end(
    body
  );
}

export function createDashboardServer(
  options: DashboardServerOptions
): Server {
  assertDashboardRuntimeSafety(
    options
  );

  return createServer(
    (
      request,
      response
    ) => {
      const route =
        resolveDashboardRoute(
          request.method,
          request.url
        );

      if (
        route ===
        "method-not-allowed"
      ) {
        response.setHeader(
          "allow",
          "GET"
        );

        writeResponse(
          response,
          405,
          "application/json; charset=utf-8",
          JSON.stringify({
            error:
              "method-not-allowed",
          })
        );

        return;
      }

      if (
        route ===
        "not-found"
      ) {
        writeResponse(
          response,
          404,
          "application/json; charset=utf-8",
          JSON.stringify({
            error:
              "not-found",
          })
        );

        return;
      }

      if (
        route ===
        "page"
      ) {
        writeResponse(
          response,
          200,
          "text/html; charset=utf-8",
          renderDashboardPage()
        );

        return;
      }

      if (
        route ===
        "health"
      ) {
        const liveState =
          options
            .getLiveState
            ?.() ??
          null;

        writeResponse(
          response,
          200,
          "application/json; charset=utf-8",
          JSON.stringify({
            status:
              "ok",

            localhostOnly:
              true,

            readOnly:
              true,

            executionAllowed:
              false,

            livePollingStatus:
              liveState
                ?.status ??
              "disabled",
          })
        );

        return;
      }

      const snapshot =
        buildDashboardSnapshot({
          stateDirectory:
            options
              .stateDirectory,

          botMode:
            options.botMode,

          tradingEnabled:
            options
              .tradingEnabled,

          live:
            options
              .getLiveState
              ?.() ??
            null,
        });

      writeResponse(
        response,
        200,
        "application/json; charset=utf-8",
        JSON.stringify(
          snapshot,
          null,
          2
        )
      );
    }
  );
}