import type { LoggerOptions } from "pino";
import pretty from "pino-pretty";
import pino from "pino";

// Both optional: an app that sets neither still imports the SDK. SERVICE_NAME
// labels the SDK's log lines; it is not the `service` option core knows the
// app by.
const level = process.env.LOG_LEVEL || "info";

const baseOptions: LoggerOptions = {
  level,
  base: { service: process.env.SERVICE_NAME || "@tereo-io/sdk" },
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: {
    level: (label) => ({ level: label }),
  },
  messageKey: "message",
};

// Imported rather than named as a transport target, so the dependency is one
// the built code visibly uses (the package-contents check reads imports).
export const logger =
  process.env.NODE_ENV === "production"
    ? pino(baseOptions)
    : pino(
        baseOptions,
        pretty({
          colorize: true,
          translateTime: "yyyy-mm-dd HH:MM:ss",
          ignore: "pid,hostname",
          messageKey: "message",
        })
      );
