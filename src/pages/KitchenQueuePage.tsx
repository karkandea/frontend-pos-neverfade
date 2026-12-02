import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import AppShell from "../components/layout/AppShell";
import { useAuthStore } from "../stores/auth";
import api from "../lib/api";
import { getActiveOutletId, OUTLET_CHANGED_EVENT } from "../lib/outlet";
import { getApiError } from "../lib/apiError";
import type {
  KitchenQueueOrder,
  KitchenStation,
  KitchenStatus,
  KitchenQueueItem,
} from "../types/restaurant";

const statusLabel: Record<KitchenStatus, string> = {
  draft: "Draft",
  queued: "Antre",
  preparing: "Dimasak",
  ready: "Siap",
  served: "Disajikan",
  cancelled: "Dibatalkan",
};

const nextAction: Partial<
  Record<
    KitchenStatus,
    {
      status: KitchenStatus;
      label: string;
    }
  >
> = {
  queued: {
    status: "preparing",
    label: "Mulai Masak",
  },
  preparing: {
    status: "ready",
    label: "Tandai Siap",
  },
  ready: {
    status: "served",
    label: "Sudah Disajikan",
  },
};

const timeFormat = new Intl.DateTimeFormat("id-ID", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

export default function KitchenQueuePage() {
  const userId = useAuthStore(state=>state.user?.id ?? "");
  const [outletId,setOutletId] = useState(getActiveOutletId);
  useEffect(()=>{
    const change=()=>setOutletId(getActiveOutletId());
    window.addEventListener(OUTLET_CHANGED_EVENT,change);
    return ()=>window.removeEventListener(OUTLET_CHANGED_EVENT,change);
  },[]);
  return <KitchenOutletView key={userId+":"+outletId} outletId={outletId}/>;
}

function KitchenOutletView({outletId}:{outletId:string}) {
  const role = useAuthStore(state=>state.user?.role);
  const isKitchenOperator = role === "dapur";
  const canAcknowledge = isKitchenOperator || role === "owner" || role === "admin";
  const kitchenEndpoint = isKitchenOperator ? "/api/restaurant/kitchen/operator" : "/api/restaurant/kitchen";
  const [orders, setOrders] = useState<KitchenQueueOrder[]>([]);
  const [station,setStation] = useState<"all" | KitchenStation>("all");
  const loadSequence = useRef(0);
  const mutation = useRef(false);
  const polling = useRef(false);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyItemId, setBusyItemId] = useState("");
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<
    "all" | "queued" | "preparing" | "ready" | "cancelled"
  >("all");

  const loadQueue = useCallback(async (silent = false, force = false) => {
    if(polling.current && !force) return;
    polling.current=true;
    const sequence = ++loadSequence.current;
    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    setError("");

    try {
      const { data } = await api.get<KitchenQueueOrder[]>(
        kitchenEndpoint, {headers:outletId?{"X-Outlet-Id":outletId}:{}}
      );
      if(sequence===loadSequence.current) setOrders(data);
    } catch (requestError: unknown) {
      if(sequence===loadSequence.current) setError(getApiError(requestError).message);
    } finally {
      if(sequence===loadSequence.current){polling.current=false;setLoading(false);setRefreshing(false);}
    }
  }, [kitchenEndpoint,outletId]);

  useEffect(() => {
    // Async network loader is intentionally started once on mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadQueue();

    const interval = window.setInterval(() => {
      if(!mutation.current) void loadQueue(true);
    }, 5000);

    return () => window.clearInterval(interval);
  }, [loadQueue]);

  const stationOrders = useMemo(()=>orders.map(order=>({...order,items:order.items.filter(item=>
    station==="all" || (item.kitchenStation??"kitchen")===station)})).filter(order=>order.items.length>0),[orders,station]);
  const counts = useMemo(() => {
    const items = stationOrders.flatMap((order) => order.items);

    return {
      all: items.length,
      cancelled: items.filter(item=>item.kitchenStatus==="cancelled").length,
      queued: items.filter((item) => item.kitchenStatus === "queued").length,
      preparing: items.filter(
        (item) => item.kitchenStatus === "preparing"
      ).length,
      ready: items.filter((item) => item.kitchenStatus === "ready").length,
    };
  }, [stationOrders]);

  const visibleOrders = useMemo(() => {
    return stationOrders.flatMap(order=>{
      const batches = new Map<string,KitchenQueueItem[]>();
      for(const item of order.items){
        if(filter!=="all" && item.kitchenStatus!==filter && item.kitchenStatus!=="cancelled")continue;
        const key=(item.kitchenStation??"kitchen")+":"+(item.dispatchRevision??"legacy");
        const batch=batches.get(key)??[];
        batch.push(item);batches.set(key,batch);
      }
      return Array.from(batches,([batchKey,items])=>({...order,batchKey,items:items.sort((a,b)=>Number(b.kitchenStatus==="cancelled")-Number(a.kitchenStatus==="cancelled"))}));
    }).sort((a,b)=>Number(b.items.some(i=>i.kitchenStatus==="cancelled"))-Number(a.items.some(i=>i.kitchenStatus==="cancelled")) || Date.parse(a.items[0].queuedAt??a.openedAt)-Date.parse(b.items[0].queuedAt??b.openedAt));
  }, [stationOrders, filter]);

  async function advance(item: KitchenQueueItem) {
    const action = nextAction[item.kitchenStatus];

    const ack = item.kitchenStatus==="cancelled" && canAcknowledge;
    if ((!action && !ack) || busyItemId || mutation.current) return;
    mutation.current=true;
    ++loadSequence.current;

    setBusyItemId(item.id);
    setError("");

    try {
      await api.post(
        `${kitchenEndpoint}/items/${item.id}/${ack?"acknowledge-void":"status"}`,
        ack?{}:{ status: action?.status }, {headers:outletId?{"X-Outlet-Id":outletId}:{}}
      );

      await loadQueue(true,true);
    } catch (requestError: unknown) {
      setError(getApiError(requestError).message);
    } finally {
      mutation.current=false;
      polling.current=false;
      setRefreshing(false);
      setBusyItemId("");
    }
  }

  return (
    <AppShell>
      <section className="kitchen-page">
        <div className="content-header restaurant-heading">
          <div>
            <h1>Dapur</h1>
            <p>Antrean dine-in dan takeaway per station dan batch, diperbarui otomatis.</p>
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            disabled={refreshing || !!busyItemId}
            onClick={() => void loadQueue(true)}
          >
            {refreshing ? "Memperbarui..." : "Refresh"}
          </button>
        </div>

        {error ? (
          <div className="finance-inline-error" role="alert">
            {error}
          </div>
        ) : null}

        <div className="kitchen-filter-bar" aria-label="Station persiapan">
          {([["all","Semua station"],["kitchen","Kitchen"],["bar","Bar"]] as const).map(([value,label])=>
            <button type="button" key={value} className={station===value?"restaurant-filter-chip active":"restaurant-filter-chip"}
              aria-pressed={station===value} onClick={()=>setStation(value)}>{label}</button>)}
        </div>
        <div className="kitchen-filter-bar" aria-label="Filter status dapur">
          {(
            [
              ["all", "Semua"],
              ["queued", "Antre"],
              ["preparing", "Dimasak"],
              ["ready", "Siap"],
              ["cancelled", "Void"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={
                filter === key
                  ? "restaurant-filter-chip active"
                  : "restaurant-filter-chip"
              }
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
            >
              {label}
              <span>{counts[key]}</span>
            </button>
          ))}
        </div>

        {loading ? (
          <div className="finance-state" role="status">
            Memuat antrean dapur...
          </div>
        ) : visibleOrders.length === 0 ? (
          <div className="finance-panel finance-empty kitchen-empty">
            <strong>Tidak ada item di antrean ini</strong>
            <p>Item akan muncul setelah kasir mengirim pesanan ke dapur.</p>
          </div>
        ) : (
          <div className="kitchen-order-grid">
            {visibleOrders.map((order) => (
              <article
                key={order.orderId+":"+order.batchKey}
                className="finance-panel kitchen-order-card"
              >
                <div className="kitchen-order-header">
                  <div>
                    <span className="platform-eyebrow">
                      {order.orderNumber}
                    </span>
                    <h2>{order.tableName}</h2>
                    <p>{order.items[0].kitchenStation==="bar"?"Bar":"Kitchen"} · {order.items[0].dispatchRevision!=null?`Batch ${order.items[0].dispatchRevision}`:"Batch lama"}</p>
                    <p>
                      Dibuka {timeFormat.format(new Date(order.openedAt))}
                    </p>
                  </div>
                  <span className="kitchen-order-count">
                    {order.items.length} item
                  </span>
                </div>

                <div className="kitchen-item-list">
                  {order.items.map((item) => {
                    const action = nextAction[item.kitchenStatus];

                    return (
                      <div
                        key={item.id}
                        className={`kitchen-item kitchen-item-${item.kitchenStatus}`}
                      >
                        <div className="kitchen-item-copy">
                          <div>
                            <strong>
                              {item.qty}× {item.nama}
                            </strong>
                            <span
                              className={`restaurant-kitchen-status ${item.kitchenStatus}`}
                            >
                              {statusLabel[item.kitchenStatus]}
                            </span>
                          </div>

                          {item.kitchenStatus==="cancelled" && <p role="status"><strong>STOP · Item dibatalkan</strong><br/>{item.voidReason}<br/>Status sebelumnya: {item.voidPreviousStatus?statusLabel[item.voidPreviousStatus]:"Tidak diketahui"}</p>}
                          {item.modifiers?.map((m,i)=><p key={i}>{typeof m==="string"?m:m.group+": "+m.label}</p>)}
                          {item.note ? (
                            <p>Catatan: {item.note}</p>
                          ) : (
                            <p className="kitchen-no-note">
                              Tanpa catatan
                            </p>
                          )}

                          {item.queuedAt ? (
                            <small>
                              Masuk{" "}
                              {timeFormat.format(new Date(item.queuedAt))}
                            </small>
                          ) : null}
                        </div>

                        {action || (canAcknowledge && item.kitchenStatus==="cancelled") ? (
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={!!busyItemId}
                            onClick={() => void advance(item)}
                          >
                            {busyItemId === item.id
                              ? "Memproses..."
                              : item.kitchenStatus==="cancelled"?"Konfirmasi pembatalan":action?.label}
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </AppShell>
  );
}
