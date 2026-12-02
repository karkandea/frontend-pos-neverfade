import { useEffect, useRef, useState } from "react";
import api, { formatApiError } from "../../lib/api";
import { getActiveOutletId } from "../../lib/outlet";

type Shift = { id: string; cashierId: string; openingCash: number; closedAt: string | null; closedByUserId: string | null;
  expectedCash: number | null; actualCash: number | null; difference: number | null; closeReason: string | null; createdAt: string };
type Movement = { id: string; kind: string; amount: number; reason: string; createdAt: string };
type Summary = { shift: Shift; cashSales: number; cashIn: number; cashOut: number; refunds: number; expectedCash: number; movements: Movement[] };
type Current = { enabled: boolean; outletId: string; cashierId: string; current: Summary | null };
type Request = { path: string; body: Record<string, unknown> };
const money = (amount: number) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 2 }).format(amount);
const labels: Record<string, string> = { sale: "Penjualan tunai", cash_in: "Kas masuk", cash_out: "Kas keluar", refund: "Refund tunai" };

export default function RegisterShiftPanel({ refreshKey, userId, tenantId, role }: { refreshKey: string; userId: string; tenantId: string; role: string }) {
  return <ShiftView key={tenantId + ":" + userId + ":" + getActiveOutletId()} refreshKey={refreshKey} role={role} tenantId={tenantId}/>;
}
function ShiftView({ refreshKey, role, tenantId }: { refreshKey: string; role: string; tenantId: string }) {
  const [state, setState] = useState<Current | null>(null);
  const [history, setHistory] = useState<Shift[]>([]);
  const [detail, setDetail] = useState<Summary | null>(null);
  const [opening, setOpening] = useState("");
  const [kind, setKind] = useState("cash_in");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [returnId, setReturnId] = useState("");
  const [actual, setActual] = useState("");
  const [closeReason, setCloseReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Request | null>(null);
  const lock = useRef(false);
  const alive = useRef(true);
  const selected = state?.outletId ?? getActiveOutletId();
  const storageKey = state ? "nfpos:register-shift:" + tenantId + ":" + state.cashierId + ":" + state.outletId : "";
  const headers = selected ? { headers: { "X-Outlet-Id": selected } } : {};
  const current = state?.current;
  useEffect(() => {
    alive.current = true;
    const c = new AbortController();
    api.get<Current>("/api/register-shifts/current", { signal: c.signal }).then(async ({ data }) => {
      if (c.signal.aborted) return;
      setState(data);
      const key = "nfpos:register-shift:" + tenantId + ":" + data.cashierId + ":" + data.outletId;
      try { const saved = sessionStorage.getItem(key); setPending(saved ? JSON.parse(saved) as Request : null); } catch { /* no recovery payload */ }
      if (data.enabled || data.current || role === "owner" || role === "admin") {
        const h = await api.get<Shift[]>("/api/register-shifts", { headers: { "X-Outlet-Id": data.outletId }, signal: c.signal });
        if (!c.signal.aborted) setHistory(h.data);
      }
    }).catch(e => { if (!c.signal.aborted) setError(formatApiError(e, "Status shift belum dapat dimuat.")); });
    return () => { c.abort(); alive.current = false; };
  }, [refreshKey, role, tenantId]);

  async function reload() {
    const { data } = await api.get<Current>("/api/register-shifts/current", headers);
    const h = await api.get<Shift[]>("/api/register-shifts", { headers: { "X-Outlet-Id": data.outletId } });
    if (alive.current) { setState(data); setHistory(h.data); }
  }
  function valid(value: string, positive = false) {
    return value.trim() !== "" && Number.isFinite(Number(value)) &&
      Number(value) >= (positive ? 0.01 : 0) && Number(value) <= 1000000000000;
  }
  async function submit(request: Request) {
    if (!state || lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(request));
      setPending(request);
      const { data } = await api.post<Summary>(request.path, request.body, headers);
      sessionStorage.removeItem(storageKey);
      if (alive.current) {
        setPending(null); setDetail(data.shift.closedAt ? data : null);
        setOpening(""); setAmount(""); setReason(""); setReturnId(""); setActual(""); setCloseReason("");
        await reload();
      }
    } catch(e) {
      if (alive.current) setError(formatApiError(e) + " Muat ulang / ulangi permintaan yang sama bila status belum pasti.");
    } finally { lock.current = false; if (alive.current) setBusy(false); }
  }
  if (!state || (!state.enabled && !current && !history.length && !pending)) return null;
  const delta = current && valid(actual) ? Number(actual) - current.expectedCash : null;
  return <div className="table-card" style={{padding:16, marginBottom:16}}>
    <div className="card-header"><h3>Shift kasir</h3>
      <button className="btn-secondary" disabled={busy} onClick={() => void reload().catch(e => setError(formatApiError(e)))}>Muat ulang</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {pending ? <div><p>Permintaan belum terkonfirmasi. Ulangi data yang sama untuk mencegah duplikasi.</p>
      <button className="btn-primary" disabled={busy} onClick={() => void submit(pending)}>Ulangi permintaan</button>
      <button className="btn-secondary" disabled={busy} onClick={() => {
        if (window.confirm("Pastikan status transaksi di riwayat sudah diperiksa. Buang data retry lokal?")) {
          sessionStorage.removeItem(storageKey); setPending(null); void reload().catch(e => setError(formatApiError(e)));
        }
      }}>Buang retry setelah verifikasi</button>
    </div> : !current ? state.enabled && <fieldset disabled={busy}>
      <legend>Buka shift sebelum transaksi tunai</legend>
      <div className="form-group"><label>Modal awal<input type="number" min={0} step=".01" value={opening} onChange={e => setOpening(e.target.value)}/></label></div>
      <button className="btn-primary" disabled={!valid(opening)} onClick={() => void submit({ path: "/api/register-shifts", body: { requestId: crypto.randomUUID(), outletId: state.outletId, openingCash: Number(opening) } })}>Buka shift</button>
    </fieldset> : <div>
      <p><strong>Shift aktif</strong> · Modal awal {money(current.shift.openingCash)}</p>
      <p>Penjualan tunai {money(current.cashSales)} · Kas masuk {money(current.cashIn)} · Kas keluar {money(current.cashOut)} · Refund {money(current.refunds)}</p>
      <p><strong>Kas ekspektasi: {money(current.expectedCash)}</strong></p>
      <details><summary>Catat kas masuk / keluar / refund tunai</summary>
        <fieldset disabled={busy}>
          <div className="form-group"><label>Jenis<select value={kind} onChange={e => setKind(e.target.value)}><option value="cash_in">Kas masuk</option><option value="cash_out">Kas keluar</option><option value="refund">Refund tunai dibayarkan</option></select></label></div>
          {kind === "refund" && <div className="form-group"><label>ID retur tunai (dari riwayat retur)<input value={returnId} onChange={e => setReturnId(e.target.value)}/></label><p>Catat hanya refund yang benar-benar dibayar secara fisik.</p></div>}
          <div className="form-group"><label>Nominal<input type="number" min=".01" step=".01" value={amount} onChange={e => setAmount(e.target.value)}/></label></div>
          <div className="form-group"><label>Alasan<textarea maxLength={200} value={reason} onChange={e => setReason(e.target.value)}/></label></div>
          <button className="btn-secondary" disabled={!valid(amount,true) || !reason.trim() || kind === "refund" && !returnId.trim()} onClick={() => void submit({path: "/api/register-shifts/" + current.shift.id + "/movements",body: { requestId: crypto.randomUUID(), kind, amount: Number(amount), reason: reason.trim(), retailReturnId: kind === "refund" ? returnId.trim() : null }})}>Simpan mutasi kas</button>
        </fieldset>
      </details>
      <details><summary>Tutup shift</summary>
        <fieldset disabled={busy}>
          <div className="form-group"><label>Kas aktual<input type="number" min={0} step=".01" value={actual} onChange={e => setActual(e.target.value)}/></label></div>
          {delta !== null && <p>Selisih (sementara): {money(delta)}</p>}
          <div className="form-group"><label>Alasan selisih<textarea maxLength={200} value={closeReason} onChange={e => setCloseReason(e.target.value)}/></label></div>
          <button className="btn-primary" disabled={!valid(actual) || delta !== 0 && !closeReason.trim()} onClick={() => void submit({path: "/api/register-shifts/" + current.shift.id + "/close",body: { actualCash: Number(actual), expectedCash: current.expectedCash, reason: closeReason.trim() || null }})}>Tutup shift</button>
        </fieldset>
      </details>
    </div>}
    {history.length > 0 && <details><summary>Riwayat shift outlet</summary><div style={{overflowX:"auto"}}><table className="data-table"><thead><tr><th>Waktu buka</th><th>Status</th><th>Selisih</th><th>Aksi</th></tr></thead><tbody>{history.map(s => <tr key={s.id}><td>{new Date(s.createdAt).toLocaleString("id-ID")}</td><td>{s.closedAt ? "Ditutup" : "Aktif"}</td><td>{s.difference === null ? "—" : money(s.difference)}</td><td><button className="btn-secondary" onClick={() => void api.get<Summary>("/api/register-shifts/"+s.id,headers).then(r => setDetail(r.data)).catch(e => setError(formatApiError(e)))}>Detail</button></td></tr>)}</tbody></table></div></details>}
    {detail && <div><h4>Ringkasan shift {detail.shift.id}</h4><p>Kasir: {detail.shift.cashierId}</p>
      <p>Modal {money(detail.shift.openingCash)} · Tunai {money(detail.cashSales)} · Masuk {money(detail.cashIn)} · Keluar {money(detail.cashOut)} · Refund {money(detail.refunds)}</p>
      <p>Ekspektasi {money(detail.expectedCash)} · Aktual {detail.shift.actualCash === null ? "—" : money(detail.shift.actualCash)} · Selisih {detail.shift.difference === null ? "—" : money(detail.shift.difference)}</p>
      {detail.shift.closeReason && <p>Alasan: {detail.shift.closeReason}</p>}
      {detail.shift.closedByUserId && detail.shift.closedByUserId !== detail.shift.cashierId &&
        <p role="status">Shift dipulihkan oleh owner · {detail.shift.closedByUserId}</p>}
      {role === "owner" && !detail.shift.closedAt && detail.shift.cashierId !== state.cashierId && !pending &&
        <RecoverShiftForm key={detail.shift.id + ":" + detail.expectedCash} detail={detail} busy={busy}
          submit={request => void submit(request)}/>}

      {detail.movements.map(m => <p key={m.id}>{labels[m.kind] ?? m.kind}: {money(m.amount)} — {m.reason}</p>)}
      <button className="btn-secondary" onClick={() => setDetail(null)}>Tutup detail</button>
    </div>}
  </div>;
}

