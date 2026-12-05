import {
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  useState,
} from "react";
import { useNavigate } from "react-router-dom";

import AppShell from "../components/layout/AppShell";
import LaundryBagPanel from "../components/laundry/LaundryBagPanel";
import LaundryQualityPanel from "../components/laundry/LaundryQualityPanel";
import LaundryDepositPanel from "../components/laundry/LaundryDepositPanel";
import api from "../lib/api";
import {getActiveOutletId,OUTLET_CHANGED_EVENT} from "../lib/outlet";
import {useAuthStore} from "../stores/auth";
import { startLaundryCheckout } from "../lib/laundryCheckout";
import { buildLaundryWhatsAppUrl } from "../lib/laundryWhatsapp";
import { useTenantContextStore } from "../stores/tenantContext";
import type {
  LaundryCalendarView,
  LaundryCalendarPolicy,
  LaundryPlanSnapshot,
  LaundryStatus,
  LaundryWorkOrder,
} from "../types/laundry";
import type { Product } from "../types/product";

type Customer = {
  id: string;
  nama: string;
  hp: string;
};

type DraftItem = {
  productId: string;
  quantity: number;
  intakeCondition?:string;
};
type IntakeRequest={requestId:string;customerId:string;promisedAt:string;serviceDays:number;calendarVersion:string;expectedFee:number;bagCount?:number;notes:string;items:DraftItem[]};

const statusTabs: Array<{
  value: "" | LaundryStatus;
  label: string;
}> = [
  { value: "", label: "Semua" },
  { value: "received", label: "Baru Masuk" },
  { value: "in_progress", label: "Dikerjakan" },
  { value: "ready", label: "Siap Diambil" },
  { value: "completed", label: "Selesai" },
  { value: "cancelled", label: "Dibatalkan" },
];

const statusLabels: Record<LaundryStatus, string> = {
  received: "Baru Masuk",
  in_progress: "Dikerjakan",
  ready: "Siap Diambil",
  completed: "Selesai",
  cancelled: "Dibatalkan",
};

const rupiah = (value: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);

function getErrorMessage(error: unknown) {
  if (!error || typeof error !== "object") {
    return "Terjadi kesalahan.";
  }

  const candidate = error as {
    message?: string;
    response?: { data?: { message?: string } };
  };

  return (
    candidate.response?.data?.message ??
    candidate.message ??
    "Terjadi kesalahan."
  );
}

function subscribeOutlet(change:()=>void) {
  window.addEventListener(OUTLET_CHANGED_EVENT,change);
  return ()=>window.removeEventListener(OUTLET_CHANGED_EVENT,change);
}

export default function LaundryWorkOrdersPage() {
  const outletId=useSyncExternalStore(subscribeOutlet,getActiveOutletId);
  const actorId=useAuthStore(s=>s.user?.id??"");
  return <LaundryOutletView key={actorId+":"+outletId} outletId={outletId}/>;
}

