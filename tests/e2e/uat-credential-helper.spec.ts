import { expect, test } from "@playwright/test";

const tenants = [
  { mode: "general_retail", username: "uat-retail@example.invalid", email: "uat-retail@example.invalid", password: "synthetic-test-retail" },
  { mode: "fashion_retail", username: "uat-fashion", password: "synthetic-test-fashion" },
  { mode: "food_beverage", username: "uat-fnb", password: "synthetic-test-fnb" },
  { mode: "laundry", username: "uat-laundry", password: "synthetic-test-laundry" },
  { mode: "salon_barbershop", username: "uat-salon", password: "synthetic-test-salon" },
];

test("UAT credentials require access and can copy or fill without storing credentials", async ({ page, context }) => {
  test.skip(process.env.VITE_UAT_HELPER_ENABLED !== "true", "UAT helper is only built into authorized environments");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  let requests = 0;
  await page.route("**/__neverfade-uat/credentials", async (route) => {
    requests++;
    expect(route.request().method()).toBe("POST");
    const { accessCode } = route.request().postDataJSON();
    if (accessCode !== "valid-test-access") return route.fulfill({ status: 403, json: { error: "denied" } });
    return route.fulfill({ status: 200, json: { tenants } });
  });
  await page.goto("/login");
  const launcher = page.getByRole("button", { name: "UAT Helper" });
  await expect(launcher).toBeVisible();
  await expect(launcher).toHaveCSS("position", "fixed");
  await expect(launcher).toHaveText("");
  const viewport = page.viewportSize()!;
  const launcherBox = (await launcher.boundingBox())!;
  expect(launcherBox.width).toBeGreaterThanOrEqual(44);
  expect(viewport.width - launcherBox.x - launcherBox.width).toBeLessThanOrEqual(32);
  expect(viewport.height - launcherBox.y - launcherBox.height).toBeLessThanOrEqual(32);
  expect(requests).toBe(0);
  await page.getByRole("button", { name: "UAT Helper" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const panelBox = (await dialog.boundingBox())!;
  expect(panelBox.width).toBeLessThanOrEqual(380);
  expect(panelBox.x).toBeGreaterThanOrEqual(0);
  expect(panelBox.y).toBeGreaterThanOrEqual(0);
  expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(viewport.width);
  expect(panelBox.y + panelBox.height).toBeLessThan(launcherBox.y);
  await expect(dialog).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(dialog.getByText("General Retail")).toHaveCount(0);
  await dialog.getByLabel("Kode akses UAT").fill("wrong-test-access");
  await dialog.getByRole("button", { name: "Buka akun testing" }).click();
  await expect(dialog.getByRole("alert")).toContainText("salah");
  await expect(dialog.getByText("General Retail")).toHaveCount(0);
  await dialog.getByLabel("Kode akses UAT").fill("valid-test-access");
  await dialog.getByRole("button", { name: "Buka akun testing" }).click();

  for (const name of ["General Retail", "Fashion Retail", "Food & Beverage", "Laundry", "Salon & Barbershop"]) {
    const account = dialog.getByRole("region", { name, exact: true });
    await expect(account).toBeVisible();
    await account.scrollIntoViewIfNeeded();
    await expect(account).toBeInViewport();
  }
  const retail = dialog.getByRole("region", { name: "General Retail", exact: true });
  await expect(retail.getByText("synthetic-test-retail")).toHaveCount(0);
  await retail.getByRole("button", { name: "Copy Email" }).click();
  await expect(dialog.getByRole("status")).toContainText("Email berhasil disalin");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(tenants[0].email);
  await retail.getByRole("button", { name: "Copy Username" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(tenants[0].username);
  await retail.getByRole("button", { name: "Copy Password" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(tenants[0].password);
  await retail.getByRole("button", { name: "Lihat password UAT" }).click();
  await expect(retail.getByText("synthetic-test-retail")).toBeVisible();
  await retail.getByRole("button", { name: "Isi login" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator("#login-username")).toHaveValue(tenants[0].username);
  await expect(page.locator("#login-password")).toHaveValue(tenants[0].password);
  await expect(page.locator("#remember-me")).not.toBeChecked();

  const storage = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
  expect(storage).not.toContain(tenants[0].password);
  expect(storage).not.toContain("valid-test-access");
  await page.getByRole("button", { name: "UAT Helper" }).click();
  await expect(dialog.getByLabel("Kode akses UAT")).toBeVisible();
  await expect(dialog.getByLabel("Kode akses UAT")).toHaveValue("");
  await expect(dialog.getByText("General Retail")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  expect(requests).toBe(2);

  const widths = await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth]);
  expect(widths[1]).toBeLessThanOrEqual(widths[0] + 1);
});
