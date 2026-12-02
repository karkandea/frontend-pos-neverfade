import { useEffect, useMemo, useRef, useState } from "react";

import CartPanel from "../components/kasir/CartPanel";
import PriceApprovalInbox from "../components/kasir/PriceApprovalInbox";
import ProductGrid from "../components/kasir/ProductGrid";
import QrisPaymentModal from "../components/kasir/QrisPaymentModal";
import ReceiptModal from "../components/kasir/ReceiptModal";
import PaymentSuccessModal from "../components/kasir/PaymentSuccessModal";
import AppShell from "../components/layout/AppShell";
import RegisterShiftPanel from "../components/kasir/RegisterShiftPanel";
import api from "../lib/api";
import { getActiveOutletId, OUTLET_CHANGED_EVENT } from "../lib/outlet";
import { useAuthStore } from "../stores/auth";
import { abandonPreparedCashSale, commitCashSale, createSaleQuote, findCommittedCashSale,
  getCurrentPreparedCashSale, getRetailPriceOverridePolicy, getSaleQuote, prepareCashSale, type PreparedCashSale, type SaleQuote } from "../lib/saleQuote";
import { clearConfirmedCashSale, isDefiniteCashRejection, readPendingCashSale,
  savePendingCashSale, type PendingCashSale } from "../lib/pendingCashSale";
import { flattenRetailCatalog, getRetailPriceOptions, resolveProductRetailPrice } from "../lib/retailPricing";
import {
  clearRestaurantCheckout,
  getRestaurantCheckout,
  markRestaurantCheckoutTransaction,
  resetRestaurantCheckoutTransaction,
  saveRestaurantCheckout,
  type RestaurantCheckoutContext,
} from "../lib/restaurantCheckout";
import {
  clearLaundryCheckout,
  getLaundryCheckout,
  markLaundryCheckoutTransaction,
  resetLaundryCheckoutTransaction,
  type LaundryCheckoutContext,
} from "../lib/laundryCheckout";
import type { LaundryWorkOrder } from "../types/laundry";
import type { Product } from "../types/product";
import type { RetailCatalog } from "../types/retail";
import { useTenantContextStore } from "../stores/tenantContext";
import type { RestaurantOrder, RestaurantProduct } from "../types/restaurant";
import type {
  PaymentCapabilities,
  PaymentStatus,
  QrisPayment,
} from "../types/payment";

type Customer = {
  id: string;
  nama: string;
};

type PriceOverrideDraft = { unitPrice: number; reason: string; internalNote?: string };

type CartItem = {
  lineKey: string;
  restaurantOrderItemId?: string;
  id: string;
  parentProductId?: string;
  productVariantId?: string;
  variantLabel?: string;
  priceLevelId?: string | null;
  manualPriceLevelId?: string | null;
  priceLevelName?: string;
  referenceUnitPrice?: number;
  priceOverride?: PriceOverrideDraft | null;
  priceOptions?: { id: string; name: string; unitPrice: number; minQuantity: number; allowBelowMinimum: boolean }[];
  nama: string;
  hargaJual: number;
  qty: number;
  subtotal: number;
  productType?: "goods" | "service";
  tracksStock?: boolean;
  quantityPrecision?: number;
  unit?: string;
  quantity?: number;
  note?: string;
};

type Settings = {
  showTax: boolean;
  defaultTax: number;
  headerStruk: string;
  footerStruk: string;
};

type ReceiptData = {
  transactionId: string;
  customerId?: string | null;
  transactionDate: string;
  noTrx: string;
  kasir?: string;
  subtotal: number;
  discAmt: number;
  taxAmt: number;
  total: number;
  dibayar: number;
  kembalian: number;
  metodePembayaran: string;
  items: CartItem[];
};

type PaymentMethod = "tunai" | "qris";

type TransactionResponse = ReceiptData & {
  id: string;
  createdAt?: string;
};

const PAYMENT_POLL_INTERVAL_MS = 1000;
const ACTIVE_QRIS_KEY = "nfpos_active_qris";
/** Enabled only in deliberately configured Sprint 2 QA builds; never default-on. */
const S2_CASH_CHECKOUT_ENABLED = import.meta.env.VITE_S2_CASH_CHECKOUT === "enabled";

function wait(milliseconds: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(resolve, milliseconds);

    signal.addEventListener(
      "abort",
      () => {
        window.clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      },
      { once: true }
    );
  });
}

async function waitForPaymentStatus(
  paymentId: string,
  signal: AbortSignal,
  onRetry: (message: string) => void
) {
  while (!signal.aborted) {
    await wait(PAYMENT_POLL_INTERVAL_MS, signal);

    try {
      const response = await api.get<PaymentStatus>(
        `/api/payments/${paymentId}`,
        { signal }
      );
      const status = response.data.status;

      onRetry("");

      if (
        status === "paid" ||
        status === "failed" ||
        status === "expired"
      ) {
        return status;
      }

      if (status !== "pending" && status !== "creating") {
        throw new Error(`Status pembayaran tidak dikenali: ${status}`);
      }
    } catch (error) {
      if (signal.aborted) {
        throw error;
      }

      onRetry(
        "Status belum dapat diperbarui. Sistem akan mencoba lagi."
      );
    }
  }

  throw new DOMException("Aborted", "AbortError");
}

