import { expect, test, type Route } from "@playwright/test";

const outletId = "11111111-1111-1111-1111-111111111111";
const actorId = "22222222-2222-2222-2222-222222222222";
const productId = "33333333-3333-3333-3333-333333333333";
const staffId = "44444444-4444-4444-4444-444444444444";
const chairId = "55555555-5555-5555-5555-555555555555";
const customerId = "66666666-6666-6666-6666-666666666666";
const appointmentId = "77777777-7777-7777-7777-777777777777";
const version = "salon-ci-configuration-version";
const path = "/api/salon/appointments";
function json(route: Route, data: unknown) {
  return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(data) });
}
test("salon booking transmits exact slot/version and permits reasoned cancellation", async ({ page }) => {
  const day = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const slot = { startUtc: day + "T02:00:00Z", endUtc: day + "T02:30:00Z", blockedUntilUtc: day + "T02:45:00Z" };
  let state = "";
  let bookings = 0;
  let cancellations = 0;
  const appointment = () => ({
    id: appointmentId, productId, staffId, chairId, customerId, productName: "Potong rambut QA",
    staffName: "Stylist QA", chairCode: "CI-1", customerName: "Pelanggan QA", ...slot, price: 85000, status: state,
  });
  await page.addInitScript(({ outletId }) => {
    localStorage.setItem("nfpos_token", "synthetic-salon-ci");
    localStorage.setItem("nfpos_active_outlet", outletId);
  }, { outletId });
  await page.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/auth/me") return json(route, { id: actorId, nama: "Kasir QA", username: "salonqa", role: "kasir" });
    if (url.pathname === "/api/v2/context") return json(route, {
      tenantId: "99999999-9999-9999-9999-999999999999", namaToko: "Salon QA", businessType: "salon_barbershop",
      role: "kasir", capabilities: ["core_pos", "customers", "appointments"],
    });
    if (url.pathname === "/api/outlets") return json(route, [{ id: outletId, code: "QA", name: "Outlet QA", active: true, isDefault: true }]);
    if (url.pathname === "/api/customers") return json(route, [{ id: customerId, nama: "Pelanggan QA" }]);
    if (url.pathname === "/api/salon/configuration") return json(route, {
      version, timeZone: "Asia/Jakarta",
      configuration: { services: [{ productId, staffIds: [staffId], durationMinutes: 30, bufferMinutes: 15 }], chairs: [{ id: chairId, code: "CI-1", active: true }] },
      availableServices: [{ id: productId, name: "Potong rambut QA" }],
      availableStaff: [{ id: staffId, name: "Stylist QA" }],
    });
    if (url.pathname === path + "/waitlist") return json(route, []);
    if (url.pathname === path + "/slots") {
      expect(url.searchParams.get("date")).toBe(day);
      expect(request.headers()["x-outlet-id"]).toBe(outletId);
      return json(route, { configurationVersion: version, timeZone: "Asia/Jakarta", price: 85000, slots: [slot] });
    }
    if (url.pathname === path && request.method() === "POST") {
      expect(request.postDataJSON()).toMatchObject({ productId, staffId, chairId, customerId, start: slot.startUtc,
        configurationVersion: version, expectedPrice: 85000, requestId: expect.any(String) });
      expect(request.headers()["x-outlet-id"]).toBe(outletId);
      bookings++;
      state = "booked";
      return json(route, appointment());
    }
    if (url.pathname === path + "/" + appointmentId + "/cancel") {
      expect(request.postDataJSON()).toEqual({ reason: "Perubahan jadwal QA" });
      cancellations++;
      state = "cancelled";
      return json(route, appointment());
    }
    if (url.pathname === path) return json(route, { timeZone: "Asia/Jakarta", appointments: state && url.searchParams.get("date") === day ? [appointment()] : [] });
    return json(route, []);
  });

  await page.goto("/salon");
  const panel = page.locator("section").filter({ has: page.getByRole("heading", { name: "Appointment & kalender" }) });
  await expect(panel.getByRole("heading", { name: "Appointment & kalender" })).toBeVisible();
  await panel.getByLabel("Tanggal", { exact: true }).fill(day);
  await panel.getByRole("combobox", { name: "Jasa", exact: true }).selectOption(productId);
  await panel.getByRole("combobox", { name: "Stylist", exact: true }).selectOption(staffId);
  await panel.getByRole("combobox", { name: "Kursi", exact: true }).selectOption(chairId);
  await panel.getByRole("combobox", { name: "Pelanggan", exact: true }).selectOption(customerId);
  await panel.getByRole("button", { name: "Cek slot tersedia" }).click();
  await expect(panel.getByRole("button", { name: "Simpan booking" })).toBeDisabled();
  await panel.locator('button[aria-pressed="false"]').click();
  await panel.getByRole("button", { name: "Simpan booking" }).click();
  await expect(panel.getByText(/Booking tercatat/)).toBeVisible();
  await expect(panel.getByText(/Pelanggan QA · Stylist QA · Kursi CI-1/)).toBeVisible();
  await panel.getByRole("button", { name: "Batalkan", exact: true }).click();
  await expect(panel.getByRole("button", { name: "Konfirmasi pembatalan" })).toBeDisabled();
  await panel.getByLabel("Alasan pembatalan").fill("Perubahan jadwal QA");
  await panel.getByRole("button", { name: "Konfirmasi pembatalan" }).click();
  await expect(panel.getByText(/Kursi CI-1.*Dibatalkan/)).toBeVisible();
  expect(bookings).toBe(1);
  expect(cancellations).toBe(1);
});