function RecoverShiftForm({ detail, busy, submit }: { detail: Summary; busy: boolean; submit: (request: Request) => void }) {
  const [actual, setActual] = useState("");
  const [reason, setReason] = useState("");
  const numeric = Number(actual);
  const valid = actual.trim() !== "" && Number.isFinite(numeric) && numeric >= 0 &&
    numeric <= 1000000000000 && /^\d+(\.\d{1,2})?$/.test(actual.trim());
  return <details>
    <summary>Pemulihan shift oleh owner</summary>
    <fieldset disabled={busy}>
      <p>Gunakan hanya jika kasir tidak dapat menutup shift. Hitung uang fisik terlebih dahulu.
        Transaksi yang belum terkonfirmasi harus diselesaikan sebelum shift dapat ditutup.</p>
      <p>Kas ekspektasi: <strong>{money(detail.expectedCash)}</strong></p>
      <div className="form-group"><label>Kas aktual<input type="number" min={0} step=".01"
        value={actual} onChange={e => setActual(e.target.value)}/></label></div>
      {valid && <p>Selisih: {money(numeric - detail.expectedCash)}</p>}
      <div className="form-group"><label>Alasan pemulihan<textarea maxLength={200}
        value={reason} onChange={e => setReason(e.target.value)}/></label></div>
      <button type="button" className="btn-primary" disabled={!valid || !reason.trim()} onClick={() => {
        if (window.confirm("Tutup shift kasir ini? Ringkasan kas akan dikunci permanen.")) {
          submit({path: "/api/register-shifts/" + detail.shift.id + "/recover-close",
            body: {actualCash: numeric, expectedCash: detail.expectedCash, reason: reason.trim()}});
        }
      }}>Tutup shift sebagai owner</button>
    </fieldset>
  </details>;
}
