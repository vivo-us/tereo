import { describe, expectTypeOf, it } from "vitest";
import type {
  AuthContext,
  NotificationDelivery,
  Notification,
  UploadPartInput,
  CreateOrganizationInviteBody,
  CreatedOrganizationInvite,
  InvalidAuditEntryError,
  InvalidRequestInputError,
  ListPage,
  ListPrefixesOptions,
  ListQuery,
  UnknownEventTypeError,
} from "../index.js";
import {
  createCoreClient,
  hasPermission,
  type AuditLogServiceClient,
  type AuthServiceClient,
  type CoreClient,
  type CoreClientOptions,
  type FileServiceClient,
  type GuestsClient,
  type NotificationsClient,
  type OutboxClient,
  type WebhookServiceClient,
} from "../index.js";

describe("public types", () => {
  it("createCoreClient takes options and returns a CoreClient", () => {
    expectTypeOf(createCoreClient)
      .parameter(0)
      .toEqualTypeOf<CoreClientOptions>();
    expectTypeOf(createCoreClient).returns.toEqualTypeOf<CoreClient>();
  });

  it("core exposes every service client", () => {
    expectTypeOf<CoreClient["auth"]>().toEqualTypeOf<AuthServiceClient>();
    expectTypeOf<CoreClient["files"]>().toEqualTypeOf<FileServiceClient>();
    expectTypeOf<
      CoreClient["webhooks"]
    >().toEqualTypeOf<WebhookServiceClient>();
    expectTypeOf<CoreClient["audit"]>().toEqualTypeOf<AuditLogServiceClient>();
    expectTypeOf<
      CoreClient["notifications"]
    >().toEqualTypeOf<NotificationsClient>();
    expectTypeOf<CoreClient["guests"]>().toEqualTypeOf<GuestsClient>();
    expectTypeOf<CoreClient["outbox"]>().toEqualTypeOf<OutboxClient>();
  });

  it("hasPermission answers a boolean", () => {
    expectTypeOf(hasPermission).parameters.toEqualTypeOf<[string[], string]>();
    expectTypeOf(hasPermission).returns.toEqualTypeOf<boolean>();
  });

  it("error classes extend Error", () => {
    expectTypeOf<InvalidAuditEntryError>().toExtend<Error>();
    expectTypeOf<InvalidRequestInputError>().toExtend<Error>();
    expectTypeOf<UnknownEventTypeError>().toExtend<Error>();
  });

  it("list pages are typed, not any", () => {
    type Page = Awaited<ReturnType<AuditLogServiceClient["query"]>>;
    expectTypeOf<Page>().not.toBeAny();
    expectTypeOf<Page["data"]>().not.toBeAny();
    expectTypeOf<Page["nextCursor"]>().toEqualTypeOf<string | null>();
    expectTypeOf<Page["prevCursor"]>().toEqualTypeOf<string | null>();
    expectTypeOf<Page["total"]>().toEqualTypeOf<number | undefined>();
    expectTypeOf<ListPage<string>["total"]>().toEqualTypeOf<
      number | undefined
    >();
    expectTypeOf<ListQuery["includeTotal"]>().toEqualTypeOf<
      boolean | undefined
    >();
  });

  it("offers no sort on the prefix listing, which ignores one", () => {
    expectTypeOf<ListPrefixesOptions>().not.toHaveProperty("sortDir");
    expectTypeOf<ListPrefixesOptions>().not.toHaveProperty("sort");
    expectTypeOf<ListPrefixesOptions>().toHaveProperty("includeTotal");
  });
});

describe("0.10 removals and required notification fields", () => {
  it("drops the deprecated fields", () => {
    expectTypeOf<AuthContext>().not.toHaveProperty("oauthClientId");
    expectTypeOf<UploadPartInput>().not.toHaveProperty("contentType");
  });
  it("requires the notification fields core always sends", () => {
    expectTypeOf<NotificationDelivery["sentAt"]>().toEqualTypeOf<
      string | null
    >();
    expectTypeOf<Notification["summary"]>().toEqualTypeOf<string | null>();
  });
});

describe("organization invites", () => {
  it("CreateOrganizationInviteBody is an email and an org role", () => {
    expectTypeOf<CreateOrganizationInviteBody>().toEqualTypeOf<{
      email: string;
      role: "owner" | "admin" | "member";
    }>();
  });

  it("core.organizations.invites.create returns the invite with an optional link", () => {
    expectTypeOf<
      CoreClient["organizations"]["invites"]["create"]
    >().returns.resolves.toEqualTypeOf<CreatedOrganizationInvite>();
    expectTypeOf<CreatedOrganizationInvite["link"]>().toEqualTypeOf<
      string | undefined
    >();
  });
});
