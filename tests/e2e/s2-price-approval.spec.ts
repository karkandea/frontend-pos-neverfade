import { expect, test, type Page, type Route } from "@playwright/test";
test.skip(process.env.NF_S2_CASH_OPTIN_SMOKE !== "1", "Requires isolated flagged build");
const productId = "22222222-2222-2222-2222-222222222222";
const variantId = "33333333-3333-3333-3333-333333333333";
const wholesaleId = "44444444-4444-4444-4444-444444444444";
const resellerId = "55555555-5555-5555-5555-555555555555";
const catalog = {
  priceLevels: [
    { id: wholesaleId, code: "grosir", name: "Grosir", sortOrder: 1, active: true, allowBelowMinimum: false },
    { id: resellerId, code: "reseller", name: "Reseller", sortOrder: 2, active: true, allowBelowMinimum: true },
  ],
  products: [
    {
      id: productId,
      kode: "TSHIRT",
      barcode: "",
      nama: "Kaos Oversize",
      kategori: "Fashion",
      hargaModal: 50000,
      hargaJual: 100000,
      stok: 10,
      supplier: "QA",
      satuan: "pcs",
      deskripsi: "",
      type: "goods",
      tracksStock: true,
      quantityPrecision: 0,
      variants: [
        {
          id: variantId,
          productId,
          sku: "TSHIRT-BLK-M",
          barcode: "8991111111111",
          label: "Black / M",
          option1Name: "Size",
          option1Value: "M",
          option2Name: "Color",
          option2Value: "Black",
          option3Name: "",
          option3Value: "",
          hargaModal: null,
          hargaJual: null,
          stok: 10,
          active: true,
        },
      ],
      prices: [
        {
          id: "66666666-6666-6666-6666-666666666666",
          productId,
          productVariantId: null,
          priceLevelId: wholesaleId,
          priceLevelCode: "grosir",
          priceLevelName: "Grosir",
          priceLevelSortOrder: 1,
          priceLevelAllowBelowMinimum: false,
          minQuantity: 6,
          unitPrice: 85000,
        },
        {
          id: "77777777-7777-7777-7777-777777777777",
          productId,
          productVariantId: null,
          priceLevelId: resellerId,
          priceLevelCode: "reseller",
          priceLevelName: "Reseller",
          priceLevelSortOrder: 2,
          priceLevelAllowBelowMinimum: true,
          minQuantity: 999,
          unitPrice: 80000,
        },
      ],
    },
  ],
};
function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}


const outletId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const tenantId = "99999999-9999-9999-9999-999999999999";
const cashierId = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const ownerId = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const quoteId = "dddddddd-dddd-dddd-dddd-dddddddddddd";
const quoteVersion = "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee";
const transactionId = "ffffffff-ffff-ffff-ffff-ffffffffffff";
async function setup(page: Page, role: "owner" | "kasir", handler: (route: Route) => Promise<boolean>) {
  await page.addInitScript(outlet => {
    localStorage.setItem("nfpos_token", "isolated-price-approval-qa");
    localStorage.setItem("nfpos_active_outlet", outlet);
  }, outletId);
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me") return json(route, { id: role === "owner" ? ownerId : cashierId, nama: role, username: role, role });
    if (path === "/api/v2/context") return json(route, { tenantId, namaToko: "QA Fashion", businessType: "fashion_retail", role,
      capabilities: ["core_pos", "inventory", "customers", "reports", "product_variants", "multi_pricing"] });
    if (path === "/api/outlets") return json(route, [{ id: outletId, code: "QA", name: "QA", isDefault: true, active: true }]);
    if (path === "/api/retail/catalog") return json(route, catalog);
    if (path === "/api/retail/price-override-policy") return json(route, { enabled: true, canOverride: role === "owner", allowedRoles: ["owner"] });
    if (path === "/api/customers") return json(route, []);
    if (path === "/api/settings") return json(route, { showTax: false, defaultTax: 0, headerStruk: "QA", footerStruk: "QA" });
    if (path === "/api/payments/capabilities") return json(route, { qrisEnabled: false, mode: "disabled" });
    if (path === "/api/payments/current" || path === "/api/v2/sales/cash/current") return route.fulfill({ status: 204, body: "" });
    if (await handler(route)) return;
    return json(route, []);
  });
}
function snapshot(status: string, lineKey = "12345678-1234-1234-1234-123456789abc") {
  return { quoteId, quoteVersion, outletId, status, expiresAt: "2099-01-01T00:00:00Z", approvalRequired: true,
    approvalActorUserId: status === "quoted" ? ownerId : null,
    stockReserved: false, subtotal: 75000, discount: 0, discountPercent: 0, taxRatePercent: 0, tax: 0, serviceCharge: 0, total: 75000, currency: "IDR", warnings: [],
    lines: [{ lineKey, productId, variantId, productName: "Kaos Oversize", unit: "pcs", quantity: 1, referenceUnitPrice: 100000,
      unitPrice: 75000, subtotal: 75000, priceAdjustmentReason: "Promo QA" }] };
}

