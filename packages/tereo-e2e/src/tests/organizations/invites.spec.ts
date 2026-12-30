import { signIn, signedOutPage } from "../../utils/signIn.js";
import { expect, test } from "../../fixtures/index.js";
import { linkIn } from "../../fixtures/mail.js";

const PASSWORD = "E2e-Invite-Passw0rd!";

test("an admin invites a new address, who creates an account and joins as a member", async ({
  browser,
  page,
  api,
  mail,
  uid,
}) => {
  const org = await api.createOrganization(uid("org-invite"));
  const email = `${uid("invitee")}@e2e.test`;

  await page.goto(`/auth-admin/organizations/${org.id}/members`);
  await page.getByRole("button", { name: "Invite", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: /^Email/ }).fill(email);
  await dialog.getByRole("combobox", { name: "Role" }).selectOption("member");
  await dialog.getByRole("button", { name: "Send invite" }).click();
  await expect(
    dialog.getByText(`An invite was sent to ${email}`)
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(
    page.getByRole("row", { name: new RegExp(email) })
  ).toContainText("Member");

  // As from a mail client: a new browser context with nothing stored.
  const message = await mail.waitForMessage(email, { subject: /invited/i });
  const invitee = await signedOutPage(browser);
  await invitee.goto(linkIn(message));
  await expect(
    invitee.getByText(new RegExp(`invited you to join ${org.name} as member`))
  ).toBeVisible();
  await invitee.getByRole("button", { name: "Create an account" }).click();
  await invitee.getByLabel(/^Name/).fill("Invited Person");
  await invitee.getByLabel(/^Password/).fill(PASSWORD);
  await invitee
    .getByRole("button", { name: "Create account and join" })
    .click();
  await expect(
    invitee.getByText(`You joined ${org.name} as member.`)
  ).toBeVisible();

  // The invite is answered: it leaves the pending list and the person is a member.
  await page.reload();
  await expect(page.getByText("Members (1)")).toBeVisible();
  const row = page.getByRole("row", { name: new RegExp(email) });
  await expect(row).toContainText("Member");
  await expect(page.getByText("No pending invites")).toBeVisible();

  // The new account signs in with the password it chose.
  await invitee.getByRole("button", { name: "Sign in" }).click();
  await signIn(invitee, email, PASSWORD);
  await expect(
    invitee.getByRole("heading", { name: "My Account" })
  ).toBeVisible();
  await invitee.context().close();
});

test("an admin revokes a pending invite", async ({ page, api, uid }) => {
  const org = await api.createOrganization(uid("org-revoke"));
  const email = `${uid("revoked")}@e2e.test`;

  await page.goto(`/auth-admin/organizations/${org.id}/members`);
  await page.getByRole("button", { name: "Invite", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: /^Email/ }).fill(email);
  await dialog.getByRole("button", { name: "Send invite" }).click();
  await dialog.getByRole("button", { name: "Done" }).click();

  const row = page.getByRole("row", { name: new RegExp(email) });
  await row.getByRole("button", { name: "Revoke" }).click();
  await expect(row).toHaveCount(0);
  await expect(page.getByText("No pending invites")).toBeVisible();
});
