import cookieParser from "cookie-parser";
import express from "express";

/**
 * Body parsing for the auth routes (/oauth, /.well-known, /v1/account,
 * /v1/admin, /v1/setup): small limits, since nothing there accepts more than
 * a form, plus cookies.
 */
export const smallBodyParsers = [
  express.json({ limit: "10kb" }),
  express.urlencoded({ extended: true, limit: "10kb" }),
  cookieParser(),
];

/**
 * JSON and form parsing for the webhooks, audit and notifications areas,
 * mounted after their rate limit and `requireAuth` so an anonymous caller
 * can't make core read a body. 100kb, unless a route needs more: an audit
 * entry (`before` and `after`, 64kb each) takes 256kb; the batch routes
 * (audit entries, webhook events, notifications) 10mb.
 */
export const apiBodyParsers = (
  limit: "100kb" | "256kb" | "10mb" = "100kb"
) => [
  express.json({ limit }),
  express.urlencoded({ extended: true, limit }),
];

/** SCIM bodies arrive as application/scim+json (RFC 7644) or plain JSON. */
export const scimBodyParsers = [
  express.json({
    limit: "1mb",
    type: ["application/scim+json", "application/json"],
  }),
];
