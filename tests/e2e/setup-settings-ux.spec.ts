import { expect, test, type Page, type Route } from "@playwright/test";
import { mockTenantContext } from "./tenantContextFixture";

const owner = { id: "owner-qa", nama: "Owner QA", username: "owner", role: "owner" };
const baseSettings = {
  namaToko: "Neverfade QA", alamat: "Jakarta", telepon: "", email: "", website: "",
  headerStruk: "", footerStruk: "", showTax: false, showPoint: true, defaultTax: 0, minStok: 5, poinRate: 1,
};
const first = { id: "main-qa", code: "MAIN", name: "Outlet Utama", address: "Jakarta", phone: "", isDefault: true, active: true };
const second = { id: "branch-qa", code: "UBUD", name: "Outlet Ubud", address: "Ubud", phone: "", isDefault: false, active: true };

function reply(route: Route, body: unknown, status = 200) {
  return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

async function session(page: Page, handler: (route: Route) => Promise<void>) {
  await page.addInitScript(() => localStorage.setItem("nfpos_token", "setup-ux-fixture"));
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me") return reply(route, owner);
    if (path === "/api/auth/mfa/status") return reply(route, { enabled: false, pending: false, configured: false });
    if (path === "/api/whatsapp/status") return reply(route, { configured: false, status: "STOPPED" });
    return handler(route);
  });
  await mockTenantContext(page);
}
async function noOverflow(page: Page, selector: string) {
  await expect.poll(() => page.locator(selector).evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
}

test("setup filters, links and recovers after refresh failure", async ({ page }, testInfo) => {
  let fail = false;
  let completed = false;
  const writes: string[] = [];
  await session(page, route => {
    const path = new URL(route.request().url()).pathname;
    if (!["GET", "OPTIONS"].includes(route.request().method())) writes.push(path);
    if (path === "/api/tenant/onboarding") {
      if (fail) return reply(route, { message: "Coba lagi nanti." }, 503);
      return reply(route, {
        tenantId: "qa", mode: "demo", businessType: "general_retail",
        completedRequired: completed ? 2 : 1, totalRequired: 2, requiredStepsComplete: completed,
        steps: [
          { id: "business", title: "Identitas usaha", description: "Lengkapi profil.", required: true, complete: completed, actionPath: "/pengaturan" },
          { id: "catalog", title: "Katalog produk", description: "Produk tersedia.", required: true, complete: true, actionPath: "/produk" },
          { id: "staff", title: "Petugas outlet", description: "Opsional.", required: false, complete: false, actionPath: "/pengguna" },
        ],
      });
    }
    return reply(route, path === "/api/outlets" ? [first] : []);
  });
  await page.goto("/mulai");
  const main = page.locator(".setup-page");
  await expect(main.getByRole("progressbar")).toHaveAttribute("value", "50");
  await expect(main.getByRole("note")).toContainText("bukan persetujuan rilis production");
  await main.getByRole("button", { name: "Perlu dilengkapi (2)" }).click();
  await expect(main.getByRole("heading", { name: "Katalog produk" })).toHaveCount(0);
  await expect(main.getByRole("link", { name: "Buka pengaturan" }).first()).toHaveAttribute("href", "/pengaturan");
  await main.getByRole("button", { name: "Selesai (1)" }).click();
  await expect(main.getByRole("heading", { name: "Katalog produk" })).toBeVisible();
  await main.getByRole("button", { name: "Semua (3)" }).click();
  fail = true;
  await main.getByRole("button", { name: "Periksa Lagi" }).click();
  await expect(main.getByRole("alert")).toContainText("Data terakhir masih ditampilkan");
  await expect(main.getByRole("progressbar")).toHaveAttribute("value", "50");
  fail = false; completed = true;
  await main.getByRole("button", { name: "Periksa Lagi" }).click();
  await expect(main.getByRole("progressbar")).toHaveAttribute("value", "100");
  await expect(main.getByRole("alert")).toHaveCount(0);
  await noOverflow(page, ".setup-page");
  await page.screenshot({ path: testInfo.outputPath("setup-checklist.png") });
  expect(writes).toEqual([]);
});

test("settings validates and saves inline; outlet creation stays separate", async ({ page }, testInfo) => {
  let settings = { ...baseSettings };
  let outlets = [first];
  let writes = 0;
  let failSave = true;
  let outletPayload: unknown = null;
  await session(page, route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/settings") {
      if (request.method() === "PUT") {
        writes++;
        if (failSave) return reply(route, { message: "Gagal menyimpan profil." }, 422);
        settings = request.postDataJSON();
        return reply(route, { ok: true });
      }
      return reply(route, settings);
    }
    if (path === "/api/outlets") {
      if (request.method() === "POST") {
        outletPayload = request.postDataJSON();
        outlets = [...outlets, second];
        return reply(route, second);
      }
      return reply(route, outlets);
    }
    if (path === "/api/outlets/" + second.id && request.method() === "PUT") {
      outlets = outlets.map(o => ({ ...o, isDefault: o.id === second.id }));
      return reply(route, { ...second, isDefault: true });
    }
    return reply(route, []);
  });
  await page.goto("/pengaturan");
  const main = page.locator(".setup-settings-page");
  const profile = main.getByRole("region", { name: "Profil & operasional" });
  const outlet = main.getByRole("region", { name: "Lokasi usaha" });
  const save = profile.getByRole("button", { name: "Simpan", exact: true });
  await profile.getByLabel("Nama Toko").fill("");
  await save.click();
  await expect(profile.getByRole("alert")).toContainText("Nama toko wajib diisi.");
  expect(writes).toBe(0);
  await profile.getByLabel("Nama Toko").fill("Toko Baru");
  await save.click();
  await expect(profile.getByRole("alert")).toContainText("Gagal menyimpan profil.");
  await expect(profile.getByLabel("Nama Toko")).toHaveValue("Toko Baru");
  failSave = false;
  await save.click();
  await expect(profile.getByRole("status")).toContainText("Pengaturan berhasil disimpan.");
  await expect(save).toBeEnabled();
  expect(settings.namaToko).toBe("Toko Baru");

  await outlet.getByRole("button", { name: "Tambah Outlet" }).click();
  await expect(outlet.getByRole("alert")).toContainText("Nama dan kode outlet wajib diisi.");
  await outlet.getByLabel("Nama Outlet").fill("Outlet Ubud");
  await outlet.getByLabel("Kode Outlet").fill("UBUD");
  await outlet.getByLabel("Alamat outlet").fill("Ubud");
  await outlet.getByRole("button", { name: "Tambah Outlet" }).click();
  await expect(outlet.getByText("Outlet berhasil ditambahkan.")).toBeVisible();
  await expect(outlet.getByText("Outlet Ubud", { exact: true })).toBeVisible();
  expect(outletPayload).toMatchObject({ name: "Outlet Ubud", code: "UBUD", isDefault: false });
  await outlet.locator(".outlet-item").filter({ hasText: "Outlet Ubud" }).getByRole("button", { name: "Jadikan Default" }).click();
  await expect(outlet.locator(".outlet-item.is-default")).toContainText("Outlet Ubud");
  await expect(page.getByLabel("Outlet aktif")).toHaveValue(second.id);
  await expect(main.getByRole("region", { name: "Notifikasi WhatsApp" }).getByRole("option", { name: "Outlet Ubud · Default" })).toHaveCount(1);
  expect(writes).toBe(2);
  await noOverflow(page, ".setup-settings-page");
  await page.screenshot({ path: testInfo.outputPath("settings-outlets.png") });
});
