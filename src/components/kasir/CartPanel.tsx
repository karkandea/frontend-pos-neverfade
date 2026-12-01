import { useEffect, useRef, useState } from "react";

import { useDialogFocus } from "./useDialogFocus";

type CartItem = {
  lineKey: string;
  id: string;
  nama: string;
  variantLabel?: string;
  manualPriceLevelId?: string | null;
  priceLevelName?: string;
  referenceUnitPrice?: number;
  priceOverride?: { unitPrice: number; reason: string; internalNote?: string } | null;
  priceOptions?: { id: string; name: string; unitPrice: number; minQuantity: number; allowBelowMinimum: boolean }[];
  hargaJual: number;
  qty: number;
  subtotal: number;
  unit?: string;
  note?: string;
};

type Customer = {
  id: string;
  nama: string;
};

type Props = {
  submitting: boolean;
  locked?: boolean;
  priceOverrideEnabled?: boolean;
  priceApprovalRequired?: boolean;
  priceApprovalReady?: boolean;
  priceApprovalMessage?: string;
  priceApprovalBusy?: boolean;
  onRequestPriceApproval?: () => void;

  items: CartItem[];
  customers: Customer[];

  customerId: string;
  discount: number;
  tax: number;
  taxLocked?: boolean;

  subtotal: number;
  total: number;

  paymentMethod: "tunai" | "qris";
  qrisEnabled: boolean;
  qrisSandbox: boolean;
  paid: number;
  change: number;
  totalsValid: boolean;

  onCustomerChange: (value: string) => void;
  onDiscountChange: (value: number) => void;
  onTaxChange: (value: number) => void;
  onPaymentMethodChange: (
    value: "tunai" | "qris"
  ) => void;
  onPaidChange: (value: number) => void;

  onIncrease: (id: string) => void;
  onDecrease: (id: string) => void;
  onPriceLevelChange: (id: string, priceLevelId: string) => void;
  onPriceOverrideChange: (lineKey: string, override: { unitPrice: number; reason: string; internalNote?: string } | null) => void;
  onNoteChange: (id: string, note: string) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
  onCheckout: () => void;
};

const rupiah = (value: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);

