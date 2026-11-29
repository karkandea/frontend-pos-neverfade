import { expect, test, type Page, type Route } from "@playwright/test";

const cashierId = "22222222-2222-2222-2222-222222222222";
const mainId = "33333333-3333-3333-3333-333333333333";
const branchId = "44444444-4444-4444-4444-444444444444";

function respond(route: Route, body: unknown) {
  return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
}

async function session(page: Page, role: "owner" | "kasir" | "dapur" | "laundry_operator", fnb = false, laundry = false) {
  await page.addInitScript(() => localStorage.setItem("nfpos_token", "s1-test-token"));
  const user = {
    id: role === "owner" ? "11111111-1111-1111-1111-111111111111" : cashierId,
    nama: role === "owner" ? "Owner QA" : "Kasir QA", username: role, role,
  };
  await page.route("**/api/auth/me", (route) => respond(route, user));
  await page.route("**/api/v2/context", (route) => respond(route, {
    tenantId: "99999999-9999-9999-9999-999999999999",
    namaToko: "S1 QA", businessType: fnb ? "food_beverage" : laundry ? "laundry" : "general_retail",
    capabilities: ["core_pos", "inventory", "customers", "reports", "attendance", "finance_withdrawal",
      ...(fnb ? ["table_orders", "kitchen_queue"] : []), ...(laundry ? ["work_orders"] : [])],
    role, tenantStatus: "active", assignedOutletIds: [mainId],
    effectivePermissions: role === "owner"
      ? ["users.manage", "settings.manage", "products.manage", "inventory.manage", "restaurant.tables.read", "restaurant.tables.manage", "pos.sell", "reports.read"]
      : role === "dapur" ? ["outlets.read", "restaurant.kitchen.operate"]
      : role === "laundry_operator" ? ["outlets.read", "laundry.work.operate"]
      : ["restaurant.tables.read", "pos.sell"],
  }));
}

test("owner assigns and revokes staff outlet from user management", async ({ page }) => {
  await session(page, "owner");
  let submitted: unknown = null;
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me" || path === "/api/v2/context") return route.fallback();
    if (path === "/api/outlets") return respond(route, [
      { id: mainId, name: "Utama", active: true, isDefault: true },
      { id: branchId, name: "Cabang Dua", active: true, isDefault: false },
    ]);
    if (path === "/api/users") return respond(route, [
      { id: cashierId, nama: "Kasir QA", username: "kasir", role: "kasir", active: true },
    ]);
    if (path === `/api/users/${cashierId}/outlets`) {
      if (route.request().method() === "PUT") submitted = route.request().postDataJSON();
      return respond(route, route.request().method() === "PUT" ? [mainId, branchId] : [mainId]);
    }
    return respond(route, []);
  });
  await page.goto("/pengguna");
  await page.getByRole("button", { name: "Outlet", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Penugasan outlet" })).toBeVisible();
  await page.getByLabel("Cabang Dua").check();
  await page.getByRole("button", { name: "Simpan Penugasan" }).click();
  await expect.poll(() => submitted).toEqual({ outletIds: [mainId, branchId] });
  await expect(page.getByRole("dialog", { name: "Penugasan outlet" })).toHaveCount(0);
});

test("active outlet scopes product and inventory API requests", async ({ page }) => {
  await session(page, "owner");
  await page.addInitScript((outletId) => {
    localStorage.setItem("nfpos_active_outlet", outletId);
  }, branchId);

  const scopedHeaders: Record<string, string | null> = {};
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me" || path === "/api/v2/context") return route.fallback();
    if (path === "/api/outlets") return respond(route, [
      { id: mainId, code: "MAIN", name: "Utama", active: true, isDefault: true },
      { id: branchId, code: "BRANCH", name: "Cabang Dua", active: true, isDefault: false },
    ]);
    if (path === "/api/products" || path === "/api/stock-history") {
      scopedHeaders[path] = route.request().headers()["x-outlet-id"] ?? null;
      return respond(route, []);
    }
    return respond(route, []);
  });

  await page.goto("/produk");
  await expect.poll(() => scopedHeaders["/api/products"]).toBe(branchId);

  await page.goto("/inventaris");
  await expect.poll(() => scopedHeaders["/api/stock-history"]).toBe(branchId);
});