function LaundryOutletView({outletId}:{outletId:string}) {
  const navigate = useNavigate();
  const tenantName =
    useTenantContextStore(
      (state) => state.context?.namaToko
    ) ?? "NeverFade POS";

  const [orders, setOrders] =
    useState<LaundryWorkOrder[]>([]);
  const [customers, setCustomers] =
    useState<Customer[]>([]);
  const [products, setProducts] =
    useState<Product[]>([]);
  const [status, setStatus] =
    useState<"" | LaundryStatus>("");
  const [loading, setLoading] =
    useState(true);
  const [loadedAt, setLoadedAt] =
    useState(() => Date.now());
  const [error, setError] =
    useState("");
  const [busyId, setBusyId] =
    useState("");
  const [createOpen, setCreateOpen] =
    useState(false);
  const [createError, setCreateError] =
    useState("");
  const [customerId, setCustomerId] =
    useState("");
  const role=useAuthStore(s=>s.user?.role);
  const isAdmin=role==="owner"||role==="admin";
  const [calendar,setCalendar]=useState<LaundryCalendarView|null>(null);
  const [policy,setPolicy]=useState<LaundryCalendarPolicy|null>(null);
  const [days,setDays]=useState(2);
  const [bagCount,setBagCount]=useState(1);
  const [search,setSearch]=useState("");
  const [preview,setPreview]=useState<LaundryPlanSnapshot|null>(null);
  const [calendarBusy,setCalendarBusy]=useState(false);
  const calendarLock=useRef(false);
  const createLock=useRef(false);
  const actorId=useAuthStore(s=>s.user?.id??"");
  const recoveryKey="nfpos:laundry-intake:"+actorId+":"+outletId;
  const [pendingIntake,setPendingIntake]=useState<IntakeRequest|null>(()=>{
    try{const raw=sessionStorage.getItem(recoveryKey);return raw?JSON.parse(raw) as IntakeRequest:null;}catch{return null;}
  });

  function outletConfig(){return {headers:outletId?{"X-Outlet-Id":outletId}:{}};}
  async function loadCalendar(){
    if(calendarLock.current)return;
    calendarLock.current=true;setCalendarBusy(true);setPreview(null);
    try{const {data}=await api.get<LaundryCalendarView>("/api/laundry/calendar",outletConfig());
      setCalendar(data);setPolicy(data.policy);
    }catch(e){setCreateError(getErrorMessage(e));setCalendar(null);setPolicy(null);}
    finally{calendarLock.current=false;setCalendarBusy(false);}
  }
  async function saveCalendar(){
    if(!isAdmin||!calendar||!policy||calendarLock.current)return;
    calendarLock.current=true;setCalendarBusy(true);setPreview(null);setCreateError("");
    try{const {data}=await api.put<LaundryCalendarView>("/api/laundry/calendar",{version:calendar.version,policy},outletConfig());
      setCalendar(data);setPolicy(data.policy);
    }catch(e){setCreateError(getErrorMessage(e)+" Muat ulang kalender sebelum mencoba lagi.");}
    finally{calendarLock.current=false;setCalendarBusy(false);}
  }
  async function previewPlan(){
    if(!calendar?.configured||calendarLock.current)return;
    calendarLock.current=true;setCalendarBusy(true);setPreview(null);setCreateError("");
    try{const {data}=await api.get<LaundryPlanSnapshot>("/api/laundry/calendar/preview",{...outletConfig(),params:{days}});
      setPreview(data);
    }catch(e){setCreateError(getErrorMessage(e));}
    finally{calendarLock.current=false;setCalendarBusy(false);}
  }
  const [notes, setNotes] =
    useState("");
  const [draftItems, setDraftItems] =
    useState<DraftItem[]>([]);
  const [
    draftProductId,
    setDraftProductId,
  ] = useState("");
  const [
    draftQuantity,
    setDraftQuantity,
  ] = useState(1);

  const filteredOrders = useMemo(() => {
    const q=search.trim().toUpperCase();
    return orders.filter(order=>(!status||order.status===status)&&(!q||order.orderNumber.toUpperCase().includes(q)||
      order.bags?.some(b=>b.code===q||b.rack?.toUpperCase()===q)));
  },[orders,status,search]);

  const selectedProduct =
    products.find(
      (product) =>
        product.id === draftProductId
    );

  async function load() {
    setLoading(true);
    setError("");

    try {
      const [
        orderResponse,
        customerResponse,
        productResponse,
      ] = await Promise.all([
        api.get<LaundryWorkOrder[]>(
          "/api/laundry/work-orders",outletConfig()
        ),
        api.get<Customer[]>(
          "/api/customers"
        ),
        api.get<Product[]>(
          "/api/products"
        ),
      ]);

      setOrders(orderResponse.data);
      setCustomers(
        customerResponse.data
      );
      setProducts(
        productResponse.data
      );
      setLoadedAt(Date.now());
    } catch (loadError) {
      setError(
        getErrorMessage(loadError)
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    // Initial API hydration is intentionally run once per mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, []);

  function openCreate() {
    setCustomerId("");
    setDays(2);setBagCount(1);setPreview(null);setCalendar(null);setPolicy(null);
    void loadCalendar();
    setNotes("");
    setDraftItems([]);
    setDraftProductId("");
    setDraftQuantity(1);
    setCreateError("");
    setCreateOpen(true);
  }

  function addDraftItem() {
    if (selectedProduct && Object.values(calendar?.policy.feeProducts??{}).includes(selectedProduct.id)) {
      setCreateError("Biaya paket ditambahkan otomatis.");return;
    }
    if (!selectedProduct) {
      setCreateError(
        "Pilih produk atau layanan terlebih dahulu."
      );
      return;
    }

    if (
      !Number.isFinite(
        draftQuantity
      ) ||
      draftQuantity <= 0
    ) {
      setCreateError(
        "Jumlah harus lebih dari 0."
      );
      return;
    }

    if (
      selectedProduct.type ===
        "goods" &&
      !Number.isInteger(
        draftQuantity
      )
    ) {
      setCreateError(
        "Jumlah barang harus bilangan bulat."
      );
      return;
    }

    if (
      selectedProduct.tracksStock &&
      draftQuantity >
        selectedProduct.stok
    ) {
      setCreateError(
        "Stok " +
          selectedProduct.nama +
          " hanya " +
          selectedProduct.stok +
          "."
      );
      return;
    }

    const precision =
      selectedProduct
        .quantityPrecision ?? 0;

    const normalized =
      Number(
        draftQuantity.toFixed(
          precision
        )
      );

    setDraftItems((current) => {
      const existing =
        current.find(
          (item) =>
            item.productId ===
            selectedProduct.id
        );

      if (existing) {
        return current.map(
          (item) =>
            item.productId ===
            selectedProduct.id
              ? {
                  ...item,
                  quantity:
                    item.quantity +
                    normalized,
                }
              : item
        );
      }

      return [
        ...current,
        {
          productId:
            selectedProduct.id,
          quantity: normalized,
        },
      ];
    });

    setDraftQuantity(1);
    setCreateError("");
  }

  async function createOrder() {
    if (!customerId) {
      setCreateError(
        "Pelanggan wajib dipilih."
      );
      return;
    }

    if (
      draftItems.length === 0
    ) {
      setCreateError(
        "Tambahkan minimal satu produk atau layanan."
      );
      return;
    }

    if (!preview || preview.serviceDays!==days || calendarBusy || createLock.current) {
      setCreateError("Periksa estimasi paket terlebih dahulu.");
      return;
    }
    if(pendingIntake)return;
    if(!Number.isInteger(bagCount)||bagCount<1||bagCount>20){setCreateError("Jumlah tas 1–20.");return;}
    await submitIntake({requestId:crypto.randomUUID(),customerId,promisedAt:preview.promisedAt,
      serviceDays:preview.serviceDays,calendarVersion:preview.calendarVersion,expectedFee:preview.fee??0,bagCount,
      notes,items:draftItems});
  }

  async function submitIntake(payload:IntakeRequest){
    if(createLock.current||!actorId||!outletId)return;
    createLock.current=true;setBusyId("create");setCreateError("");
    try{
      sessionStorage.setItem(recoveryKey,JSON.stringify(payload));
      setPendingIntake(payload);
      await api.post("/api/laundry/work-orders",payload,outletConfig());
      sessionStorage.removeItem(recoveryKey);setPendingIntake(null);
      setCreateOpen(false);await load();
    }catch(e){
      const status=(e as {response?:{status?:number}})?.response?.status;
      if(status!==undefined && [400,403,404,409,422].includes(status)){
        sessionStorage.removeItem(recoveryKey);setPendingIntake(null);setPreview(null);
        setCreateError(getErrorMessage(e));
      }else setCreateError(getErrorMessage(e)+" Pulihkan permintaan yang sama sebelum membuat order baru.");
    }finally{createLock.current=false;setBusyId("");}
  }

  async function updateStatus(
    order: LaundryWorkOrder,
    nextStatus: LaundryStatus,
    reason = ""
  ) {
    setBusyId(order.id);

    try {
      await api.post(
        "/api/laundry/work-orders/" +
          order.id +
          "/status",
        {
          status: nextStatus,
          reason,
        }
      );

      await load();
    } catch (statusError) {
      window.alert(
        getErrorMessage(
          statusError
        )
      );
    } finally {
      setBusyId("");
    }
  }

  function cancelOrder(
    order: LaundryWorkOrder
  ) {
    const reason =
      window.prompt(
        "Alasan pembatalan pesanan:"
      );

    if (reason === null) return;

    if (
      reason.trim().length < 3
    ) {
      window.alert(
        "Alasan pembatalan minimal 3 karakter."
      );
      return;
    }

    void updateStatus(
      order,
      "cancelled",
      reason.trim()
    );
  }

  function payOrder(
    order: LaundryWorkOrder
  ) {
    startLaundryCheckout(order);
    navigate("/kasir");
  }

  function openWhatsApp(
    order: LaundryWorkOrder
  ) {
    const url =
      buildLaundryWhatsAppUrl(
        order,
        tenantName
      );

    if (!url) {
      window.alert(
        "Nomor WhatsApp pelanggan belum valid. Perbaiki nomor pelanggan terlebih dahulu."
      );
      return;
    }

    window.open(
      url,
      "_blank",
      "noopener,noreferrer"
    );
  }

  return (
    <AppShell>
      <section className="content-section active laundry-page">
        <div className="section-header">
          <div>
            <h2>
              Pesanan Laundry
            </h2>
            <p>
              Kelola pekerjaan, ETA, pembayaran, dan pengambilan.
            </p>
          </div>

          <button
            type="button"
            className="btn-primary"
            onClick={openCreate}
          >
            Pesanan Baru
          </button>
        </div>

        <div className="form-group">
          <label>Cari nomor order, scan QR tas, atau kode rak
            <input value={search} onChange={e=>{setSearch(e.target.value);setStatus("");}} placeholder="Scan atau ketik kode" />
          </label>
          {search&&<button type="button" className="btn-secondary" onClick={()=>setSearch("")}>Hapus pencarian</button>}
        </div>
        <div
          className="laundry-status-tabs"
          aria-label="Filter status pesanan laundry"
        >
          {statusTabs.map(
            (tab) => (
              <button
                key={
                  tab.value || "all"
                }
                type="button"
                className={
                  status ===
                  tab.value
                    ? "filter-chip active"
                    : "filter-chip"
                }
                aria-pressed={
                  status ===
                  tab.value
                }
                onClick={() =>
                  setStatus(
                    tab.value
                  )
                }
              >
                {tab.label}
              </button>
            )
          )}
        </div>

        {loading ? (
          <div className="table-card">
            <p>
              Memuat pesanan laundry...
            </p>
          </div>
        ) : error ? (
          <div
            className="table-card"
            role="alert"
          >
            <p>{error}</p>
            <button
              type="button"
              className="btn-secondary"
              onClick={() =>
                void load()
              }
            >
              Coba Lagi
            </button>
          </div>
        ) : filteredOrders.length ===
          0 ? (
          <div className="table-card table-empty">
            <p>
              {search?"Tidak ada pesanan yang cocok dengan pencarian.":"Belum ada pesanan pada status ini."}
            </p>
            <button
              type="button"
              className="btn-primary"
              onClick={openCreate}
            >
              Buat Pesanan
            </button>
          </div>
        ) : (
          <div className="laundry-order-grid">
            {filteredOrders.map(
              (order) => {
                const overdue =
                  ![
                    "completed",
                    "cancelled",
                  ].includes(
                    order.status
                  ) &&
                  new Date(
                    order.promisedAt
                  ).getTime() <
                    loadedAt;

                return (
                  <article
                    key={order.id}
                    className={
                      overdue
                        ? "laundry-order-card overdue"
                        : "laundry-order-card"
                    }
                  >
                    <div className="laundry-order-card-head">
                      <div>
                        <strong>
                          {
                            order.orderNumber
                          }
                        </strong>
                        <span>
                          {
                            order.customerName
                          }
                        </span>
                      </div>

                      <span
                        className={
                          "laundry-status " +
                          order.status
                        }
                      >
                        {
                          statusLabels[
                            order.status
                          ]
                        }
                      </span>
                    </div>

                    <div className="laundry-order-meta">
                      {order.servicePlan&&<span>{order.servicePlan.name}</span>}
                      <span>
                        ETA{" "}
                        {new Date(
                          order.promisedAt
                        ).toLocaleString(
                          "id-ID",
                          {
                            timeZone: order.servicePlan?.timeZone ?? "Asia/Jakarta",
                            dateStyle:
                              "medium",
                            timeStyle:
                              "short",
                          }
                        )}
                      </span>

                      {overdue ? (
                        <strong className="laundry-overdue">
                          Lewat ETA
                        </strong>
                      ) : null}
                    </div>

                    <div className="laundry-item-summary">
                      {order.items.map(
                        (item) => (
                          <div
                            key={
                              item.id
                            }
                          >
                            <span>
                              {
                                item.nama
                              }{" "}
                              ·{" "}
                              {
                                item.quantity
                              }
                              {item.unit
                                ? " " +
                                  item.unit
                                : ""}
                            </span>
                            {item.intakeCondition&&<small>Kondisi: {item.intakeCondition}</small>}
                            {item.isPackageFee&&<small>Biaya paket</small>}
                            <strong>
                              {rupiah(
                                item.subtotal
                              )}
                            </strong>
                          </div>
                        )
                      )}
                    </div>

                    <div className="laundry-order-total">
                      <span>
                        Total
                      </span>
                      <strong>
                        {rupiah(
                          order.total
                        )}
                      </strong>
                    </div>

                    <div className="laundry-payment-state">
                      Pembayaran:{" "}
                      <strong>
                        {order.paymentStatus ===
                        "paid"
                          ? "Lunas"
                          : "Belum dibayar"}
                      </strong>
                    </div>

                    {order.notes ? (
                      <p className="laundry-notes">
                        {order.notes}
                      </p>
                    ) : null}

                    {(order.requiresQualityCheck||order.qualityCheck) && <LaundryQualityPanel
                      key={order.id+":"+(order.qualityCheck?.revision??0)} order={order} endpoint="/api/laundry/work-orders" outletId={outletId} onUpdate={load} busy={!!busyId}/>}
                    <LaundryBagPanel order={order} endpoint="/api/laundry/work-orders" outletId={outletId}
                      onUpdate={load} busy={!!busyId} allowPrint/>
                    <LaundryDepositPanel order={order} outletId={outletId} actorId={actorId} isAdmin={isAdmin} onUpdate={load} busy={!!busyId}/>
                    <div className="laundry-order-actions">
                      {order.status ===
                      "received" ? (
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={
                            busyId ===
                            order.id
                          }
                          onClick={() =>
                            void updateStatus(
                              order,
                              "in_progress"
                            )
                          }
                        >
                          Mulai Kerjakan
                        </button>
                      ) : null}

                      {order.status ===
                      "in_progress" && !order.requiresQualityCheck && !order.qualityCheck ? (
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={
                            busyId ===
                            order.id
                          }
                          onClick={() =>
                            void updateStatus(
                              order,
                              "ready"
                            )
                          }
                        >
                          Tandai Siap
                        </button>
                      ) : null}

                      {order.status ===
                      "ready" ? (
                        <>
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() =>
                              openWhatsApp(
                                order
                              )
                            }
                          >
                            WhatsApp Pelanggan
                          </button>

                          {order.paymentStatus ===
                          "unpaid" ? (
                            <button
                              type="button"
                              className="btn-primary"
                              disabled={!!order.deposit || !!busyId}
                              onClick={() =>
                                payOrder(
                                  order
                                )
                              }
                            >
                              {order.deposit?"Gunakan panel DP & saldo tagihan":"Bayar di Kasir"}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn-primary"
                              disabled={
                                busyId ===
                                order.id
                              }
                              onClick={() =>
                                void updateStatus(
                                  order,
                                  "completed"
                                )
                              }
                            >
                              Pesanan Diambil
                            </button>
                          )}
                        </>
                      ) : null}

                      {(order.status ===
                        "received" ||
                        order.status ===
                          "in_progress") &&
                      order.paymentStatus ===
                        "unpaid" ? (
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={
                            busyId ===
                            order.id
                          }
                          onClick={() =>
                            cancelOrder(
                              order
                            )
                          }
                        >
                          Batalkan
                        </button>
                      ) : null}
                    </div>

                    <details className="laundry-history">
                      <summary>
                        Riwayat status
                      </summary>
                      <ol>
                        {order.statusHistory.map(
                          (
                            history
                          ) => (
                            <li
                              key={
                                history.id
                              }
                            >
                              <strong>
                                {
                                  statusLabels[
                                    history
                                      .toStatus
                                  ]
                                }
                              </strong>
                              <span>
                                {new Date(
                                  history.at
                                ).toLocaleString(
                                  "id-ID",
                                  {
                                    timeZone:
                                      "Asia/Jakarta",
                                  }
                                )}
                                {" · "}
                                {
                                  history.actorName
                                }
                              </span>
                              {history.reason ? (
                                <small>
                                  {
                                    history.reason
                                  }
                                </small>
                              ) : null}
                            </li>
                          )
                        )}
                      </ol>
                    </details>
                  </article>
                );
              }
            )}
          </div>
        )}

        <div
          className={
            createOpen
              ? "modal-overlay open"
              : "modal-overlay"
          }
        >
          <div
            className="modal modal-wide"
            role="dialog"
            aria-modal="true"
            aria-label="Buat pesanan laundry"
          >
            <div className="modal-header">
              <h3>
                Pesanan Laundry Baru
              </h3>
              <button
                type="button"
                className="modal-close"
                aria-label="Tutup"
                onClick={() =>
                  setCreateOpen(false)
                }
              >
                ×
              </button>
            </div>

            <div className="modal-body">
              {pendingIntake&&<div role="alert">
                <p>Ada intake yang belum terkonfirmasi. Jangan buat ulang; pulihkan referensi sebelumnya.</p>
                <button type="button" className="btn-primary" disabled={busyId==="create"} onClick={()=>void submitIntake(pendingIntake)}>Pulihkan intake</button>
              </div>}
              <fieldset disabled={!!pendingIntake||busyId==="create"} style={{border:0,padding:0}}>
              <div className="form-grid-2">
                <div className="form-group">
                  <label htmlFor="laundry-customer">
                    Pelanggan
                  </label>
                  <select
                    id="laundry-customer"
                    value={customerId}
                    onChange={(
                      event
                    ) =>
                      setCustomerId(
                        event.target
                          .value
                      )
                    }
                  >
                    <option value="">
                      Pilih pelanggan
                    </option>
                    {customers.map(
                      (customer) => (
                        <option
                          key={
                            customer.id
                          }
                          value={
                            customer.id
                          }
                        >
                          {
                            customer.nama
                          }{" "}
                          ·{" "}
                          {
                            customer.hp
                          }
                        </option>
                      )
                    )}
                  </select>
                </div>

                <div className="form-group span-2">
                  <label>Jumlah tas
                    <input type="number" min={1} max={20} step={1} value={bagCount} disabled={busyId==="create"} onChange={e=>setBagCount(Number(e.target.value))}/>
                  </label>
                  <label>Paket layanan
                    <select value={days} disabled={calendarBusy||busyId==="create"} onChange={e=>{setDays(Number(e.target.value));setPreview(null);}}>
                      <option value={1}>Express · 1 hari layanan</option>
                      <option value={2}>Reguler · 2 hari layanan</option>
                      <option value={3}>Reguler · 3 hari layanan</option>
                    </select>
                  </label>
                  {calendar && <p>Zona waktu {calendar.timeZone} · cutoff {calendar.policy.cutoff} · jam janji {calendar.policy.promiseTime}</p>}
                  {!calendar?.configured && <p role="status">Kalender belum dikonfirmasi owner/admin.</p>}
                  {isAdmin&&calendar&&policy&&<details open={!calendar.configured||undefined}>
                    <summary>Pengaturan kalender outlet</summary>
                    <p>Pilih hari layanan. Kebijakan contoh Senin–Sabtu, cutoff 15.00, janji 17.00. Perubahan tidak menggeser pesanan lama.</p>
                    {["Min","Sen","Sel","Rab","Kam","Jum","Sab"].map((day,i)=><label key={i} style={{display:"inline-block",marginRight:8}}>
                      <input type="checkbox" checked={policy.serviceWeekdays.includes(i)} disabled={calendarBusy||busyId==="create"}
                        onChange={e=>setPolicy(old=>old?{...old,serviceWeekdays:e.target.checked?[...old.serviceWeekdays,i]:old.serviceWeekdays.filter(d=>d!==i)}:null)}/>{day}</label>)}
                    <label>Cutoff<input type="time" value={policy.cutoff} disabled={calendarBusy||busyId==="create"} onChange={e=>setPolicy(old=>old?{...old,cutoff:e.target.value}:null)}/></label>
                    <label>Jam janji<input type="time" value={policy.promiseTime} disabled={calendarBusy||busyId==="create"} onChange={e=>setPolicy(old=>old?{...old,promiseTime:e.target.value}:null)}/></label>
                    {[1,2,3].map(day=><label key={day}>Biaya paket {day} hari
                      <select disabled={calendarBusy||busyId==="create"} value={policy.feeProducts?.[String(day)]??""}
                        onChange={e=>setPolicy(old=>{if(!old)return null;const feeProducts={...(old.feeProducts??{})};
                          if(e.target.value)feeProducts[String(day)]=e.target.value;else delete feeProducts[String(day)];
                          return {...old,feeProducts};})}>
                        <option value="">Tanpa biaya tambahan</option>
                        {products.filter(p=>p.type==="service"&&!p.tracksStock).map(p=><option key={p.id} value={p.id}>{p.nama} · {rupiah(p.hargaJual)}</option>)}
                      </select></label>)}
                    <button type="button" className="btn-secondary" disabled={calendarBusy||busyId==="create"||!policy.serviceWeekdays.length} onClick={()=>void saveCalendar()}>Simpan kalender</button>
                  </details>}
                  <button type="button" className="btn-secondary" disabled={calendarBusy||busyId==="create"} onClick={()=>void loadCalendar()}>Muat ulang kalender</button>
                  <button type="button" className="btn-primary" disabled={!calendar?.configured||calendarBusy||busyId==="create"} onClick={()=>void previewPlan()}>Hitung estimasi</button>
                  {preview&&<p role="status"><strong>Janji selesai: {new Date(preview.promisedAt).toLocaleString("id-ID",{timeZone:preview.timeZone,dateStyle:"full",timeStyle:"short"})}</strong> · {preview.timeZone}</p>}
                  {preview&&<p>Biaya paket: {rupiah(preview.fee??0)} {preview.feeName??""} · Estimasi total: <strong>{rupiah((preview.fee??0)+draftItems.reduce((sum,item)=>sum+item.quantity*(products.find(p=>p.id===item.productId)?.hargaJual??0),0))}</strong></p>}
                </div>

                <div className="form-group">
                  <label htmlFor="laundry-product">
                    Produk / layanan
                  </label>
                  <select
                    id="laundry-product"
                    value={
                      draftProductId
                    }
                    onChange={(
                      event
                    ) => {
                      setDraftProductId(
                        event.target
                          .value
                      );
                      setDraftQuantity(
                        1
                      );
                    }}
                  >
                    <option value="">
                      Pilih item
                    </option>
                    {products.filter(p=>!Object.values(calendar?.policy.feeProducts??{}).includes(p.id)).map(
                      (product) => (
                        <option
                          key={
                            product.id
                          }
                          value={
                            product.id
                          }
                        >
                          {
                            product.nama
                          }{" "}
                          ·{" "}
                          {product.type ===
                          "service"
                            ? "Jasa / " +
                              (product.satuan ||
                                "unit")
                            : "Barang · stok " +
                              product.stok}
                        </option>
                      )
                    )}
                  </select>
                </div>

                <div className="form-group">
                  <label htmlFor="laundry-quantity">
                    Jumlah
                    {selectedProduct
                      ?.satuan
                      ? " (" +
                        selectedProduct.satuan +
                        ")"
                      : ""}
                  </label>
                  <input
                    id="laundry-quantity"
                    type="number"
                    min={
                      selectedProduct?.type ===
                      "service"
                        ? Math.pow(
                            10,
                            -(
                              selectedProduct.quantityPrecision ??
                              0
                            )
                          )
                        : 1
                    }
                    step={
                      selectedProduct?.type ===
                      "service"
                        ? Math.pow(
                            10,
                            -(
                              selectedProduct.quantityPrecision ??
                              0
                            )
                          )
                        : 1
                    }
                    value={
                      draftQuantity
                    }
                    onChange={(
                      event
                    ) =>
                      setDraftQuantity(
                        Number(
                          event.target
                            .value
                        )
                      )
                    }
                  />
                </div>

                <div className="form-group span-2">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={
                      addDraftItem
                    }
                  >
                    Tambah Item
                  </button>
                </div>

                <div className="form-group span-2">
                  <div className="laundry-draft-items">
                    {draftItems.length ===
                    0 ? (
                      <p>
                        Belum ada item.
                      </p>
                    ) : (
                      draftItems.map(
                        (item) => {
                          const product =
                            products.find(
                              (
                                entry
                              ) =>
                                entry.id ===
                                item.productId
                            );

                          return (
                            <div
                              key={
                                item.productId
                              }
                            >
                              <span>
                                {product?.nama ??
                                  "Item"}{" "}
                                ·{" "}
                                {
                                  item.quantity
                                }
                                {product
                                  ?.satuan
                                  ? " " +
                                    product.satuan
                                  : ""}
                              </span>
                              <label>Kondisi khusus
                                <textarea maxLength={500} value={item.intakeCondition??""}
                                  placeholder="Noda, sobek, warna luntur..."
                                  onChange={e=>setDraftItems(old=>old.map(x=>x.productId===item.productId?{...x,intakeCondition:e.target.value}:x))}/>
                              </label>
                              <button
                                type="button"
                                className="btn-secondary"
                                onClick={() =>
                                  setDraftItems(
                                    (
                                      current
                                    ) =>
                                      current.filter(
                                        (
                                          entry
                                        ) =>
                                          entry.productId !==
                                          item.productId
                                      )
                                  )
                                }
                              >
                                Hapus
                              </button>
                            </div>
                          );
                        }
                      )
                    )}
                  </div>
                </div>

                <div className="form-group span-2">
                  <label htmlFor="laundry-notes">
                    Catatan
                  </label>
                  <textarea
                    id="laundry-notes"
                    value={notes}
                    onChange={(
                      event
                    ) =>
                      setNotes(
                        event.target
                          .value
                      )
                    }
                    maxLength={
                      1000
                    }
                    placeholder="Contoh: pisahkan pakaian putih."
                  />
                </div>
              </div>

              </fieldset>
              {createError ? (
                <p
                  className="financial-validation-error"
                  role="alert"
                >
                  {createError}
                </p>
              ) : null}
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn-secondary"
                onClick={() =>
                  setCreateOpen(false)
                }
              >
                Batal
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={
                  busyId === "create" || calendarBusy || !preview || !!pendingIntake
                }
                onClick={() =>
                  void createOrder()
                }
              >
                {busyId ===
                "create"
                  ? "Menyimpan..."
                  : "Simpan Pesanan"}
              </button>
            </div>
          </div>
        </div>
      </section>
    </AppShell>
  );
}