export default function CartPanel({
  submitting,
  locked = false,
  priceOverrideEnabled = false,
  priceApprovalRequired = false,
  priceApprovalReady = false,
  priceApprovalMessage = "",
  priceApprovalBusy = false,
  onRequestPriceApproval,
  items,
  customers,

  customerId,
  discount,
  tax,
  taxLocked = false,

  subtotal,
  total,

  paymentMethod,
  qrisEnabled,
  qrisSandbox,
  paid,
  change,
  totalsValid,

  onCustomerChange,
  onDiscountChange,
  onTaxChange,
  onPaymentMethodChange,
  onPaidChange,

  onIncrease,
  onDecrease,
  onPriceLevelChange,
  onPriceOverrideChange,
  onNoteChange,
  onRemove,
  onClear,
  onCheckout,
}: Props) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openPriceOverrides, setOpenPriceOverrides] = useState<Record<string, boolean>>({});
  const dialogRef = useRef<HTMLDivElement>(null);
  const unitCount = items.reduce(
    (sum, item) => sum + item.qty,
    0
  );
  const invalidPriceOverride = items.some((item) => item.priceOverride &&
    (!Number.isFinite(item.priceOverride.unitPrice) || item.priceOverride.unitPrice <= 0 || !item.priceOverride.reason.trim()));
  const checkoutDisabled =
    items.length === 0 ||
    invalidPriceOverride ||
    (priceApprovalRequired && !priceApprovalReady) || priceApprovalBusy ||
    submitting ||
    !totalsValid ||
    (paymentMethod === "tunai" && paid < total);

  useDialogFocus(
    mobileOpen,
    dialogRef,
    () => setMobileOpen(false)
  );

  useEffect(() => {
    if (!mobileOpen || !window.matchMedia("(max-width: 950px)").matches) {
      return;
    }

    const previousOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";

    return () => {
      document.documentElement.style.overflow = previousOverflow;
    };
  }, [mobileOpen]);

  function decreaseItem(lineKey: string) {
    const item = items.find((entry) => entry.lineKey === lineKey);
    if (items.length === 1 && item?.qty === 1) {
      setMobileOpen(false);
    }
    onDecrease(lineKey);
  }

  function removeItem(lineKey: string) {
    if (items.length === 1) {
      setMobileOpen(false);
    }
    onRemove(lineKey);
  }

  function clearItems() {
    setMobileOpen(false);
    onClear();
  }

  function checkoutItems() {
    setMobileOpen(false);
    onCheckout();
  }

  return (
    <>
      {items.length > 0 ? (
        <button
          type="button"
          className="mobile-cart-dock"
          onClick={() => setMobileOpen(true)}
          aria-label={`Buka keranjang, ${unitCount} item, total ${rupiah(total)}`}
        >
          <span className="mobile-cart-dock-count">
            <span className="mobile-cart-badge" aria-hidden="true">{unitCount}</span>
            <span>
              <small>Keranjang</small>
              <strong>{rupiah(total)}</strong>
            </span>
          </span>
          <span className="mobile-cart-dock-action">Lihat</span>
        </button>
      ) : null}

      <div
        className={mobileOpen ? "pos-right mobile-cart-open" : "pos-right"}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            setMobileOpen(false);
          }
        }}
      >
        <div
          ref={dialogRef}
          className="pos-cart"
          tabIndex={mobileOpen ? -1 : undefined}
          role={mobileOpen ? "dialog" : undefined}
          aria-modal={mobileOpen ? true : undefined}
          aria-label={mobileOpen ? "Keranjang transaksi" : undefined}
        >
          <div className="cart-header">
            <div>
              <h3>Keranjang</h3>

              <div className="cart-count">
                {items.length} produk · {unitCount} item
              </div>
            </div>

            <button
              type="button"
              className="mobile-cart-close"
              aria-label="Tutup keranjang"
              onClick={() => setMobileOpen(false)}
            >
              ×
            </button>
          </div>

          <div className="cart-scroll-area">
            <div className="cart-customer-select">
              <label htmlFor="pos-customer">Pelanggan</label>
              <select
                id="pos-customer"
                value={customerId}
                disabled={locked}
                onChange={(e) =>
                  onCustomerChange(e.target.value)
                }
              >
                <option value="">
                  Pelanggan Umum
                </option>

                {customers.map((customer) => (
                  <option
                    key={customer.id}
                    value={customer.id}
                  >
                    {customer.nama}
                  </option>
                ))}
              </select>
              <small className="cart-customer-hint">
                Pelanggan Umum untuk pembelian tanpa akun member, berlaku di semua jenis usaha.
                Pilih pelanggan terdaftar agar transaksi dan poin tercatat ke akun pelanggan.
              </small>
            </div>

            <div className="cart-section-label">Produk</div>

            <div className="cart-items">
              {items.length === 0 ? (
                <div className="cart-empty">
                  <p>Keranjang kosong</p>
                </div>
              ) : (
                items.map((item) => (
                  <div
                    key={item.lineKey}
                    className="cart-item"
                  >
                    <div className="cart-item-info">
                      <strong className="cart-item-name">{item.nama}</strong>

                      <small className="cart-item-price">
                        {rupiah(item.hargaJual)}
                        {item.priceLevelName ? ` · ${item.priceLevelName}` : " · Satuan"}
                      </small>

                      {item.priceOptions && item.priceOptions.length > 0 ? (
                        <select
                          aria-label={`Level harga ${item.nama}`}
                          value={item.manualPriceLevelId ?? ""}
                          disabled={locked}
                          onChange={(event) =>
                            onPriceLevelChange(item.lineKey, event.target.value)
                          }
                        >
                          <option value="">Otomatis</option>
                          {item.priceOptions.map((option) => (
                            <option key={option.id} value={option.id}>
                              {option.name} · {rupiah(option.unitPrice)} · {option.allowBelowMinimum ? "manual" : "min " + option.minQuantity}
                            </option>
                          ))}
                        </select>
                      ) : null}

                      {priceOverrideEnabled ? (
                        <div className="cart-price-override">
                          <button type="button" className="cart-price-override-toggle" disabled={locked}
                            aria-expanded={openPriceOverrides[item.lineKey] ?? Boolean(item.priceOverride)}
                            onClick={() => setOpenPriceOverrides((current) => ({
                              ...current, [item.lineKey]: !(current[item.lineKey] ?? Boolean(item.priceOverride)),
                            }))}>{item.priceOverride ? "Edit harga khusus" : onRequestPriceApproval ? "Ajukan harga khusus" : "Ubah harga"}</button>
                          {(openPriceOverrides[item.lineKey] ?? Boolean(item.priceOverride)) ? (
                            <div className="cart-price-override-fields">
                              <small>Harga normal: {rupiah(item.referenceUnitPrice ?? item.hargaJual)}</small>
                              <label>Harga khusus / unit
                                <input type="number" min="0.01" step="1" inputMode="decimal"
                                  value={item.priceOverride?.unitPrice ?? ""} disabled={locked}
                                  onChange={(event) => onPriceOverrideChange(item.lineKey, {
                                    unitPrice: Number(event.target.value) || 0,
                                    reason: item.priceOverride?.reason ?? "",
                                    internalNote: item.priceOverride?.internalNote ?? "",
                                  })} placeholder="Harga final" />
                              </label>
                              <label>Alasan perubahan (wajib)
                                <input type="text" maxLength={200} value={item.priceOverride?.reason ?? ""} disabled={locked}
                                  onChange={(event) => onPriceOverrideChange(item.lineKey, {
                                    unitPrice: item.priceOverride?.unitPrice ?? 0,
                                    reason: event.target.value,
                                    internalNote: item.priceOverride?.internalNote ?? "",
                                  })} placeholder="Contoh: promo khusus" />
                              </label>
                              <label>Catatan internal (opsional)
                                <input type="text" maxLength={500} value={item.priceOverride?.internalNote ?? ""} disabled={locked}
                                  onChange={(event) => onPriceOverrideChange(item.lineKey, {
                                    unitPrice: item.priceOverride?.unitPrice ?? 0,
                                    reason: item.priceOverride?.reason ?? "",
                                    internalNote: event.target.value,
                                  })} placeholder="Keterangan tambahan" />
                              </label>
                              {item.priceOverride ? <button type="button" className="cart-price-override-reset" disabled={locked}
                                onClick={() => { onPriceOverrideChange(item.lineKey, null); setOpenPriceOverrides((current) => ({ ...current, [item.lineKey]: false })); }}>
                                Hapus harga khusus
                              </button> : null}
                            </div>
                          ) : null}
                        </div>
                      ) : null}

                      <label className="cart-item-note-label">
                        Catatan pesanan
                        <textarea
                          aria-label={`Catatan ${item.nama}`}
                          placeholder="Contoh: tanpa gula, ekstra pedas"
                          rows={2}
                          maxLength={500}
                          value={item.note ?? ""}
                          disabled={locked}
                          onChange={(event) => onNoteChange(item.lineKey, event.target.value)}
                        />
                      </label>

                      <div className="cart-item-controls">
                        <button
                          type="button"
                          className="qty-btn"
                          aria-label={`Kurangi ${item.nama}`}
                          disabled={locked}
                          onClick={() => decreaseItem(item.lineKey)}
                        >
                          −
                        </button>

                        <span className="qty-display" aria-live="polite">
                          {item.qty}
                          {item.unit ? ` ${item.unit}` : ""}
                        </span>

                        <button
                          type="button"
                          className="qty-btn"
                          aria-label={`Tambah ${item.nama}`}
                          disabled={locked}
                          onClick={() => onIncrease(item.lineKey)}
                        >
                          +
                        </button>
                      </div>
                    </div>

                    <div className="cart-item-end">
                      <div className="cart-item-total">
                        {rupiah(item.subtotal)}
                      </div>
                      <button
                        type="button"
                        className="btn-remove-item"
                        aria-label={`Hapus ${item.nama} dari keranjang`}
                        disabled={locked}
                        onClick={() => removeItem(item.lineKey)}
                      >
                        ×
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="cart-summary">
              <div className="summary-row">
                <span>Subtotal</span>
                <span>{rupiah(subtotal)}</span>
              </div>

              <div className="summary-row">
                <span>Diskon</span>

                <div className="discount-input-wrap">
                  <input
                    aria-label="Diskon persen"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={100}
                    disabled={locked}
                    value={discount}
                    onChange={(e) =>
                      onDiscountChange(
                        Number(e.target.value)
                      )
                    }
                  />

                  <span>%</span>
                </div>
              </div>

              <div className="summary-row">
                <span>Pajak (PPN){taxLocked ? " · mengikuti pengaturan usaha" : ""}</span>

                <div className="discount-input-wrap">
                  <input
                    aria-label="Pajak persen"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={100}
                    disabled={locked || taxLocked}
                    value={tax}
                    onChange={(e) =>
                      onTaxChange(
                        Number(e.target.value)
                      )
                    }
                  />

                  <span>%</span>
                </div>
              </div>

              <div className="summary-row total-row">
                <span>TOTAL</span>

                <span>{rupiah(total)}</span>
              </div>
              {!totalsValid ? (
                <p className="financial-validation-error" role="alert">
                  Diskon dan pajak harus antara 0–100%.
                </p>
              ) : null}
            </div>

            {priceApprovalRequired && items.some(item => item.priceOverride) && (
              <div className="payment-recovery-banner" role="status">
                <strong>Harga khusus membutuhkan persetujuan owner.</strong>
                <span>{priceApprovalMessage || "Ajukan harga sebelum menerima uang."}</span>
                <button type="button" className="btn-secondary"
                  disabled={invalidPriceOverride || submitting || locked || priceApprovalBusy || !totalsValid}
                  onClick={onRequestPriceApproval}>
                  {priceApprovalBusy ? "Memeriksa..." : priceApprovalReady ? "Periksa persetujuan" : "Ajukan / periksa persetujuan"}
                </button>
              </div>
            )}
            <div className="payment-method">
              <div className="payment-label">
                Metode Pembayaran
              </div>

              <div className="payment-options">
                <button
                  type="button"
                  className={
                    paymentMethod === "tunai"
                      ? "pay-btn active"
                      : "pay-btn"
                  }
                  aria-pressed={paymentMethod === "tunai"}
                  onClick={() =>
                    onPaymentMethodChange("tunai")
                  }
                >
                  TUNAI
                </button>

                {qrisEnabled ? (
                  <button
                    type="button"
                    className={
                      paymentMethod === "qris"
                        ? "pay-btn active"
                        : "pay-btn"
                    }
                    aria-pressed={paymentMethod === "qris"}
                    onClick={() =>
                      onPaymentMethodChange("qris")
                    }
                  >
                    QRIS
                  </button>
                ) : null}
              </div>

              {qrisEnabled && qrisSandbox ? (
                <div className="payment-sandbox-warning" role="alert">
                  SANDBOX — TIDAK ADA DANA NYATA
                </div>
              ) : null}
            </div>

            {paymentMethod === "tunai" && (!priceApprovalRequired || priceApprovalReady) && (
              <div className="cash-input-wrap">
                <label htmlFor="cash-received">Uang Diterima</label>

                <input
                  id="cash-received"
                  type="text"
                  inputMode="numeric"
                  enterKeyHint="done"
                  placeholder="0"
                  value={paid > 0 ? String(paid) : ""}
                  onChange={(e) =>
                    onPaidChange(
                      Number(e.target.value.replace(/\D/g, ""))
                    )
                  }
                />

                <div className="cash-quick-actions">
                  <button
                    type="button"
                    className="cash-quick-btn"
                    disabled={total <= 0 || submitting}
                    onClick={() => onPaidChange(total)}
                  >
                    Uang Pas
                  </button>
                </div>

                <div className="change-row">
                  <span>Kembalian</span>

                  <span className="change-amount">
                    {rupiah(change)}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="cart-checkout-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={clearItems}
              disabled={items.length === 0 || submitting || locked}
            >
              Kosongkan
            </button>

            <button
              type="button"
              className="btn-checkout"
              disabled={checkoutDisabled}
              onClick={checkoutItems}
            >
              <span>Proses Transaksi</span>
              <strong className="checkout-total">{rupiah(total)}</strong>
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
