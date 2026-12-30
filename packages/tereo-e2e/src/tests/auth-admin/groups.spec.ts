import { TEST_PASSWORD } from "../../fixtures/coreApi.js";
import type { CoreApi } from "../../fixtures/coreApi.js";
import { expect, test } from "../../fixtures/index.js";
import { signedInPage } from "../../utils/signIn.js";

async function createGroup(api: CoreApi, name: string, organizationId: string) {
  const response = await api.request.post("admin/groups", {
    data: { name, slug: name, organizationId },
  });
  expect(response.ok()).toBe(true);
  return (await response.json()) as { id: string; name: string };
}

test("an admin moves between a group's pages, adding a member and a role", async ({
  page,
  api,
  uid,
}) => {
  const org = await api.createOrganization(uid("group-org"));
  const group = await createGroup(api, uid("group"), org.id);
  const user = await api.createUser({ email: `${uid("grouped")}@e2e.test` });
  await api.addOrganizationMember(org.id, user.id);
  // tereo.webhooks.read is org-assignable, so an organization's group may hold it.
  const role = await api.createRole({
    name: uid("group_role").replace(/-/g, "_"),
    displayName: `Group role ${uid("r")}`,
  });
  await api.setRolePermissions(role.id, ["tereo.webhooks.read"]);

  await page.goto(`/auth-admin/groups/${group.id}`);
  await expect(page.getByText("Group Details")).toBeVisible();
  const pages = page.getByRole("navigation", { name: "Group pages" });
  await pages.getByRole("link", { name: "Members" }).click();
  await expect(page).toHaveURL(new RegExp(`/groups/${group.id}/members$`));

  await page.getByRole("button", { name: "Add members" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox").fill(user.email);
  await page.getByRole("option", { name: user.email }).click();
  await dialog.getByRole("button", { name: /^Add/ }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("row", { name: new RegExp(user.email) })
  ).toBeVisible();

  await pages.getByRole("link", { name: "Roles" }).click();
  await page.getByRole("button", { name: "Edit roles" }).click();
  await dialog.getByRole("checkbox", { name: role.displayName }).check();
  await dialog.getByRole("button", { name: "Save Roles" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("link", { name: role.displayName })
  ).toBeVisible();

  await page.reload();
  await expect(pages.getByRole("link", { name: "Roles" })).toHaveAttribute(
    "aria-current",
    "page"
  );
  await page.goBack();
  await expect(
    page.getByRole("row", { name: new RegExp(user.email) })
  ).toBeVisible();
});

test("an organization admin without group permissions opens its group's pages", async ({
  browser,
  api,
  uid,
}) => {
  const org = await api.createOrganization(uid("group-admin-org"));
  const group = await createGroup(api, uid("group"), org.id);
  const admin = await api.createUser({ email: `${uid("org-admin")}@e2e.test` });
  await api.addOrganizationMember(org.id, admin.id, "admin");

  const adminPage = await signedInPage(browser, admin.email, TEST_PASSWORD);
  await adminPage.goto(`/auth-admin/groups/${group.id}/members`);
  await expect(
    adminPage.getByRole("button", { name: "Add members" })
  ).toBeEnabled();
  const pages = adminPage.getByRole("navigation", { name: "Group pages" });
  await pages.getByRole("link", { name: "Roles" }).click();
  await expect(adminPage.getByText("This group holds no roles")).toBeVisible();
  await pages.getByRole("link", { name: "Details" }).click();
  await expect(adminPage.getByText("Group Details")).toBeVisible();

  await adminPage.context().close();
});