test("empty restaurant offers owner direct table creation", async ({ page }) => {
  await session(page, "owner", true);
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me" || path === "/api/v2/context") return route.fallback();
    return respond(route, []);
  });
  await page.goto("/meja");
  await expect(page.getByText("Belum ada meja", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Tambah Meja", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Tambah Meja" })).toBeVisible();
});

test("cashier cannot open table creation from empty restaurant", async ({ page }) => {
  await session(page, "kasir", true);
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me" || path === "/api/v2/context") return route.fallback();
    return respond(route, []);
  });
  await page.goto("/meja");
  await expect(page.getByText("Belum ada meja", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Tambah Meja", exact: true })).toHaveCount(0);
  await expect(page.getByText(/hubungi owner\/admin/i)).toBeVisible();
});


test("dedicated kitchen account only navigates to price-free operator ticket route", async ({ page }) => {
  await session(page, "dapur", true);
  let operatorRequests = 0;
  let legacyRequests = 0;
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me" || path === "/api/v2/context") return route.fallback();
    if (path === "/api/restaurant/kitchen/operator") operatorRequests += 1;
    if (path === "/api/restaurant/kitchen") legacyRequests += 1;
    return respond(route, []);
  });
  await page.goto("/dapur");
  await expect(page.getByRole("heading", { name: "Dapur" })).toBeVisible();
  await expect.poll(() => operatorRequests).toBeGreaterThan(0);
  expect(legacyRequests).toBe(0);
  await expect(page.getByRole("link", { name: "Kasir", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Produk", exact: true })).toHaveCount(0);
  await page.goto("/kasir");
  await expect(page).toHaveURL(/\/dapur$/);
});

test("reports default to aggregate and explicitly filter all report requests by outlet", async ({ page }) => {
  await session(page, "owner");
  const selectedHeaders: Record<string, string | null> = {};
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me" || path === "/api/v2/context") return route.fallback();
    if (path === "/api/outlets") return respond(route, [
      { id: mainId, name: "Utama", active: true, isDefault: true },
      { id: branchId, name: "Cabang Dua", active: true, isDefault: false },
    ]);
    if (path.startsWith("/api/laporan/")) {
      selectedHeaders[path] = route.request().headers()["x-outlet-id"] ?? null;
      if (path.endsWith("/summary")) return respond(route, { omzet: 100, transaksi: 1, avg: 100, pelanggan: 1 });
      return respond(route, []);
    }
    return respond(route, []);
  });
  await page.goto("/laporan");
  await expect(page.getByLabel("Cakupan outlet laporan")).toBeVisible();
  await expect(page.getByLabel("Cakupan outlet laporan")).toHaveValue("");
  await expect.poll(() => selectedHeaders["/api/laporan/summary"]).toBeNull();
  await page.getByLabel("Cakupan outlet laporan").selectOption(branchId);
  await page.getByRole("button", { name: "Terapkan" }).click();
  await expect.poll(() => selectedHeaders["/api/laporan/summary"]).toBe(branchId);
  await expect.poll(() => selectedHeaders["/api/laporan/chart"]).toBe(branchId);
  await expect.poll(() => selectedHeaders["/api/laporan/top-products"]).toBe(branchId);
});

