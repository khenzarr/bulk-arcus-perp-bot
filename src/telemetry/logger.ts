import pino from "pino";

import type { AppEnvironment } from "../config/env.js";

export function createLogger(environment: AppEnvironment) {
  return pino({
    level: environment.LOG_LEVEL,

    base: {
      service: "bulk-arcus-perp-bot",
      exchange: environment.EXCHANGE,
      mode: environment.BOT_MODE,
    },

    redact: {
      paths: [
        "privateKey",
        "seedPhrase",
        "mnemonic",
        "apiKey",
        "apiSecret",
        "*.privateKey",
        "*.seedPhrase",
        "*.mnemonic",
        "*.apiKey",
        "*.apiSecret"
      ],
      censor: "[REDACTED]"
    }
  });
}
