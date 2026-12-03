import { expect, test } from "../../fixtures/index.js";

test("the connection list shows the default email connection", async ({
  page,
}) => {
  await page.goto("/notifications/connections");

  await expect(
    page.getByRole("heading", { name: "Notification Connections" })
  ).toBeVisible();
  // The setup project made it, pointing at the mail catcher.
  const row = page.getByRole("row", { name: /E2E mail catcher/ });
  await expect(row).toContainText("e2e-mail");
  await expect(row).toContainText("email");
  await expect(row).toContainText("Default");
  await expect(row).toContainText("Enabled");
});

test("an admin creates an email connection", async ({ page, uid }) => {
  const slug = uid("smtp");
  const name = `Connection ${slug}`;

  await page.goto("/notifications/connections");
  await page.getByRole("button", { name: "New connection" }).click();
  const dialog = page.getByRole("dialog", { name: "New email connection" });
  await dialog.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await dialog.getByLabel("Slug").fill(slug);
  await dialog.getByLabel("Host").fill("smtp.e2e.invalid");
  await dialog.getByLabel("Port").fill("2525");
  await dialog.getByRole("combobox", { name: "Security" }).selectOption("none");
  await dialog.getByLabel("From address").fill("sender@e2e.test");
  await dialog.getByLabel("Allowed senders").fill("@e2e.test");
  await dialog.getByLabel("Allowed senders").press("Enter");
  await dialog.getByRole("button", { name: "Create connection" }).click();

  await expect(dialog).toBeHidden();
  const row = page.getByRole("row", { name: new RegExp(name) });
  await expect(row).toContainText(slug);
  await expect(row).toContainText("smtp.e2e.invalid");
  await expect(row).toContainText("Enabled");
  // The first connection stays the default.
  await expect(row).not.toContainText("Default");
});