test("transaction history follows the selected outlet without showing stale rows", async ({ page }) => {
  await session(page, "owner");
  let releaseBranch!: () => void;
  const branchResponse = new Promise<void>((resolve) => { releaseBranch = resolve; });
  await page.route("**/api/outlets", (route) => respond(route, [
    { id: mainId, name: "Utama", active: true, isDefault: true },
    { id: branchId, name: "Cabang Dua", active: true, isDefault: false },
  ]));
  await page.route("**/api/transactions**", async (route) => {
    const outlet = route.request().headers()["x-outlet-id"];
    if (outlet === branchId) await branchResponse;
    return respond(route, [{
      id: outlet || mainId,
      noTrx: outlet === branchId ? "TRX-CABANG" : "TRX-UTAMA",
      tanggal: "2026-09-25T08:00:00Z",
      kasir: "Kasir QA",
      status: "paid",
      total: 100000,
      items: [],
    }]);
  });
  await page.goto("/transaksi");
  const outlet = page.getByLabel("Outlet aktif");
  await expect(outlet).toHaveValue(mainId);
  await expect(page.getByText("TRX-UTAMA")).toBeVisible();

  const search = page.getByPlaceholder("Cari transaksi...");
  await search.fill("TRX");
  const request = page.waitForRequest((entry) =>
    new URL(entry.url()).pathname === "/api/transactions" &&
    entry.headers()["x-outlet-id"] === branchId);
  await outlet.selectOption(branchId);
  expect(new URL((await request).url()).searchParams.get("search")).toBe("TRX");
  await expect(page.getByText("TRX-UTAMA")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Export" })).toBeDisabled();
  releaseBranch();

  await expect(page.getByText("TRX-CABANG")).toBeVisible();
  await expect(search).toHaveValue("TRX");
  await outlet.selectOption(mainId);
  await expect(page.getByText("TRX-UTAMA")).toBeVisible();
  await expect(page.getByText("TRX-CABANG")).toHaveCount(0);
});

test("settings toggle controls the automatic PPN used by the cashier", async ({ page }) => {
  await session(page, "owner");
  let settings = {
    namaToko: "Retail QA", alamat: "", telepon: "", email: "", website: "",
    headerStruk: "", footerStruk: "", showTax: false, showPoint: true,
    defaultTax: 0, minStok: 5, poinRate: 1,
  };
  await page.route("**/api/**", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/auth/me" || path === "/api/tenant/context") return route.fallback();
    if (path === "/api/settings") {
      if (request.method() === "PUT") {
        settings = request.postDataJSON();
        return respond(route, { ok: true });
      }
      return respond(route, settings);
    }
    if (path === "/api/products") return respond(route, [
      { id: "retail-product", nama: "Produk Retail", hargaJual: 100000, stok: 5, type: "goods", tracksStock: true },
    ]);
    if (path === "/api/payments/capabilities") return respond(route, { qrisEnabled: false });
    return respond(route, []);
  });
  page.on("dialog", (dialog) => dialog.accept());

  for (const enabled of [false, true, false]) {
    await page.goto("/pengaturan");
    const taxToggle = page.getByRole("checkbox", { name: "Aktifkan PPN otomatis di kasir" });
    await taxToggle.setChecked(enabled);
    await page.getByLabel("Tarif PPN otomatis (%)").fill("11");
    await expect(page.getByLabel("Email (opsional)")).toHaveValue("");
    const saved = page.waitForResponse((response) =>
      new URL(response.url()).pathname === "/api/settings" && response.request().method() === "PUT");
    await page.getByRole("button", { name: "Simpan", exact: true }).click();
    expect((await saved).ok()).toBe(true);
    expect(settings).toMatchObject({ showTax: enabled, defaultTax: 11, email: "" });

    await page.goto("/kasir");
    await page.getByRole("button", { name: "Tambah Produk Retail ke keranjang" }).click();
    const openCart = page.getByRole("button", { name: /Buka keranjang/ });
    if (await openCart.isVisible()) {
      await openCart.click();
    }
    await expect(page.getByLabel("Pajak persen")).toHaveValue(enabled ? "11" : "0");
    await expect(page.locator(".total-row")).toContainText(enabled ? /111\.000/ : /100\.000/);
  }
});


test("laundry operator only sees price-free work queue and cannot navigate to checkout", async ({ page }) => {
  await session(page, "laundry_operator", false, true);
  const calls: Array<{ path: string; method: string }> = [];
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me" || path === "/api/v2/context") return route.fallback();
    calls.push({ path, method: route.request().method() });
    if (path === "/api/laundry/operator") return respond(route, [{
      id: mainId, orderNumber: "LDR-QA-01", customerName: "Pelanggan QA",
      status: "received", notes: "Pisahkan warna", receivedAt: new Date().toISOString(),
      promisedAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      items: [{ nama: "Cuci Kering", unit: "kg", quantity: 2 }],
    }]);
    if (path === `/api/laundry/operator/${mainId}/status`) return respond(route, {
      id: mainId, status: "in_progress",
    });
    return respond(route, []);
  });
  await page.goto("/laundry/antrean");
  await expect(page.getByRole("heading", { name: "Antrean Laundry" })).toBeVisible();
  await expect(page.getByText("LDR-QA-01")).toBeVisible();
  await expect(page.getByText("Cuci Kering — 2 kg")).toBeVisible();
  await expect(page.getByText(/Rp\s*30/)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Kasir", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Mulai kerja" }).click();
  await expect.poll(() => calls.some((entry) => entry.path === `/api/laundry/operator/${mainId}/status` && entry.method === "POST")).toBe(true);
  await page.goto("/kasir");
  await expect(page).toHaveURL(/\/laundry\/antrean$/);
  expect(calls.some((entry) => entry.path.startsWith("/api/laundry/work-orders"))).toBe(false);
});

