import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import AppShell from "../components/layout/AppShell";
import LaundryBagPanel from "../components/laundry/LaundryBagPanel";
import LaundryQualityPanel from "../components/laundry/LaundryQualityPanel";
import type {LaundryBag,LaundryQualityCheck} from "../types/laundry";
import api from "../lib/api";
import { getApiError } from "../lib/apiError";
import { OUTLET_CHANGED_EVENT, getActiveOutletId } from "../lib/outlet";
import {useAuthStore} from "../stores/auth";

type WorkItem = { nama: string; unit: string; quantity: number; intakeCondition?:string|null };
type WorkOrder = {
  id: string; orderNumber: string; customerName: string; bags?:LaundryBag[];
  status: "received" | "in_progress" | "ready" | "completed" | "cancelled";
  notes: string; receivedAt: string; promisedAt: string;
  updatedAt: string; items: WorkItem[]; requiresQualityCheck?:boolean;qualityCheck?:LaundryQualityCheck|null;serviceDays?:number|null;timeZone?:string|null;
};

const statusNames: Record<WorkOrder["status"], string> = {
  received: "Baru masuk", in_progress: "Dikerjakan", ready: "Siap diambil",
  completed: "Selesai", cancelled: "Dibatalkan",
};

function nextStatus(status: WorkOrder["status"]) {
  if (status === "received") return { status: "in_progress", label: "Mulai kerja" };
  if (status === "in_progress") return { status: "ready", label: "Tandai siap" };
  return null;
}

