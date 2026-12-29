// @module-tag unit
// @module-tag auth
// @module-tag security
import { createRequestIdMiddleware } from "../../utils/requestId.js";
import { isClientRedirectUri } from "../../utils/authorization.js";
import { LOGIN_CLIENT } from "../../definitions/index.js";
import { afterEach, describe, expect, it } from "vitest";
import type { Request, Response } from "express";
import env from "../../env.js";
import {
  alternateOriginOf,
  corsAllowsOrigin,
  moveToOrigin,
  shareUiBaseUrl,
  uiBaseUrl,
} from "../../utils/publicOrigins.js";

const PREVIEWS = ["https://*.preview.example.com", "http://127.0.0.1:4012"];

describe("alternateOriginOf", () => {
  it("finds the origin a request's host matches", () => {
    expect(
      alternateOriginOf(
        { protocol: "https", host: "k3f9.preview.example.com" },
        PREVIEWS
      )
    ).toBe("https://k3f9.preview.example.com");
    expect(
      alternateOriginOf({ protocol: "http", host: "127.0.0.1:4012" }, PREVIEWS)
    ).toBe("http://127.0.0.1:4012");
  });

  it("takes the listed scheme when a proxy passed the request on over http", () => {
    expect(
      alternateOriginOf(
        { protocol: "http", host: "k3f9.preview.example.com" },
        PREVIEWS
      )
    ).toBe("https://k3f9.preview.example.com");
  });

  it.each([
    "a.b.preview.example.com",
    "preview.example.com",
    "k3f9.preview.example.com:8443",
    "127.0.0.1:4013",
    "localhost:4001",
    "",
  ])("matches nothing for host %j", (host) => {
    expect(alternateOriginOf({ protocol: "https", host }, PREVIEWS)).toBeNull();
  });

  it("matches nothing outside a request or with none configured", () => {
    expect(alternateOriginOf(undefined, PREVIEWS)).toBeNull();
    expect(
      alternateOriginOf(
        { protocol: "https", host: "a.preview.example.com" },
        []
      )
    ).toBeNull();
  });
});

describe("moveToOrigin", () => {
  const PUBLIC = "http://localhost:4012";
  const ALT = "https://k3f9.preview.example.com";

  it("moves a URL on PUBLIC_URL's origin to the alternate one", () => {
    expect(moveToOrigin("http://localhost:4012", ALT, PUBLIC)).toBe(ALT);
    expect(moveToOrigin("http://localhost:4012/ui", ALT, PUBLIC)).toBe(
      `${ALT}/ui`
    );
  });

  it("leaves a URL elsewhere, or every URL without an alternate", () => {
    expect(moveToOrigin("http://localhost:4000", ALT, PUBLIC)).toBe(
      "http://localhost:4000"
    );
    expect(moveToOrigin("http://localhost:4012/ui", null, PUBLIC)).toBe(
      "http://localhost:4012/ui"
    );
  });
});

describe("links built during a request", () => {
  const saved = {
    PUBLIC_URL: env.PUBLIC_URL,
    UI_BASE_URL: env.UI_BASE_URL,
    FILE_SERVICE_SHARE_UI_BASE_URL: env.FILE_SERVICE_SHARE_UI_BASE_URL,
    ALTERNATE_PUBLIC_ORIGINS: env.ALTERNATE_PUBLIC_ORIGINS,
  };
  afterEach(() => Object.assign(env, saved));

  // Runs `fn` as code in a request addressed to `host` would.
  const during = <T>(host: string, fn: () => T): T => {
    const req = {
      headers: {},
      app: { get: () => () => false },
      socket: { remoteAddress: "127.0.0.1" },
      originalUrl: "/oauth/authorize",
      url: "/oauth/authorize",
      protocol: "https",
      host,
      query: {},
    } as unknown as Request;
    const res = { setHeader: () => undefined } as unknown as Response;
    let result: T | undefined;
    createRequestIdMiddleware()(req, res, () => {
      result = fn();
    });
    return result as T;
  };

  const serveUiFromCore = () => {
    env.PUBLIC_URL = "http://localhost:4012";
    env.UI_BASE_URL = "http://localhost:4012";
    env.FILE_SERVICE_SHARE_UI_BASE_URL = "http://localhost:4012";
    env.ALTERNATE_PUBLIC_ORIGINS = ["https://*.preview.example.com"];
  };

  it("point at the alternate origin the request came in at", () => {
    serveUiFromCore();
    const ALT = "https://t1.preview.example.com";
    expect(during("t1.preview.example.com", uiBaseUrl)).toBe(ALT);
    expect(during("t1.preview.example.com", shareUiBaseUrl)).toBe(ALT);
    expect(
      during("t1.preview.example.com", () =>
        isClientRedirectUri(
          {
            clientId: LOGIN_CLIENT.clientId,
            redirectUris: ["http://localhost:4012/callback"],
            wildcardRedirectUris: false,
          },
          `${ALT}/callback`
        )
      )
    ).toBe(true);
  });

  it("stay at UI_BASE_URL for any other host, and outside a request", () => {
    serveUiFromCore();
    expect(during("localhost:4012", uiBaseUrl)).toBe("http://localhost:4012");
    expect(during("a.b.preview.example.com", uiBaseUrl)).toBe(
      "http://localhost:4012"
    );
    expect(uiBaseUrl()).toBe("http://localhost:4012");
    expect(
      during("t1.preview.example.com", () =>
        isClientRedirectUri(
          {
            clientId: "another-client",
            redirectUris: ["http://localhost:4012/callback"],
            wildcardRedirectUris: false,
          },
          "https://t1.preview.example.com/callback"
        )
      )
    ).toBe(false);
  });

  it("stay at a UI core does not serve", () => {
    serveUiFromCore();
    env.UI_BASE_URL = "http://localhost:4000";
    expect(during("t1.preview.example.com", uiBaseUrl)).toBe(
      "http://localhost:4000"
    );
  });
});

describe("corsAllowsOrigin", () => {
  const cors = env.CORS_ALLOWED_ORIGINS;
  const alternates = env.ALTERNATE_PUBLIC_ORIGINS;
  afterEach(() => {
    env.CORS_ALLOWED_ORIGINS = cors;
    env.ALTERNATE_PUBLIC_ORIGINS = alternates;
  });

  it("allows listed origins and one-label pattern matches, never alternates", () => {
    env.CORS_ALLOWED_ORIGINS = [
      "https://app.example.com",
      "https://*.preview.example.com",
    ];
    env.ALTERNATE_PUBLIC_ORIGINS = ["http://*.localhost:4012"];
    for (const origin of [
      "https://app.example.com",
      "https://abc.preview.example.com",
    ]) {
      expect(corsAllowsOrigin(origin)).toBe(true);
    }
    for (const origin of [
      "https://other.example.com",
      "https://a.b.preview.example.com",
      "https://preview.example.com",
      "http://abc.preview.example.com",
      "http://core.localhost:4012",
      "http://core.localhost:4013",
    ]) {
      expect(corsAllowsOrigin(origin)).toBe(false);
    }
  });
});