test("owner setup checklist is read-only, linked and clearly not a production release gate", async ({ page }) => {
  await session(page, "owner");
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me" || path === "/api/v2/context") return route.fallback();
    if (path === "/api/tenant/onboarding") return respond(route, {
      tenantId: mainId, mode: "demo", businessType: "food_beverage",
      completedRequired: 1, totalRequired: 3, requiredStepsComplete: false,
      steps: [
        { id: "business_profile", title: "Identitas usaha", description: "Isi alamat", actionPath: "/pengaturan", required: true, complete: false },
        { id: "catalog", title: "Katalog produk atau jasa", description: "Tambah produk", actionPath: "/produk", required: true, complete: true },
        { id: "staff_assignment", title: "Petugas outlet", description: "Opsional", actionPath: "/pengguna", required: false, complete: false },
      ],
    });
    return respond(route, []);
  });
  await page.goto("/mulai");
  await expect(page.getByRole("heading", { name: "Setup Usaha" })).toBeVisible();
  await expect(page.getByText("1 dari 3 langkah wajib")).toBeVisible();
  await expect(page.getByRole("note")).toContainText("bukan persetujuan rilis production");
  await expect(page.getByRole("link", { name: "Buka pengaturan" }).first()).toHaveAttribute("href", "/pengaturan");
  await expect(page.getByRole("heading", { name: "Petugas outlet" })).toBeVisible();
});

test("cashier cannot directly open owner setup checklist", async ({ page }) => {
  await session(page, "kasir");
  await page.goto("/mulai");
  await expect(page).toHaveURL(/\/kasir$/);
  await expect(page.getByRole("link", { name: "Setup Usaha" })).toHaveCount(0);
});

test("owner payment triage shows unresolved provider reference without charge or cancel actions", async ({ page }) => {
  await session(page, "owner");
  let requestedOutlet: string | null = null;
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me" || path === "/api/v2/context") return route.fallback();
    if (path === "/api/outlets") return respond(route, [
      { id: mainId, name: "Utama", active: true, isDefault: true },
    ]);
    if (path === "/api/payments/attention") {
      requestedOutlet = route.request().headers()["x-outlet-id"] ?? null;
      return respond(route, {
        outletId: mainId, total: 1, hasMore: false,
        items: [{
          paymentId: "77777777-7777-7777-7777-777777777777",
          transactionId: "88888888-8888-8888-8888-888888888888",
          providerReferenceId: "nf-77777777777777777777777777777777",
          providerPaymentRequestId: null, status: "creating",
          reason: "provider_request_unknown", amount: 25000,
          currency: "IDR", createdAt: "2026-09-26T12:00:00Z", expiresAt: null,
        }],
      });
    }
    return respond(route, []);
  });
  await page.goto("/pembayaran/perlu-perhatian");
  await expect(page.getByRole("heading", { name: "Status Pembayaran" })).toBeVisible();
  await expect(page.getByText("1 pembayaran belum final")).toBeVisible();
  await expect(page.getByText("nf-77777777777777777777777777777777")).toBeVisible();
  await expect(page.getByText(/jangan buat QRIS baru/i)).toBeVisible();
  await expect(page.getByRole("button", { name: /buat qr|cancel|batal/i })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Status Pembayaran" })).toBeVisible();
  await expect.poll(() => requestedOutlet).toBe(mainId);
  await page.getByRole("button", { name: "Periksa Lagi" }).click();
  await expect(page.getByText("1 pembayaran belum final")).toBeVisible();
});

test("cashier cannot open payment triage page or see its navigation", async ({ page }) => {
  await session(page, "kasir");
  await page.goto("/pembayaran/perlu-perhatian");
  await expect(page).toHaveURL(/\/kasir$/);
  await expect(page.getByRole("link", { name: "Status Pembayaran" })).toHaveCount(0);
});