function clampPercent(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

function defaultSaleTax(settings: Settings) {
  return settings.showTax ? clampPercent(Number(settings.defaultTax)) : 0;
}

function paymentFromStatus(status: PaymentStatus): QrisPayment {
  return {
    id: status.id,
    transactionId: status.transactionId,
    providerPaymentRequestId: status.providerPaymentRequestId,
    providerReferenceId: status.providerReferenceId,
    amount: status.amount,
    currency: status.currency,
    status: status.status,
    qrString: status.qrString,
    expiresAt: status.expiresAt,
  };
}

function getErrorMessage(error: unknown) {
  if (typeof error !== "object" || error === null) {
    return "Transaksi gagal diproses.";
  }

  const apiError = error as {
    message?: string;
    response?: {
      data?: {
        message?: string;
      };
    };
  };

  return (
    apiError.response?.data?.message ??
    apiError.message ??
    "Transaksi gagal diproses."
  );
}

function normalizeTransactionItems(
  items: CartItem[]
) {
  return items.map((item) => {
    const quantity =
      item.quantity && item.quantity > 0
        ? item.quantity
        : item.qty;

    return {
      ...item,
      lineKey: item.lineKey || crypto.randomUUID(),
      qty: quantity,
      quantity,
    };
  });
}

function restoreServerCashAttempt(server: PreparedCashSale, tenantId: string,
  userId: string, cartFingerprint = ""): PendingCashSale {
  return {
    tenantId, userId, outletId: server.outletId, quoteId: server.quoteId,
    quoteVersion: server.quoteVersion, amountReceived: server.amountReceived,
    idempotencyKey: server.idempotencyKey, cartFingerprint,
  };
}

export default function TransactionPage() {
  const userId = useAuthStore((state) => state.user?.id ?? "");
  const userRole = useAuthStore((state) => state.user?.role ?? "");
  const tenantId = useTenantContextStore((state) => state.context?.tenantId ?? "");
  const businessType = useTenantContextStore((state) => state.context?.businessType);
  const s2RetailCashEnabled = S2_CASH_CHECKOUT_ENABLED &&
    (businessType === "general_retail" || businessType === "fashion_retail");
  const [pendingCash, setPendingCash] = useState<PendingCashSale | null>(null);
  const [cashRecoveryError, setCashRecoveryError] = useState("");
  const [cashOutletRevision, setCashOutletRevision] = useState(0);
  const hasAdvancedRetail = useTenantContextStore(
    (state) =>
      state.hasCapability("product_variants") &&
      state.hasCapability("multi_pricing")
  );
  useEffect(() => {
    let active = true;
    if (!hasAdvancedRetail || (userRole !== "owner" && userRole !== "admin" && userRole !== "kasir")) {
      setCanOverridePrice(false);
      setCanRequestPriceApproval(false);
      return () => { active = false; };
    }
    void getRetailPriceOverridePolicy()
      .then((policy) => { if (active) { setCanOverridePrice(policy.enabled && policy.canOverride); setCanRequestPriceApproval(policy.enabled === true && userRole === "kasir"); } })
      .catch(() => { if (active) { setCanOverridePrice(false); setCanRequestPriceApproval(false); } });
    return () => { active = false; };
  }, [hasAdvancedRetail, userRole]);
  useEffect(() => {
    const onOutletChange = () => setCashOutletRevision((value) => value + 1);
    window.addEventListener(OUTLET_CHANGED_EVENT, onOutletChange);
    return () => window.removeEventListener(OUTLET_CHANGED_EVENT, onOutletChange);
  }, []);
  useEffect(() => {
    if (!s2RetailCashEnabled || !tenantId || !userId) return;
    let active = true;
    try {
      const local = readPendingCashSale(tenantId, userId);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPendingCash(local);
      void getCurrentPreparedCashSale(getActiveOutletId()).then((server) => {
        if (!active || !server) return;
        if (local && (local.quoteId !== server.quoteId ||
            local.idempotencyKey !== server.idempotencyKey)) {
          setCashRecoveryError("Attempt browser dan server berbeda. Periksa bersama admin; jangan lanjut pembayaran.");
          return;
        }
        const restored = restoreServerCashAttempt(server, tenantId, userId,
          local?.cartFingerprint ?? "");
        savePendingCashSale(restored);
        setPendingCash(restored);
      }).catch((error) => {
        if (active) setCashRecoveryError(`Status transaksi tunai server belum dapat diperiksa. Jangan buat pembayaran baru. ${getErrorMessage(error)}`);
      });
    } catch (error) { setCashRecoveryError(getErrorMessage(error)); }
    return () => { active = false; };
  }, [tenantId, userId, s2RetailCashEnabled, cashOutletRevision]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);

  const [search, setSearch] = useState("");
  const [kategori, setKategori] = useState("");

  const [cart, setCart] = useState<CartItem[]>([]);
  const [canOverridePrice, setCanOverridePrice] = useState(false);
  const [canRequestPriceApproval, setCanRequestPriceApproval] = useState(false);
  const [approval, setApproval] = useState<{ fingerprint: string; quote: SaleQuote } | null>(null);
  const [approvalBusy, setApprovalBusy] = useState(false);
  const [approvalError, setApprovalError] = useState("");
  const approvalLock = useRef(false);
  const [customerId, setCustomerId] = useState("");

  const [discount, setDiscount] = useState(0);
  const [tax, setTax] = useState(0);

  const [paymentMethod, setPaymentMethod] =
    useState<PaymentMethod>("tunai");

  const [paymentCapabilities, setPaymentCapabilities] =
    useState<PaymentCapabilities>({
      qrisEnabled: false,
      mode: "disabled",
      isSandbox: false,
    });

  const [paid, setPaid] = useState(0);

  const [settings, setSettings] = useState<Settings>({
    showTax: false,
    defaultTax: 0,
    headerStruk: "",
    footerStruk: "",
  });

  const [receipt, setReceipt] =
    useState<ReceiptData | null>(null);

  const [receiptOpen, setReceiptOpen] =
    useState(false);
  const [cashSuccess, setCashSuccess] = useState<{
    transactionId: string;
    transactionNumber: string;
    amount: number;
    paid: number;
    change: number;
    method: string;
  } | null>(null);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [receiptError, setReceiptError] = useState("");
  const [restaurantCheckout, setRestaurantCheckout] =
    useState<RestaurantCheckoutContext | null>(
      () => getRestaurantCheckout()
    );
  const [restaurantLinkError, setRestaurantLinkError] =
    useState("");
  const [laundryCheckout, setLaundryCheckout] =
    useState<LaundryCheckoutContext | null>(
      () => getLaundryCheckout()
    );
  const [laundryLinkError, setLaundryLinkError] =
    useState("");

  const [submitting, setSubmitting] =
    useState(false);

  const [qrisPayment, setQrisPayment] =
    useState<QrisPayment | null>(null);
  const [qrisStatus, setQrisStatus] =
    useState<string | null>(null);
  const [qrisStatusError, setQrisStatusError] =
    useState("");
  const [saleContextReady, setSaleContextReady] = useState(false);
  const [saleContextError, setSaleContextError] = useState("");
  const [qrisCancelling, setQrisCancelling] = useState(false);

  const submissionLock = useRef(false);
  const cashPreflightLock = useRef(false);
  const checkoutAbort = useRef<AbortController | null>(null);

  const categories = useMemo(
    () => [
      ...new Set(
        allProducts
          .map((product) => product.kategori)
          .filter(Boolean)
      ),
    ],
    [allProducts]
  );

  const products = useMemo(() => {
    const query = search.trim().toLowerCase();
    const selectedCategory =
      kategori.trim().toLowerCase();

    return allProducts.filter((product) => {
      const matchesSearch =
        !query ||
        product.nama.toLowerCase().includes(query) ||
        product.kode.toLowerCase().includes(query) ||
        product.barcode?.toLowerCase().includes(query);

      const matchesCategory =
        !selectedCategory ||
        product.kategori.toLowerCase() ===
          selectedCategory;

      return matchesSearch && matchesCategory;
    });
  }, [allProducts, search, kategori]);

  useEffect(() => {
    void loadInitial();
    // Initial data and payment recovery are intentionally run once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => () => {
      checkoutAbort.current?.abort();
    },
    []
  );

  async function loadInitial() {
    setLoading(true);
    setLoadError("");

    try {
      const productRequest = hasAdvancedRetail
        ? api.get<RetailCatalog>("/api/retail/catalog")
        : api.get<Product[]>("/api/products");
      const [
        productResponse,
        customerResponse,
        settingsResponse,
        capabilitiesResponse,
      ] = await Promise.all([
        productRequest,
        api.get<Customer[]>("/api/customers"),
        api.get<Settings>("/api/settings"),
        api.get<PaymentCapabilities>(
          "/api/payments/capabilities"
        ),
      ]);

      const loadedProducts = hasAdvancedRetail
        ? flattenRetailCatalog(productResponse.data as RetailCatalog)
        : (productResponse.data as Product[]);
      setAllProducts(loadedProducts);
      setCustomers(customerResponse.data);
      setSettings(settingsResponse.data);
      setPaymentCapabilities(capabilitiesResponse.data);
      setPaymentMethod((current) =>
        current === "qris" &&
        !capabilitiesResponse.data.qrisEnabled
          ? "tunai"
          : current
      );
      setTax(defaultSaleTax(settingsResponse.data));

      await restoreRestaurantCheckout(loadedProducts);
      await restoreLaundryCheckout(loadedProducts);

      if (capabilitiesResponse.data.qrisEnabled) {
        await restoreQrisPayment();
      }
    } catch (error) {
      setLoadError(getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  async function restoreRestaurantCheckout(
    currentProducts: RestaurantProduct[]
  ) {
    const context = getRestaurantCheckout();
    setRestaurantCheckout(context);
    setRestaurantLinkError("");

    if (!context) {
      return;
    }

    if (
      context.transactionId &&
      context.paymentMethod === "tunai"
    ) {
      await finalizeRestaurantOrder(
        context.transactionId,
        context
      );
      return;
    }

    if (
      context.transactionId &&
      context.paymentMethod === "qris"
    ) {
      return;
    }

    try {
      const { data } = await api.get<RestaurantOrder>(
        `/api/restaurant/orders/${context.orderId}`
      );

      if (data.status !== "open") {
        if (data.status === "closed" && data.transactionId) {
          const linked = markRestaurantCheckoutTransaction(data.transactionId, "tunai");
          setRestaurantCheckout(linked);
          setRestaurantLinkError("Pesanan sudah dibayar. Jangan bayar ulang. Periksa transaksi " + data.transactionId + ".");
          setCart([]);
          return;
        }
        clearRestaurantCheckout();
        setRestaurantCheckout(null);
        return;
      }
      if (data.version === undefined) throw new Error("Versi pesanan belum tersedia.");
      if (context.outletId && context.outletId !== getActiveOutletId())
        throw new Error("Pilih outlet asal pesanan.");
      setRestaurantCheckout(saveRestaurantCheckout({...context, orderVersion:data.version, outletId:getActiveOutletId()}));
      setPaymentMethod("tunai");

      const activeItems = data.items.filter(
        (item) => item.kitchenStatus !== "cancelled"
      );

      const nextCart: CartItem[] = activeItems.map((item) => {
        const product = currentProducts.find(
          (entry) => entry.id === item.productId
        );

        if (!product) {
          throw new Error(
            `${item.nama} sudah tidak tersedia di katalog POS.`
          );
        }

        return {
          lineKey: item.id,
          restaurantOrderItemId: item.id,
          id: product.id,
          nama: item.nama,
          hargaJual: item.hargaJual,
          qty: item.qty,
          subtotal: item.subtotal,
          tracksStock: product.tracksStock,
          note: [item.note,...(item.modifiers??[]).map(m=>m.group+": "+m.label)].filter(Boolean).join(" · "),
        };
      });

      setCart(nextCart);
      setCustomerId("");
      setDiscount(0);
    } catch (error) {
      setRestaurantLinkError(
        `Pesanan meja belum dapat dimuat ke Kasir. ${getErrorMessage(error)}`
      );
    }
  }

  async function finalizeRestaurantOrder(
    transactionId: string,
    explicitContext?: RestaurantCheckoutContext | null
  ) {
    const context =
      explicitContext ??
      restaurantCheckout ??
      getRestaurantCheckout();

    if (!context) {
      return true;
    }

    try {
      await api.post(
        `/api/restaurant/orders/${context.orderId}/close`,
        { transactionId }
      );

      clearRestaurantCheckout();
      setRestaurantCheckout(null);
      setRestaurantLinkError("");
      return true;
    } catch (error) {
      setRestaurantLinkError(
        `Pembayaran sudah berhasil, tetapi ${context.tableName} belum berhasil ditutup. Jangan bayar ulang. ${getErrorMessage(error)}`
      );
      return false;
    }
  }

  function resetRestaurantPaymentLink() {
    const reset = resetRestaurantCheckoutTransaction();
    setRestaurantCheckout(reset);
    setRestaurantLinkError("");
  }

  async function restoreLaundryCheckout(
    currentProducts: Product[]
  ) {
    const context = getLaundryCheckout();
    setLaundryCheckout(context);
    setLaundryLinkError("");

    if (!context) {
      return;
    }

    if (
      context.transactionId &&
      context.paymentMethod === "tunai"
    ) {
      await finalizeLaundryOrder(
        context.transactionId,
        context
      );
      return;
    }

    if (
      context.transactionId &&
      context.paymentMethod === "qris"
    ) {
      return;
    }

    try {
      const { data } = await api.get<LaundryWorkOrder>(
        "/api/laundry/work-orders/" + context.workOrderId
      );

      if (
        data.status === "cancelled" ||
        data.status === "completed" ||
        data.paymentStatus === "paid"
      ) {
        clearLaundryCheckout();
        setLaundryCheckout(null);
        return;
      }

      const nextCart: CartItem[] = data.items.map((item) => {
        const product = currentProducts.find(
          (entry) => entry.id === item.productId
        );

        if (!product) {
          throw new Error(
            item.nama + " sudah tidak tersedia di katalog POS."
          );
        }

        if (
          Math.round(product.hargaJual * 100) !==
          Math.round(item.unitPrice * 100)
        ) {
          throw new Error(
            "Harga " +
              item.nama +
              " berubah sejak work order dibuat. Batalkan dan buat ulang pesanan sebelum pembayaran."
          );
        }

        return {
          lineKey: crypto.randomUUID(),
          id: product.id,
          nama: product.nama,
          hargaJual: product.hargaJual,
          qty: item.quantity,
          quantity: item.quantity,
          subtotal: product.hargaJual * item.quantity,
          productType: product.type,
          tracksStock: product.tracksStock,
          quantityPrecision: product.quantityPrecision,
          unit: product.satuan,
        };
      });

      setCart(nextCart);
      setCustomerId(data.customerId);
      setDiscount(0);
      setTax(0);
    } catch (error) {
      setLaundryLinkError(
        "Pesanan laundry belum dapat dimuat ke Kasir. " +
          getErrorMessage(error)
      );
    }
  }

  async function finalizeLaundryOrder(
    transactionId: string,
    explicitContext?: LaundryCheckoutContext | null
  ) {
    const context =
      explicitContext ??
      laundryCheckout ??
      getLaundryCheckout();

    if (!context) {
      return true;
    }

    try {
      await api.post(
        "/api/laundry/work-orders/" +
          context.workOrderId +
          "/complete-payment",
        { transactionId }
      );

      clearLaundryCheckout();
      setLaundryCheckout(null);
      setLaundryLinkError("");
      return true;
    } catch (error) {
      setLaundryLinkError(
        "Pembayaran sudah berhasil, tetapi pesanan " +
          context.orderNumber +
          " belum berhasil ditautkan. Jangan bayar ulang. " +
          getErrorMessage(error)
      );
      return false;
    }
  }

  function resetLaundryPaymentLink() {
    const reset = resetLaundryCheckoutTransaction();
    setLaundryCheckout(reset);
    setLaundryLinkError("");
  }

  async function reloadProducts() {
    if (hasAdvancedRetail) {
      const response = await api.get<RetailCatalog>("/api/retail/catalog");
      setAllProducts(flattenRetailCatalog(response.data));
      return;
    }
    const response = await api.get<Product[]>("/api/products");
    setAllProducts(response.data);
  }

  function persistPayment(payment: QrisPayment) {
    localStorage.setItem(ACTIVE_QRIS_KEY, JSON.stringify(payment));
  }

  function removePersistedPayment() {
    localStorage.removeItem(ACTIVE_QRIS_KEY);
  }

  async function restoreQrisPayment() {
    try {
      const saved = localStorage.getItem(ACTIVE_QRIS_KEY);
      let status: PaymentStatus | null = null;

      if (saved) {
        const parsed = JSON.parse(saved) as QrisPayment;
        const response = await api.get<PaymentStatus>(
          `/api/payments/${parsed.id}`
        );
        status = response.data;
      } else {
        const response = await api.get<PaymentStatus | "">(
          "/api/payments/current"
        );
        status = response.status === 204 || !response.data
          ? null
          : response.data as PaymentStatus;
      }

      if (!status) return;

      const payment = paymentFromStatus(status);
      persistPayment(payment);
      setQrisPayment(payment);
      setQrisStatus(status.status);
      setQrisStatusError("");
      await restoreSaleContext(payment.transactionId);

      if (status.status === "paid") {
        clearCart();
        await Promise.all([
          loadReceipt(payment.transactionId),
          reloadProducts(),
          finalizeRestaurantOrder(payment.transactionId),
          finalizeLaundryOrder(payment.transactionId),
        ]);
      } else if (
        status.status === "pending" ||
        status.status === "creating"
      ) {
        void monitorPayment(payment);
      }
    } catch (error) {
      setQrisStatusError(
        `Pembayaran sebelumnya belum dapat dipulihkan. ${getErrorMessage(error)}`
      );
    }
  }

  async function restoreSaleContext(transactionId: string) {
    setSaleContextReady(false);
    setSaleContextError("");
    try {
      const { data } = await api.get<TransactionResponse & {
        customerId: string | null;
        disc: number;
        tax: number;
      }>(`/api/transactions/${transactionId}`);
      setCart(normalizeTransactionItems(data.items));
      setCustomerId(data.customerId ?? "");
      setDiscount(clampPercent(data.disc));
      setTax(clampPercent(data.tax));
      setPaymentMethod("qris");
      setSaleContextReady(true);
      return true;
    } catch (error) {
      setSaleContextError(
        `Keranjang transaksi belum dapat dipulihkan. ${getErrorMessage(error)}`
      );
      return false;
    }
  }

  async function loadReceipt(transactionId: string) {
    setReceipt(null);
    setReceiptLoading(true);
    setReceiptError("");
    try {
      const { data } = await api.get<TransactionResponse>(
        `/api/transactions/${transactionId}`
      );
      setReceipt({
        transactionId: data.id,
        customerId: data.customerId ?? null,
        transactionDate: data.createdAt ?? new Date().toISOString(),
        noTrx: data.noTrx,
        kasir: data.kasir,
        subtotal: data.subtotal,
        discAmt: data.discAmt,
        taxAmt: data.taxAmt,
        total: data.total,
        dibayar: data.dibayar,
        kembalian: data.kembalian,
        metodePembayaran: data.metodePembayaran,
        items: normalizeTransactionItems(data.items),
      });
    } catch (error) {
      setReceiptError(
        `Pembayaran sudah berhasil, tetapi detail struk belum dapat dimuat. ${getErrorMessage(error)}`
      );
    } finally {
      setReceiptLoading(false);
    }
  }

  async function applyFinalPaymentStatus(
    payment: QrisPayment,
    status: string
  ) {
    setQrisStatus((current) => current === "paid" ? current : status);
    persistPayment({ ...payment, status });

    if (status === "paid") {
      clearCart();
      await Promise.all([
        loadReceipt(payment.transactionId),
        reloadProducts(),
        finalizeRestaurantOrder(payment.transactionId),
        finalizeLaundryOrder(payment.transactionId),
      ]);
    } else if (
      status === "failed" ||
      status === "expired"
    ) {
      resetRestaurantPaymentLink();
      resetLaundryPaymentLink();
    }
  }

  async function cancelQrisPayment() {
    if (!qrisPayment || qrisCancelling) return;
    if (!window.confirm(
      `Batalkan QRIS ${qrisPayment.providerPaymentRequestId}? Kode ini tidak dapat dipakai lagi.`
    )) return;

    setQrisCancelling(true);
    setQrisStatusError("");
    try {
      checkoutAbort.current?.abort();
      const { data } = await api.post<PaymentStatus>(
        `/api/payments/${qrisPayment.id}/cancel`
      );
      const restored = paymentFromStatus(data);
      setQrisPayment(restored);
      setQrisStatus(data.status);
      persistPayment(restored);

      if (
        data.status !== "pending" &&
        data.status !== "creating"
      ) {
        resetRestaurantPaymentLink();
        resetLaundryPaymentLink();
      }

      await restoreSaleContext(restored.transactionId);
    } catch (error) {
      setQrisStatusError(
        `Pembatalan belum terkonfirmasi. Jangan buat pembayaran baru. ${getErrorMessage(error)}`
      );
      await refreshPaymentStatus();
    } finally {
      setQrisCancelling(false);
    }
  }

  async function monitorPayment(payment: QrisPayment) {
    checkoutAbort.current?.abort();
    const abortController = new AbortController();
    checkoutAbort.current = abortController;
    submissionLock.current = true;
    setSubmitting(true);
    try {
      const status = await waitForPaymentStatus(
        payment.id,
        abortController.signal,
        setQrisStatusError
      );
      await applyFinalPaymentStatus(payment, status);
    } catch (error) {
      if (!abortController.signal.aborted) {
        setQrisStatusError(getErrorMessage(error));
      }
    } finally {
      if (checkoutAbort.current === abortController) {
        checkoutAbort.current = null;
        submissionLock.current = false;
        setSubmitting(false);
      }
    }
  }

  async function refreshPaymentStatus() {
    if (!qrisPayment) return;
    setQrisStatusError("");
    try {
      const { data } = await api.get<PaymentStatus>(
        `/api/payments/${qrisPayment.id}`
      );
      const restored = paymentFromStatus(data);
      setQrisPayment(restored);
      if (data.status !== "paid") {
        await restoreSaleContext(restored.transactionId);
      }
      await applyFinalPaymentStatus(restored, data.status);
      if (data.status === "pending" || data.status === "creating") {
        void monitorPayment(restored);
      }
    } catch (error) {
      setQrisStatusError(getErrorMessage(error));
    }
  }

  function getProduct(productId: string) {
    return allProducts.find(
      (product) => product.id === productId
    );
  }

  function pricedLine(product: Product, qty: number, manualPriceLevelId?: string | null) {
    const pricing = resolveProductRetailPrice(product, qty, manualPriceLevelId);
    return {
      hargaJual: pricing.unitPrice,
      referenceUnitPrice: pricing.unitPrice,
      priceOverride: null,
      priceLevelId: pricing.priceLevelId,
      priceLevelName: pricing.priceLevelName,
      manualPriceLevelId: manualPriceLevelId ?? null,
      priceOptions: getRetailPriceOptions(product, qty),
      subtotal: qty * pricing.unitPrice,
    };
  }

  function pricedLineWithOverride(product: Product, qty: number, manualPriceLevelId: string | null | undefined, override?: PriceOverrideDraft | null) {
    const base = pricedLine(product, qty, manualPriceLevelId);
    if (!override) return base;
    const unitPrice = override.unitPrice > 0 ? override.unitPrice : base.referenceUnitPrice;
    return { ...base, hargaJual: unitPrice, subtotal: qty * unitPrice, priceOverride: override };
  }

  function addToCart(product: Product) {
    if (restaurantCheckout || laundryCheckout) {
      window.alert(restaurantCheckout
        ? "Item pesanan meja dikunci di Kasir. Ubah item dari halaman Meja."
        : "Item pesanan laundry dikunci di Kasir. Ubah dari halaman Laundry.");
      return;
    }
    setCart((current) => {
      const totalQty = current.filter((item) => item.id === product.id)
        .reduce((sum, item) => sum + item.qty, 0);
      if (product.tracksStock && totalQty >= product.stok) {
        window.alert(`Stok ${product.nama} hanya ${product.stok}.`); return current;
      }
      // Scan merges only into the automatic-price line; manually selected tiers stay separate.
      const existing = current.find((item) => item.id === product.id && !item.manualPriceLevelId && !item.priceOverride);
      if (existing) {
        const qty = existing.qty + 1;
        const price = pricedLine(product, qty, existing.manualPriceLevelId);
        return current.map((item) => item.lineKey === existing.lineKey
          ? { ...item, ...price, qty, quantity: qty } : item);
      }
      if (product.tracksStock && product.stok <= 0) {
        window.alert(`Stok ${product.nama} habis.`); return current;
      }
      const price = pricedLine(product, 1);
      return [...current, {
        lineKey: crypto.randomUUID(),
        id: product.id,
        parentProductId: product.parentProductId,
        productVariantId: product.productVariantId,
        variantLabel: product.variantLabel,
        nama: product.nama,
        ...price,
        qty: 1, quantity: 1,
        productType: product.type, tracksStock: product.tracksStock,
        quantityPrecision: product.quantityPrecision, unit: product.satuan,
      }];
    });
  }

  function changeNote(lineKey: string, note: string) {
    if (restaurantCheckout || laundryCheckout) return;
    setCart((current) => current.map((item) =>
      item.lineKey === lineKey ? { ...item, note: note.slice(0, 500) } : item));
  }

  function increase(lineKey: string) {
    if (restaurantCheckout || laundryCheckout) return;
    const line = cart.find((item) => item.lineKey === lineKey);
    const product = line ? getProduct(line.id) : undefined;
    if (!line || !product) return;
    const totalQty = cart.filter((item) => item.id === product.id).reduce((sum, item) => sum + item.qty, 0);
    if (product.tracksStock && totalQty >= product.stok) {
      window.alert(`Stok ${product.nama} hanya ${product.stok}.`); return;
    }
    const qty = line.qty + 1;
    setCart((current) => current.map((item) => item.lineKey === lineKey
      ? { ...item, ...pricedLineWithOverride(product, qty, item.manualPriceLevelId, item.priceOverride), qty, quantity: qty }
      : item));
  }

  function setQuantity(lineKey: string, requested: number) {
    if (restaurantCheckout || laundryCheckout) return;
    const line = cart.find((item) => item.lineKey === lineKey);
    const product = line ? getProduct(line.id) : undefined;
    if (!line || !product || !Number.isFinite(requested)) return;
    const normalized = Number(requested.toFixed(product.quantityPrecision ?? 0));
    if (normalized <= 0) { remove(lineKey); return; }
    if (product.type === "goods" && !Number.isInteger(normalized)) {
      window.alert("Jumlah barang harus bilangan bulat."); return;
    }
    const totalQty = cart.filter((item) => item.id === product.id).reduce((sum, item) => sum + item.qty, 0);
    if (product.tracksStock && totalQty - line.qty + normalized > product.stok) {
      window.alert(`Stok ${product.nama} hanya ${product.stok}.`); return;
    }
    setCart((current) => current.map((item) => item.lineKey === lineKey
      ? { ...item, ...pricedLineWithOverride(product, normalized, item.manualPriceLevelId, item.priceOverride), qty: normalized, quantity: normalized }
      : item));
  }

  function decrease(lineKey: string) {
    if (restaurantCheckout || laundryCheckout) return;
    const line = cart.find((item) => item.lineKey === lineKey);
    const product = line ? getProduct(line.id) : undefined;
    if (!line) return;
    const qty = line.qty - 1;
    if (qty <= 0 || !product) {
      setCart((current) => current.filter((item) => item.lineKey !== lineKey));
      return;
    }
    setCart((current) => current.map((item) => item.lineKey === lineKey
      ? { ...item, ...pricedLineWithOverride(product, qty, item.manualPriceLevelId, item.priceOverride), qty, quantity: qty }
      : item));
  }

  function changePriceLevel(lineKey: string, manualPriceLevelId: string) {
    const line = cart.find((item) => item.lineKey === lineKey);
    const product = line ? getProduct(line.id) : undefined;
    if (!line || !product) return;
    setCart((current) => current.map((item) => item.lineKey === lineKey
      ? { ...item, ...pricedLineWithOverride(product, item.qty, manualPriceLevelId || null, item.priceOverride) }
      : item));
  }

  function changePriceOverride(lineKey: string, override: PriceOverrideDraft | null) {
    setCart((current) => current.map((item) => {
      if (item.lineKey !== lineKey) return item;
      const reference = item.referenceUnitPrice ?? item.hargaJual;
      const unitPrice = override && override.unitPrice > 0 ? override.unitPrice : reference;
      return { ...item, priceOverride: override, hargaJual: unitPrice, subtotal: unitPrice * item.qty };
    }));
  }

  function remove(lineKey: string) {
    if (restaurantCheckout || laundryCheckout) {
      window.alert(restaurantCheckout
        ? "Item pesanan meja dikunci di Kasir. Ubah dari halaman Meja."
        : "Item pesanan laundry dikunci di Kasir. Ubah dari halaman Laundry.");
      return;
    }
    setCart((current) => current.filter((item) => item.lineKey !== lineKey));
  }

  function increaseProduct(productId: string) {
    const product = getProduct(productId);
    if (product) addToCart(product);
  }

  function decreaseProduct(productId: string) {
    const line = cart.find((item) => item.id === productId && !item.manualPriceLevelId)
      ?? cart.find((item) => item.id === productId);
    if (line) decrease(line.lineKey);
  }

  function setProductQuantity(productId: string, quantity: number) {
    const lines = cart.filter((item) => item.id === productId);
    if (lines.length > 1) {
      window.alert("Produk ini memiliki beberapa baris harga. Ubah jumlah tiap baris dari keranjang.");
      return;
    }
    if (lines[0]) setQuantity(lines[0].lineKey, quantity);
    else if (quantity > 0) increaseProduct(productId);
  }

  function clearCart() {
    setApproval(null);
    setApprovalError("");
    setCart([]);
    setPaid(0);
    setCustomerId("");
    setDiscount(0);
    setTax(defaultSaleTax(settings));
    setPaymentMethod("tunai");
  }

  function requestClearCart() {
    if (restaurantCheckout || laundryCheckout) {
      window.alert(
        restaurantCheckout
          ? "Keranjang berasal dari pesanan meja dan tidak dapat dikosongkan dari Kasir."
          : "Keranjang berasal dari pesanan laundry dan tidak dapat dikosongkan dari Kasir."
      );
      return;
    }

    const unitCount = cart.reduce(
      (sum, item) => sum + item.qty,
      0
    );

    if (
      unitCount > 0 &&
      !window.confirm(
        `Kosongkan ${unitCount} item dari keranjang?`
      )
    ) {
      return;
    }

    clearCart();
  }

  const subtotal = useMemo(
    () =>
      cart.reduce(
        (sum, item) => sum + item.subtotal,
        0
      ),
    [cart]
  );

  const cartQuantityById = useMemo(
    () => cart.reduce((quantities, item) => {
      quantities.set(item.id, (quantities.get(item.id) ?? 0) + item.qty);
      return quantities;
    }, new Map<string, number>()),
    [cart]
  );

  const discAmt = useMemo(
    () => subtotal * (discount / 100),
    [subtotal, discount]
  );

  const taxAmt = useMemo(
    () =>
      (subtotal - discAmt) * (tax / 100),
    [subtotal, discAmt, tax]
  );

  const total = useMemo(
    () => subtotal - discAmt + taxAmt,
    [subtotal, discAmt, taxAmt]
  );
  const totalsValid =
    Number.isFinite(discount) &&
    Number.isFinite(tax) &&
    discount >= 0 && discount <= 100 &&
    tax >= 0 && tax <= 100 &&
    Number.isFinite(total) && total >= 0;

  const change = useMemo(() => {
    if (paymentMethod !== "tunai") {
      return 0;
    }

    return Math.max(0, paid - total);
  }, [paymentMethod, paid, total]);

  function validateStock() {
    for (const item of cart) {
      const product = getProduct(item.id);

      if (!product) {
        return `${item.nama} tidak ditemukan. Muat ulang halaman.`;
      }

      if (
        product.tracksStock &&
        item.qty > product.stok
      ) {
        return `Stok ${item.nama} hanya ${product.stok}.`;
      }
    }

    return "";
  }

  async function showConfirmedCashSale(data: TransactionResponse, fallbackItems: CartItem[] = []) {
    setReceipt({
      transactionId: data.id,
      customerId: data.customerId ?? null,
      transactionDate: data.createdAt ?? new Date().toISOString(),
      noTrx: data.noTrx,
      kasir: data.kasir,
      subtotal: data.subtotal,
      discAmt: data.discAmt,
      taxAmt: data.taxAmt,
      total: data.total,
      dibayar: data.dibayar,
      kembalian: data.kembalian,
      metodePembayaran: data.metodePembayaran,
      items: data.items ? normalizeTransactionItems(data.items) : fallbackItems,
    });
    setCashSuccess({
      transactionId: data.id,
      transactionNumber: data.noTrx,
      amount: data.total,
      paid: data.dibayar,
      change: data.kembalian,
      method: data.metodePembayaran,
    });
    setCashRecoveryError("");
    clearCart();
    try { await reloadProducts(); }
    catch { /* Sale is already committed; product refresh cannot revoke receipt. */ }
  }

  async function closeServerRejectedCash(attempt: PendingCashSale, reason: unknown) {
    // Never clear after a network failure. This lock-backed endpoint either
    // confirms NO sale or refuses if the original commit already won.
    await abandonPreparedCashSale(attempt);
    clearConfirmedCashSale(attempt);
    setPendingCash(null);
    setCashRecoveryError(`Server memastikan attempt ini ditutup tanpa penjualan: ${getErrorMessage(reason)}. Perbarui harga dan stok sebelum transaksi baru.`);
  }

  async function recoverPendingCash() {
    if (!s2RetailCashEnabled || !tenantId || !userId || submitting) return;
    submissionLock.current = true;
    setSubmitting(true);
    setCashRecoveryError("");
    try {
      let attempt = readPendingCashSale(tenantId, userId);
      const server = await getCurrentPreparedCashSale(getActiveOutletId());
      if (server) {
        if (attempt && (attempt.quoteId !== server.quoteId ||
            attempt.idempotencyKey !== server.idempotencyKey))
          throw new Error("Attempt browser dan server berbeda. Jangan buat transaksi baru.");
        if (!attempt) {
          attempt = restoreServerCashAttempt(server, tenantId, userId);
          savePendingCashSale(attempt);
          setPendingCash(attempt);
        }
      }
      if (!attempt) { setPendingCash(null); return; }
      if (getActiveOutletId() !== attempt.outletId)
        throw new Error("Pilih outlet asli transaksi untuk pemulihan. Jangan bayar ulang.");
      const known = await findCommittedCashSale(attempt.outletId, attempt.idempotencyKey);
      if (!known) {
        const prepared = await prepareCashSale(attempt);
        if (prepared.status !== "prepared" && prepared.status !== "committed")
          throw new Error("Server belum menyimpan attempt tunai dengan benar.");
      }
      const confirmed = known ?? await commitCashSale(attempt);
      const receiptResponse = await api.get<TransactionResponse>(
        `/api/transactions/${confirmed.data.id}`, {
          headers: { "X-Outlet-Id": attempt.outletId },
        });
      await showConfirmedCashSale(receiptResponse.data);
      clearConfirmedCashSale(attempt);
      setPendingCash(null);
    } catch (error) {
      const original = readPendingCashSale(tenantId, userId);
      if (original && isDefiniteCashRejection(error)) {
        try { await closeServerRejectedCash(original, error); }
        catch (closeError) {
          setCashRecoveryError(`Attempt belum bisa ditutup dengan aman. ${getErrorMessage(closeError)}. Jangan buat pembayaran baru.`);
        }
      } else {
        setCashRecoveryError(`Status transaksi tunai belum pasti. Jangan ulang dengan key baru. ${getErrorMessage(error)}`);
      }
    } finally {
      submissionLock.current = false;
      setSubmitting(false);
    }
  }

  function quoteLines() {
    return cart.map(item => ({
      productId: item.parentProductId ?? item.id,
      variantId: item.productVariantId ?? null,
      priceLevelId: item.manualPriceLevelId ?? null,
      lineKey: item.lineKey, quantity: item.qty, note: item.note?.trim() ?? "",
      priceAdjustment: item.priceOverride ? {
        unitPrice: item.priceOverride.unitPrice,
        reason: item.priceOverride.reason,
        internalNote: item.priceOverride.internalNote ?? "",
      } : null,
    }));
  }

  const requiresPriceApproval = userRole === "kasir" && cart.some(item => item.priceOverride);
  const approvalFingerprint = JSON.stringify({ tenantId, userId, outletId: getActiveOutletId(),
    customerId: customerId || null, discount, tax, lines: quoteLines() });
  const currentApproval = approval?.fingerprint === approvalFingerprint ? approval.quote : null;
  const approvalReady = currentApproval?.status === "quoted" && currentApproval.approvalRequired === true &&
    Boolean(currentApproval.approvalActorUserId) && new Date(currentApproval.expiresAt).getTime() > Date.now();
  const approvalMessage = approvalError || (currentApproval?.status === "rejected"
    ? "Ditolak: " + (currentApproval.approvalDecisionReason || "Periksa dengan owner.")
    : currentApproval?.status === "expired" ? "Pengajuan kedaluwarsa. Ajukan kembali."
    : approvalReady ? "Disetujui owner. Pembayaran tunai dapat dilanjutkan."
    : currentApproval?.status === "pending_approval" ? "Menunggu owner. Periksa kembali setelah disetujui."
    : "Ajukan harga khusus sebelum menerima pembayaran.");

  async function requestPriceApproval() {
    if (!requiresPriceApproval || !canRequestPriceApproval || !s2RetailCashEnabled ||
        paymentMethod !== "tunai" || approvalLock.current || submitting || pendingCash) return;
    const outletId = getActiveOutletId();
    if (!outletId) { setApprovalError("Pilih outlet terlebih dahulu."); return; }
    approvalLock.current = true; setApprovalBusy(true); setApprovalError("");
    try {
      let quote = currentApproval ? await getSaleQuote(currentApproval.quoteId, outletId) : null;
      if (!quote || quote.status === "expired" || quote.status === "rejected" || quote.status === "abandoned") {
        quote = await createSaleQuote({ outletId, customerId: customerId || null, discountPercent: discount,
          requestPriceApproval: true, lines: quoteLines() });
      }
      if (!quote.approvalRequired || quote.outletId !== outletId || Math.round(quote.total * 100) !== Math.round(total * 100) ||
          quote.discountPercent !== discount || quote.taxRatePercent !== tax)
        throw new Error("Quote server berbeda dari keranjang. Muat ulang harga sebelum mengajukan.");
      setApproval({ fingerprint: approvalFingerprint, quote });
    } catch (error) { setApprovalError(getErrorMessage(error)); }
    finally { approvalLock.current = false; setApprovalBusy(false); }
  }

  async function checkout() {
    // Lock before the first awaited server check. Two fast clicks must not
    // each observe an empty server attempt and create independent quotes.
    if (cashPreflightLock.current || submissionLock.current || submitting || approvalLock.current) return;
    if (requiresPriceApproval && (!approvalReady || paymentMethod !== "tunai")) {
      window.alert("Harga khusus belum disetujui owner. Jangan terima pembayaran."); return;
    }
    cashPreflightLock.current = true;
    try {
    if (s2RetailCashEnabled && tenantId && userId) {
      try {
        const outstanding = readPendingCashSale(tenantId, userId);
        const server = await getCurrentPreparedCashSale(getActiveOutletId());
        if (server) {
          if (outstanding && (outstanding.quoteId !== server.quoteId ||
              outstanding.idempotencyKey !== server.idempotencyKey))
            throw new Error("Attempt browser dan server berbeda. Periksa bersama admin sebelum checkout baru.");
          const restored = outstanding ?? restoreServerCashAttempt(server, tenantId, userId);
          savePendingCashSale(restored);
          setPendingCash(restored);
          setCashRecoveryError("Masih ada transaksi tunai di server. Pulihkan attempt yang sama sebelum checkout baru.");
          return;
        }
        if (outstanding) {
          setPendingCash(outstanding);
          setCashRecoveryError("Pulihkan transaksi tunai sebelumnya sebelum membuat pembayaran baru, termasuk QRIS.");
          return;
        }
      } catch (error) {
        setCashRecoveryError(getErrorMessage(error));
        return;
      }
    }
    if (
      restaurantCheckout?.transactionId ||
      laundryCheckout?.transactionId
    ) {
      window.alert(
        restaurantCheckout?.transactionId
          ? "Pembayaran pesanan meja sebelumnya sudah dibuat. Sinkronkan penutupan meja sebelum membuat pembayaran baru."
          : "Pembayaran pesanan laundry sebelumnya sudah dibuat. Sinkronkan pesanan sebelum membuat pembayaran baru."
      );
      return;
    }

    if (
      submissionLock.current ||
      submitting ||
      cart.length === 0
    ) {
      return;
    }

    if (restaurantCheckout && (paymentMethod !== "tunai" || restaurantCheckout.orderVersion === undefined ||
        restaurantCheckout.outletId !== getActiveOutletId())) {
      setRestaurantLinkError("Muat ulang pesanan pada outlet asal. Checkout restoran saat ini hanya tunai.");
      return;
    }
    const stockError = validateStock();

    if (stockError) {
      window.alert(stockError);
      return;
    }

    if (!totalsValid) {
      window.alert("Diskon, pajak, atau total transaksi tidak valid.");
      return;
    }

    if (
      paymentMethod === "tunai" &&
      paid < total
    ) {
      window.alert("Uang diterima kurang.");
      return;
    }

    const paidAmount =
      paymentMethod === "tunai"
        ? paid
        : total;

    const changeAmount =
      paymentMethod === "tunai"
        ? change
        : 0;

    const receiptItems = cart.map(
      (item) => ({ ...item })
    );

    submissionLock.current = true;
    setSubmitting(true);
    setReceipt(null);
    setReceiptError("");

    try {
      const payload = {
        customerId: customerId || null,
        ...(restaurantCheckout ? { restaurantOrderId:restaurantCheckout.orderId, restaurantOrderVersion:restaurantCheckout.orderVersion, outletId:restaurantCheckout.outletId } : {}),
        items: cart.map((item) => ({
          ...(restaurantCheckout ? { restaurantOrderItemId: item.restaurantOrderItemId } : {}),
          id: item.parentProductId ?? item.id,
          productVariantId: item.productVariantId ?? null,
          priceLevelId: item.manualPriceLevelId ?? null,
          nama: item.nama,
          hargaJual: item.hargaJual,
          qty:
            item.productType === "service"
              ? 1
              : Math.trunc(item.qty),
          quantity: item.qty,
          subtotal: item.subtotal,
          note: item.note?.trim() ?? "",
        })),
        subtotal,
        disc: discount,
        tax,
        discAmt,
        taxAmt,
        total,
        metodePembayaran: paymentMethod,
        dibayar: paidAmount,
        kembalian: changeAmount,
      };

      if (paymentMethod === "qris") {
        if (!paymentCapabilities.qrisEnabled) {
          throw new Error("Pembayaran QRIS sedang tidak tersedia.");
        }

        const paymentResponse = await api.post<QrisPayment>(
          "/api/payments/qris",
          {
            ...payload,
            metodePembayaran: "QRIS",
            dibayar: 0,
            kembalian: 0,
          }
        );
        const payment = paymentResponse.data;

        if (restaurantCheckout) {
          const linked = markRestaurantCheckoutTransaction(
            payment.transactionId,
            "qris"
          );
          setRestaurantCheckout(linked);
        }

        if (laundryCheckout) {
          const linked = markLaundryCheckoutTransaction(
            payment.transactionId,
            "qris"
          );
          setLaundryCheckout(linked);
        }

        persistPayment(payment);
        setQrisPayment(payment);
        setQrisStatus(payment.status);
        setQrisStatusError("");
        setSaleContextReady(true);
        setSaleContextError("");
        await monitorPayment(payment);
        return;
      }

      let response: { data: TransactionResponse };
      if (s2RetailCashEnabled && paymentMethod === "tunai" &&
          !restaurantCheckout && !laundryCheckout) {
        if (!tenantId || !userId) throw new Error("Konteks tenant atau kasir belum tersedia.");
        const outletId = getActiveOutletId();
        if (!outletId) throw new Error("Pilih outlet sebelum transaksi tunai.");
        const fingerprint = JSON.stringify({
          outletId, customerId: customerId || null, discount, tax, paid,
          lines: cart.map((item) => ({
            productId: item.parentProductId ?? item.id,
            variantId: item.productVariantId ?? null,
            priceLevelId: item.manualPriceLevelId ?? null,
            lineKey: item.lineKey,
            quantity: item.qty, note: item.note?.trim() ?? "",
            priceAdjustment: item.priceOverride ? {
              unitPrice: item.priceOverride.unitPrice,
              reason: item.priceOverride.reason,
              internalNote: item.priceOverride.internalNote ?? "",
            } : null,
          })),
        });
        let attempt = readPendingCashSale(tenantId, userId);
        if (attempt && (attempt.outletId !== outletId ||
            attempt.cartFingerprint !== fingerprint))
          throw new Error("Ada transaksi tunai sebelumnya yang belum pasti. Pulihkan transaksi itu sebelum membuka pembayaran lain.");
        if (!attempt) {
          const quote = requiresPriceApproval && currentApproval
            ? await getSaleQuote(currentApproval.quoteId, outletId)
            : await createSaleQuote({
            outletId, customerId: customerId || null, discountPercent: discount,
            lines: cart.map((item) => ({
              productId: item.parentProductId ?? item.id,
              variantId: item.productVariantId ?? null,
              priceLevelId: item.manualPriceLevelId ?? null,
              lineKey: item.lineKey,
              quantity: item.qty, note: item.note?.trim() ?? "",
              priceAdjustment: item.priceOverride ? {
                unitPrice: item.priceOverride.unitPrice,
                reason: item.priceOverride.reason,
                internalNote: item.priceOverride.internalNote ?? "",
              } : null,
            })),
          });
          // No payment is attempted when the server disagrees with the shown
          // total or configured tax. Client totals never override quote money.
          const cents = (value: number) => Math.round(value * 100);
          if (quote.status !== "quoted" || (requiresPriceApproval && (!quote.approvalRequired || !quote.approvalActorUserId)) || quote.outletId !== outletId ||
              quote.discountPercent !== discount || quote.taxRatePercent !== tax ||
              cents(quote.total) !== cents(total))
            throw new Error("Total atau pajak dari server berbeda. Muat ulang keranjang dan pengaturan sebelum menerima pembayaran.");
          attempt = {
            tenantId, userId, outletId, quoteId: quote.quoteId,
            quoteVersion: quote.quoteVersion, amountReceived: paid,
            idempotencyKey: crypto.randomUUID().replaceAll("-", ""),
            cartFingerprint: fingerprint,
          };
          savePendingCashSale(attempt);
          setPendingCash(attempt);
        }
        const prepared = await prepareCashSale(attempt);
        if (prepared.status !== "prepared" && prepared.status !== "committed")
          throw new Error("Server belum menerima attempt pembayaran tunai.");
        const confirmed = await commitCashSale(attempt);
        response = await api.get<TransactionResponse>(
          `/api/transactions/${confirmed.data.id}`, {
            headers: { "X-Outlet-Id": outletId },
          });
        // Only clear once both the server commit and transaction detail have
        // returned. Timeout/503 keeps the original quote + key for replay.
        clearConfirmedCashSale(attempt);
        setPendingCash(null);
      } else {
        response = await api.post<TransactionResponse>("/api/transactions", payload);
      }

      if (restaurantCheckout) {
        const linked = markRestaurantCheckoutTransaction(
          response.data.id,
          "tunai"
        );

        setRestaurantCheckout(linked);
        await finalizeRestaurantOrder(
          response.data.id,
          linked
        );
      }

      if (laundryCheckout) {
        const linked = markLaundryCheckoutTransaction(
          response.data.id,
          "tunai"
        );

        setLaundryCheckout(linked);
        await finalizeLaundryOrder(
          response.data.id,
          linked
        );
      }

      await showConfirmedCashSale(response.data, receiptItems);
    } catch (error) {
      if (checkoutAbort.current?.signal.aborted) {
        return;
      }

      const apiCode = (error as { response?: { data?: { code?: string } } })
        ?.response?.data?.code;
      if (paymentMethod === "qris" && apiCode === "PAYMENT_CREATION_UNCERTAIN") {
        // Server has persisted the original attempt. Restore that exact attempt
        // instead of returning to a checkout button that could look retryable.
        setQrisStatusError(getErrorMessage(error));
        await restoreQrisPayment();
        return;
      }

      if (s2RetailCashEnabled && paymentMethod === "tunai" &&
          tenantId && userId && isDefiniteCashRejection(error)) {
        const rejected = readPendingCashSale(tenantId, userId);
        if (rejected) {
          try { await closeServerRejectedCash(rejected, error); }
          catch (closeError) {
            setCashRecoveryError(`Attempt tidak aman dilepas. ${getErrorMessage(closeError)}. Jangan buat pembayaran baru.`);
          }
        }
      }
      window.alert(getErrorMessage(error));

      try {
        await reloadProducts();
      } catch {
        // Error checkout utama sudah ditampilkan.
      }
    } finally {
      checkoutAbort.current = null;
      submissionLock.current = false;
      setSubmitting(false);
    }
    } finally {
      cashPreflightLock.current = false;
    }
  }

  function closeFailedQris() {
    removePersistedPayment();
    resetRestaurantPaymentLink();
    resetLaundryPaymentLink();
    setQrisPayment(null);
    setQrisStatus(null);
    setQrisStatusError("");
    setSaleContextReady(false);
    setSaleContextError("");
  }

  function startNewTransaction() {
    removePersistedPayment();
    setQrisPayment(null);
    setQrisStatus(null);
    setQrisStatusError("");
    setSaleContextReady(false);
    setSaleContextError("");
    setReceipt(null);
    setReceiptError("");
    setCashSuccess(null);
    setReceiptOpen(false);
  }

  return (
    <AppShell>
      <section className="content-section active transaction-section">
        <div className="section-header">
          <div>
            <h2 className="section-title">
              Kasir
            </h2>

            <p className="section-sub">
              Point of Sale
            </p>
          </div>

        </div>


        {(userRole === "owner" || userRole === "admin" || userRole === "kasir") && userId && tenantId &&
          <RegisterShiftPanel userId={userId} tenantId={tenantId} role={userRole}
            refreshKey={String(cashOutletRevision) + ":" + (cashSuccess?.transactionId ?? "")} />}

        {restaurantCheckout ? (
          <div className="restaurant-checkout-banner" role="status">
            <div>
              <strong>
                Pesanan restoran · {restaurantCheckout.tableName}
              </strong>
              <span>
                {restaurantCheckout.orderNumber} · Item dan qty dikunci dari halaman Meja.
              </span>
            </div>
            {restaurantCheckout.transactionId ? (
              <button
                type="button"
                className="btn-secondary"
                onClick={() =>
                  void finalizeRestaurantOrder(
                    restaurantCheckout.transactionId!
                  )
                }
              >
                Sinkronkan Meja
              </button>
            ) : null}
          </div>
        ) : null}

        {restaurantLinkError ? (
          <div className="payment-recovery-banner" role="alert">
            <strong>Sinkronisasi pesanan meja perlu perhatian.</strong>
            <span>{restaurantLinkError}</span>
          </div>
        ) : null}

        {laundryCheckout ? (
          <div className="restaurant-checkout-banner" role="status">
            <div>
              <strong>
                Pesanan laundry · {laundryCheckout.orderNumber}
              </strong>
              <span>
                {laundryCheckout.customerName} · Item, jumlah, pelanggan, diskon, dan pajak dikunci dari halaman Laundry.
              </span>
            </div>
            {laundryCheckout.transactionId ? (
              <button
                type="button"
                className="btn-secondary"
                onClick={() =>
                  void finalizeLaundryOrder(
                    laundryCheckout.transactionId!
                  )
                }
              >
                Sinkronkan Laundry
              </button>
            ) : null}
          </div>
        ) : null}

        {laundryLinkError ? (
          <div className="payment-recovery-banner" role="alert">
            <strong>Sinkronisasi pesanan laundry perlu perhatian.</strong>
            <span>{laundryLinkError}</span>
          </div>
        ) : null}

        {s2RetailCashEnabled && pendingCash ? (
          <div className="payment-recovery-banner" role="alert">
            <strong>Transaksi tunai belum terkonfirmasi.</strong>
            <span>Jangan terima pembayaran kedua. Pulihkan dengan quote dan kunci transaksi yang sama, pada outlet semula.</span>
            <button type="button" className="btn-secondary" disabled={submitting}
              onClick={() => void recoverPendingCash()}>
              {submitting ? "Memeriksa…" : "Pulihkan Transaksi Tunai"}
            </button>
          </div>
        ) : null}

        {s2RetailCashEnabled && hasAdvancedRetail && userRole === "owner" && <PriceApprovalInbox key={cashOutletRevision} />}

        {s2RetailCashEnabled && cashRecoveryError ? (
          <div className="payment-recovery-banner" role="alert">
            <strong>Status transaksi tunai perlu perhatian.</strong>
            <span>{cashRecoveryError}</span>
          </div>
        ) : null}

        {qrisStatusError && !qrisPayment ? (
          <div className="payment-recovery-banner" role="alert">
            <strong>Pembayaran sebelumnya belum dapat diperiksa.</strong>
            <span>{qrisStatusError}</span>
            <button type="button" className="btn-secondary" onClick={() => void restoreQrisPayment()}>
              Coba Lagi
            </button>
          </div>
        ) : null}

        {loading ? (
          <div className="table-card">
            <p>Memuat kasir...</p>
          </div>
        ) : loadError ? (
          <div className="table-card">
            <p>{loadError}</p>

            <button
              type="button"
              className="btn-secondary"
              onClick={() => void loadInitial()}
            >
              Coba Lagi
            </button>
          </div>
        ) : (
          <div className="pos-layout">
            <ProductGrid
              products={products}
              categories={categories}
              search={search}
              selectedCategory={kategori}
              onSearchChange={setSearch}
              onCategoryChange={setKategori}
              onAdd={addToCart}
              onIncrease={increaseProduct}
              onDecrease={decreaseProduct}
              onQuantityChange={setProductQuantity}
              quantityById={cartQuantityById}
            />

            <CartPanel
              submitting={
                submitting || qrisStatus === "pending"
              }
              locked={Boolean(laundryCheckout || pendingCash)}
              priceOverrideEnabled={(canOverridePrice || canRequestPriceApproval) && s2RetailCashEnabled && paymentMethod === "tunai" && !restaurantCheckout && !laundryCheckout}
              priceApprovalRequired={requiresPriceApproval}
              priceApprovalReady={approvalReady}
              priceApprovalMessage={approvalMessage}
              priceApprovalBusy={approvalBusy}
              onRequestPriceApproval={canRequestPriceApproval ? () => void requestPriceApproval() : undefined}
              items={cart}
              customers={customers}
              customerId={customerId}
              discount={discount}
              tax={tax}
              taxLocked={s2RetailCashEnabled && !restaurantCheckout && !laundryCheckout}
              subtotal={subtotal}
              total={total}
              paymentMethod={paymentMethod}
              qrisEnabled={paymentCapabilities.qrisEnabled && !restaurantCheckout}
              qrisSandbox={paymentCapabilities.isSandbox}
              paid={paid}
              change={change}
              totalsValid={totalsValid}
              onCustomerChange={setCustomerId}
              onDiscountChange={(value) => setDiscount(clampPercent(value))}
              onTaxChange={(value) => setTax(clampPercent(value))}
              onPaymentMethodChange={(value) => {
                if (value === "qris" && (restaurantCheckout || cart.some((item) => item.priceOverride))) {
                  window.alert("Harga khusus saat ini hanya tersedia untuk pembayaran tunai. Hapus harga khusus sebelum memilih QRIS.");
                  return;
                }
                setPaymentMethod(value);
              }}
              onPaidChange={setPaid}
              onIncrease={increase}
              onDecrease={decrease}
              onPriceLevelChange={changePriceLevel}
              onPriceOverrideChange={changePriceOverride}
              onNoteChange={changeNote}
              onRemove={remove}
              onClear={requestClearCart}
              onCheckout={() => void checkout()}
            />
          </div>
        )}

        <ReceiptModal
          open={receiptOpen}
          receipt={receipt}
          header={settings.headerStruk}
          footer={settings.footerStruk}
          onClose={() =>
            setReceiptOpen(false)
          }
        />

        <PaymentSuccessModal
          open={cashSuccess !== null}
          method={cashSuccess?.method ?? "tunai"}
          amount={cashSuccess?.amount ?? 0}
          paid={cashSuccess?.paid ?? 0}
          change={cashSuccess?.change ?? 0}
          transactionNumber={cashSuccess?.transactionNumber ?? ""}
          transactionId={cashSuccess?.transactionId ?? ""}
          onViewReceipt={() => {
            setCashSuccess(null);
            setReceiptOpen(true);
          }}
          onNewTransaction={startNewTransaction}
        />

        <QrisPaymentModal
          payment={qrisPayment}
          status={qrisStatus}
          statusError={qrisStatusError}
          saleContextReady={saleContextReady}
          saleContextError={saleContextError}
          sandbox={paymentCapabilities.isSandbox}
          onCloseFailed={closeFailedQris}
          onRetryStatus={() => void refreshPaymentStatus()}
          onRetrySaleContext={() => {
            if (qrisPayment) {
              void restoreSaleContext(qrisPayment.transactionId);
            }
          }}
          receiptLoading={receiptLoading}
          receiptError={receiptError}
          receiptReady={
            receipt?.transactionId === qrisPayment?.transactionId &&
            !receiptLoading && !receiptError
          }
          cancelling={qrisCancelling}
          onCancel={() => void cancelQrisPayment()}
          onRetryReceipt={() => {
            if (qrisPayment) {
              void loadReceipt(qrisPayment.transactionId);
            }
          }}
          onViewReceipt={() => {
            removePersistedPayment();
            setQrisPayment(null);
            setQrisStatus(null);
            setReceiptOpen(true);
          }}
          onNewTransaction={startNewTransaction}
        />
      </section>
    </AppShell>
  );
}
