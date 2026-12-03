import { expect, test } from "../../fixtures/index.js";

const SUBJECT = "Confirm your email address";

// Changing a user's email sends them a verification mail through the default
// connection, which is recorded in the log.
test("a sent email appears in the notification log, with its deliveries", async ({
  page,
  api,
  mail,
  uid,
}) => {
  const user = await api.createUser({ email: `${uid("log-old")}@e2e.test` });
  const email = `${uid("log")}@e2e.test`;
  await api.changeUserEmail(user.id, email);
  await mail.waitForMessage(email, { subject: SUBJECT });

  await page.goto("/notifications/log");
  await expect(
    page.getByRole("heading", { name: "Notification Log" })
  ).toBeVisible();
  await page.getByLabel("Recipient").fill(email);
  await page.getByRole("button", { name: "Apply" }).click();

  const row = page.getByRole("row", { name: new RegExp(email) });
  await expect(row).toContainText("email");
  await expect(row).toContainText(SUBJECT);
  await row.click();

  // Core redacts a notification's content once it is sent, so the detail
  // shows the recipient and status, not the subject.
  const detail = page.getByRole("dialog", { name: "Notification" });
  await expect(detail).toContainText(email);
  await expect(detail).toContainText("Sent");
  await expect(detail).toContainText("Content removed after sending");
  await expect(
    detail.getByRole("heading", { name: "Deliveries" })
  ).toBeVisible();
});