test("cashier cannot tender until owner approves exact quote", async ({ page }) => {
  let approved = false, requests = 0, prepares = 0, commits = 0, lineKey = "";
  await setup(page, "kasir", async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (path === "/api/v2/sales/quotes" && req.method() === "POST") {
      const body = req.postDataJSON();
      expect(body.requestPriceApproval).toBe(true);
      expect(body.lines[0].priceAdjustment).toMatchObject({ unitPrice: 75000, reason: "Promo QA" });
      lineKey = body.lines[0].lineKey;
      requests++; await json(route, { data: snapshot("pending_approval", lineKey), meta: {} }); return true;
    }
    if (path === "/api/v2/sales/quotes/" + quoteId) {
      await json(route, { data: snapshot(approved ? "quoted" : "pending_approval", lineKey), meta: {} }); return true;
    }
    if (path === "/api/v2/sales/cash/prepare") {
      prepares++; expect(approved).toBe(true); expect(req.postDataJSON().quoteId).toBe(quoteId);
      await json(route, { status: "prepared", quoteId, quoteVersion }); return true;
    }
    if (path === "/api/v2/sales/cash") {
      commits++; expect(approved).toBe(true); expect(req.postDataJSON().quoteId).toBe(quoteId);
      await json(route, { data: { id: transactionId }, meta: {} }); return true;
    }
    if (path === "/api/transactions/" + transactionId) {
      await json(route, { id: transactionId, noTrx: "TRX-QA", status: "paid", subtotal: 75000, total: 75000, discAmt: 0, taxAmt: 0, dibayar: 75000, kembalian: 0, metodePembayaran: "tunai", items: [] }); return true;
    }
    return false;
  });
  await page.goto("/kasir");
  await page.getByRole("button", { name: "Tambah Kaos Oversize · Black / M ke keranjang" }).click();
  await page.getByRole("button", { name: "Ajukan harga khusus", exact: true }).click();
  await page.getByLabel("Harga khusus / unit").fill("75000");
  await page.getByLabel("Alasan perubahan (wajib)").fill("Promo QA");
  await expect(page.getByRole("button", { name: /Proses Transaksi/ })).toBeDisabled();
  await expect(page.locator("#cash-received")).toHaveCount(0);
  await page.getByRole("button", { name: "Ajukan / periksa persetujuan" }).click();
  await expect(page.getByText(/Menunggu owner/)).toBeVisible();
  expect(prepares).toBe(0); expect(commits).toBe(0);
  approved = true;
  await page.getByRole("button", { name: "Ajukan / periksa persetujuan" }).click();
  await expect(page.getByText(/Disetujui owner/)).toBeVisible();
  await page.locator("#cash-received").fill("75000");
  await page.getByRole("button", { name: /Proses Transaksi/ }).click();
  await expect(page.getByRole("heading", { name: "Transaksi Berhasil" })).toBeVisible();
  expect(requests).toBe(1); expect(prepares).toBe(1); expect(commits).toBe(1);
});

test("owner sees requested prices and sends exact version decision", async ({ page }) => {
  let decision: unknown = null;
  await setup(page, "owner", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/retail/price-approvals") {
      await json(route, [{ requesterId: cashierId, quote: snapshot("pending_approval") }]); return true;
    }
    if (path === "/api/retail/price-approvals/" + quoteId + "/decision") {
      decision = route.request().postDataJSON(); await json(route, snapshot("quoted")); return true;
    }
    return false;
  });
  await page.goto("/kasir");
  await page.getByRole("button", { name: "Muat pengajuan harga" }).click();
  await expect(page.getByText("Alasan: Promo QA")).toBeVisible();
  await page.getByLabel("Alasan keputusan").fill("Promo disetujui");
  await page.getByRole("button", { name: "Setujui", exact: true }).click();
  await expect.poll(() => decision).toMatchObject({ quoteVersion, approve: true, reason: "Promo disetujui" });
});