function subscribeOutlet(change:()=>void){
  window.addEventListener(OUTLET_CHANGED_EVENT,change);
  return ()=>window.removeEventListener(OUTLET_CHANGED_EVENT,change);
}
export default function LaundryOperatorQueuePage() {
  const outletId=useSyncExternalStore(subscribeOutlet,getActiveOutletId);
  const actorId=useAuthStore(s=>s.user?.id??"");
  return <OperatorOutletQueue key={actorId+":"+outletId} outletId={outletId}/>;
}
function OperatorOutletQueue({outletId}:{outletId:string}) {
  const [orders, setOrders] = useState<WorkOrder[]>([]);
  const [search,setSearch]=useState("");
  const [showHistory,setShowHistory]=useState(false);
  const [lastSync,setLastSync]=useState(0);
  const requestSequence=useRef(0);
  const advancing=useRef(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const load = useCallback(async (silent = false) => {
    const sequence=++requestSequence.current;
    if (!silent) setLoading(true);
    try {
      const response = await api.get<WorkOrder[]>("/api/laundry/operator",{headers:outletId?{"X-Outlet-Id":outletId}:{}});
      if(sequence!==requestSequence.current)return;
      setOrders(response.data);setLastSync(Date.now());
      setError("");
    } catch (cause) {
      if(sequence===requestSequence.current)setError(getApiError(cause).message);
    } finally {
      if(sequence===requestSequence.current)setLoading(false);
    }
  }, [outletId]);

  useEffect(() => {
    // Async network loader is intentionally started once on mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const interval = window.setInterval(() => { if(!advancing.current)void load(true); }, 30_000);
    return () => {window.clearInterval(interval);++requestSequence.current;};
  }, [load]);

  async function advance(order: WorkOrder) {
    const next = nextStatus(order.status);
    if (!next || busyId || advancing.current || !outletId) return;
    advancing.current=true;
    ++requestSequence.current;
    setBusyId(order.id);
    try {
      await api.post(`/api/laundry/operator/${order.id}/status`, { status: next.status },{headers:{"X-Outlet-Id":outletId}});
      await load(true);
    } catch (cause) {
      setError(getApiError(cause).message);
    } finally {
      advancing.current=false;setLoading(false);setBusyId("");
    }
  }

  return (
    <AppShell>
      <section className="content-section active" aria-label="Antrean operator laundry">
        <div className="section-header">
          <div>
            <h1 className="section-title">Antrean Laundry</h1>
            <p className="section-sub">Pekerjaan outlet tugasmu. Pembayaran dan harga dikelola kasir.</p>
          </div>
          <button className="btn-secondary" type="button" onClick={() => void load()} disabled={loading}>
            {loading ? "Memuat..." : "Refresh"}
          </button>
        </div>
        <label>Cari nomor order, scan QR tas, atau rak
          <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Kode tas atau rak"/>
        </label>
        <label><input type="checkbox" checked={showHistory} onChange={e=>setShowHistory(e.target.checked)}/> Tampilkan riwayat selesai/batal</label>
        <p>Sinkron terakhir: {lastSync?new Date(lastSync).toLocaleTimeString("id-ID"):"Belum sinkron"}</p>
        {error&&<p role="status">Data belum tersinkron. Refresh sebelum mengubah status.</p>}
        {error ? <p role="alert" className="financial-validation-error">{error}</p> : null}
        {loading && orders.length === 0 ? <p>Memuat antrean laundry...</p> : null}
        {!loading && orders.length === 0 && !error ? <div className="table-card"><p className="table-empty">Belum ada pekerjaan laundry.</p></div> : null}
        <div className="dashboard-bottom" style={{ display: "grid", gap: 16 }}>
          {orders.filter(order=>{
            if(!showHistory&&["completed","cancelled"].includes(order.status))return false;
            const q=search.trim().toUpperCase();return !q||order.orderNumber.toUpperCase().includes(q)||order.bags?.some(b=>b.code===q||b.rack?.toUpperCase()===q);
          }).sort((a,b)=>{
            const rank=(o:WorkOrder)=>["received","in_progress"].includes(o.status)?0:o.status==="ready"?1:2;
            return rank(a)-rank(b)||Date.parse(a.promisedAt)-Date.parse(b.promisedAt);
          }).map((order) => {
            const next = order.status==="in_progress"&&(order.requiresQualityCheck||order.qualityCheck)?null:nextStatus(order.status);
            const overdue=["received","in_progress"].includes(order.status)&&Date.parse(order.promisedAt)<lastSync;
            return (
              <article key={order.id} className="table-card" style={{ padding: 18 }}>
                <div className="card-header">
                  <div>
                    <h2 style={{ fontSize: 18 }}>{order.orderNumber}</h2>
                    <p>{order.customerName} · {statusNames[order.status]}</p>
                  </div>
                  <span className="status-badge">{statusNames[order.status]}</span>
                </div>
                <p>Janji selesai: {new Date(order.promisedAt).toLocaleString("id-ID",{timeZone:order.timeZone??"Asia/Jakarta"})}</p>
                {order.serviceDays===1&&<span className="status-badge">Express</span>}
                {overdue&&<strong className="laundry-overdue">Terlambat</strong>}
                {order.notes ? <p>Catatan: {order.notes}</p> : null}
                <ul>{order.items.map((item, index) => (
                  <li key={`${order.id}-${index}`}>{item.nama} — {item.quantity} {item.unit}{item.intakeCondition&&<p>Kondisi: {item.intakeCondition}</p>}</li>
                ))}</ul>
                <LaundryBagPanel order={order} endpoint="/api/laundry/operator" outletId={outletId} onUpdate={()=>load(true)} busy={!!busyId||!!error}/>
                {(order.requiresQualityCheck||order.qualityCheck)&&<LaundryQualityPanel
                  key={order.id+":"+(order.qualityCheck?.revision??0)} order={order} endpoint="/api/laundry/operator" outletId={outletId}
                  onUpdate={()=>load(true)} busy={!!busyId||!!error}/>}
                {next ? (
                  <button className="btn-primary" type="button" disabled={Boolean(busyId)||!!error} onClick={() => void advance(order)}>
                    {busyId === order.id ? "Menyimpan..." : next.label}
                  </button>
                ) : null}
              </article>
            );
          })}
        </div>
      </section>
    </AppShell>
  );
}
