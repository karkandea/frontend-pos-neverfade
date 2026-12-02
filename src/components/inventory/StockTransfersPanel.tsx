import { useEffect, useRef, useState } from "react";
import api, { formatApiError } from "../../lib/api";
import { getActiveOutletId, OUTLET_CHANGED_EVENT, type Outlet } from "../../lib/outlet";

type Product = { id: string; nama: string; active?: boolean; tracksStock?: boolean };
type Sku = { productVariantId: string | null; sku: string; label: string; stok: number };
type Line = { id: string; sku: string; label: string; sentQuantity: number; receivedQuantity: number | null };
type Transfer = { id: string; requestId: string; sourceOutletId: string; destinationOutletId: string;
  status: string; reason: string; discrepancyReason: string | null; lines: Line[] };
type SendDraft = { requestId: string; sourceOutletId: string; destinationOutletId: string; reason: string;
  lines: { productId: string; productVariantId: string | null; quantity: number }[] };
type ReceiptDraft = { id: string; outletId: string; discrepancyReason: string | null;
  lines: { lineId: string; quantity: number }[] };
type Capability = { enabled: boolean; outletId: string };
type Resolution = { lineId: string; recoveredQuantity: number; lostQuantity: number; reason: string; resolvedBy: string; resolvedAt: string };
type Reconciliation = { canReconcile: boolean; resolutions: Resolution[] };


const stateLabel: Record<string, string> = {
  in_transit: "Dalam perjalanan", received: "Diterima", received_with_discrepancy: "Diterima dengan selisih",
};
const headers = (outletId: string) => ({ headers: { "X-Outlet-Id": outletId } });

export default function StockTransfersPanel({ products, onChanged }: { products: Product[]; onChanged: () => void }) {
  const [selectedOutlet, setSelectedOutlet] = useState(getActiveOutletId);
  useEffect(() => {
    const changed = () => setSelectedOutlet(getActiveOutletId());
    window.addEventListener(OUTLET_CHANGED_EVENT, changed);
    return () => window.removeEventListener(OUTLET_CHANGED_EVENT, changed);
  }, []);
  return <OutletTransferPanel key={selectedOutlet} selectedOutlet={selectedOutlet} products={products} onChanged={onChanged}/>;
}

function OutletTransferPanel({ selectedOutlet, products, onChanged }: { selectedOutlet: string; products: Product[]; onChanged: () => void }) {
  const [cap, setCap] = useState<Capability | null>(null);
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [destination, setDestination] = useState("");
  const [product, setProduct] = useState("");
  const [skus, setSkus] = useState<Sku[]>([]);
  const [sku, setSku] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<Transfer | null>(null);
  const [reconciling, setReconciling] = useState<Transfer | null>(null);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [discrepancyReason, setDiscrepancyReason] = useState("");
  const [pendingSend, setPendingSend] = useState<SendDraft | null>(null);
  const [pendingReceipt, setPendingReceipt] = useState<ReceiptDraft | null>(null);
  const lock = useRef(false);
  const alive = useRef(true);
  const active = cap?.outletId || selectedOutlet;
  const pendingKey = "nfpos:pending-stock-transfer:" + active;
  const chosen = skus.find(x => (x.productVariantId ?? "base") === sku);
  useEffect(() => {
    alive.current = true;
    const c = new AbortController();
    api.get<Capability>("/api/stock-transfers/capability", { signal: c.signal })
      .then(async ({data}) => {
        if (c.signal.aborted) return;
        setCap(data);
        try {
          const saved = sessionStorage.getItem("nfpos:pending-stock-transfer:" + data.outletId);
          if (saved) setPendingSend(JSON.parse(saved) as SendDraft);
        } catch { /* Recovery remains available from the server list. */ }
        const [o, t] = await Promise.all([
          api.get<Outlet[]>("/api/outlets", { signal: c.signal }),
          api.get<Transfer[]>("/api/stock-transfers", { ...headers(data.outletId), signal: c.signal }),
        ]);
        if (!c.signal.aborted) { setOutlets(o.data); setTransfers(t.data); }
      }).catch(e => {
        if (!c.signal.aborted && alive.current) setError(formatApiError(e, "Transfer belum dapat dimuat."));
      });
    return () => { alive.current = false; c.abort(); };
  }, [selectedOutlet]);

  useEffect(() => {
    if (!product || !cap) return;
    const c = new AbortController();
    api.get<Sku[]>("/api/stock-history/skus", { ...headers(cap.outletId), params: { produkId: product }, signal: c.signal })
      .then(({ data }) => {
        if (!c.signal.aborted) {
          setSkus(data);
          if (data.length === 1) setSku(data[0].productVariantId ?? "base");
        }
      }).catch(e => { if (!c.signal.aborted) setError(formatApiError(e)); });
    return () => c.abort();
  }, [product, cap]);

  async function refresh(outletId: string) {
    const { data } = await api.get<Transfer[]>("/api/stock-transfers", headers(outletId));
    if (alive.current) { setTransfers(data); onChanged(); }
  }
  async function send() {
    if (lock.current || !cap) return;
    const n = Number(quantity);
    if (!pendingSend && (!cap.enabled || !destination || !chosen || !reason.trim() ||
        !Number.isInteger(n) || n < 1 || n > chosen.stok)) return;
    const payload = pendingSend ?? {
      requestId: crypto.randomUUID(), sourceOutletId: cap.outletId, destinationOutletId: destination,
      reason: reason.trim(), lines: [{ productId: product, productVariantId: chosen!.productVariantId, quantity: n }]
    };
    if (payload.sourceOutletId !== cap.outletId) return;
    lock.current = true; setBusy(true); setError(""); setPendingSend(payload);
    try {
      sessionStorage.setItem(pendingKey, JSON.stringify(payload));
      await api.post("/api/stock-transfers", payload, headers(payload.sourceOutletId));
      sessionStorage.removeItem(pendingKey);
      if (alive.current) {
        setPendingSend(null); setProduct(""); setSkus([]); setSku(""); setQuantity("1"); setReason("");
        await refresh(payload.sourceOutletId);
      }
    } catch(e) {
      if (alive.current) setError(formatApiError(e) + " Cek status / ulangi permintaan yang sama, jangan kirim transfer baru.");
    } finally { lock.current = false; if (alive.current) setBusy(false); }
  }
  function startReceive(t: Transfer) {
    setReceipt(t); setCounts(Object.fromEntries(t.lines.map(x => [x.id, String(x.sentQuantity)])));
    setDiscrepancyReason(""); setError(""); setPendingReceipt(null);
  }
  const validReceipt = receipt?.lines.every(x => counts[x.id]?.trim() !== "" &&
    Number.isInteger(Number(counts[x.id])) && Number(counts[x.id]) >= 0 && Number(counts[x.id]) <= x.sentQuantity);
  const hasDiscrepancy = receipt?.lines.some(x => Number(counts[x.id]) !== x.sentQuantity);
  async function receive() {
    if (lock.current || !receipt || (!pendingReceipt && (!validReceipt || (hasDiscrepancy && !discrepancyReason.trim())))) return;
    const payload = pendingReceipt ?? { id: receipt.id, outletId: active,
      discrepancyReason: hasDiscrepancy ? discrepancyReason.trim() : null,
      lines: receipt.lines.map(x => ({ lineId: x.id, quantity: Number(counts[x.id]) })) };
    if (payload.outletId !== active) return;
    lock.current = true; setBusy(true); setError(""); setPendingReceipt(payload);
    try {
      await api.post("/api/stock-transfers/" + payload.id + "/receive",
        { discrepancyReason: payload.discrepancyReason, lines: payload.lines }, headers(payload.outletId));
      if (alive.current) { setPendingReceipt(null); setReceipt(null); await refresh(payload.outletId); }
    } catch(e) { if (alive.current) setError(formatApiError(e) + " Periksa kembali status penerimaan sebelum mengulang."); }
    finally { lock.current = false; if (alive.current) setBusy(false); }
  }

  if (!cap) return null;
  const outletName = (id: string) => outlets.find(x => x.id === id)?.name ?? id;
  return <div className="table-card mt-4" style={{ padding: 16 }}>
    <div className="card-header"><h3>Transfer antar-outlet</h3>
      <button className="btn-secondary" disabled={busy} onClick={() => void refresh(active).catch(e => setError(formatApiError(e)))}>Muat ulang</button>
    </div>
    <p>Outlet aktif: {outletName(active)}. Stok transit belum siap dijual di tujuan.</p>
    {!cap.enabled && <p>Pengiriman baru menunggu verifikasi alokasi stok owner.</p>}
    {pendingSend ? <div>
      <p role="status">Transfer belum terkonfirmasi ke {outletName(pendingSend.destinationOutletId)}. Referensi: {pendingSend.requestId}</p>
      <button className="btn-primary" disabled={busy} onClick={() => void send()}>Cek / ulangi permintaan</button>
      {transfers.some(x => x.requestId === pendingSend.requestId) && <button className="btn-secondary" onClick={() => {
        sessionStorage.removeItem(pendingKey); setPendingSend(null);
      }}>Sudah tercatat — tutup</button>}
    </div> : cap.enabled && <fieldset disabled={busy || !!receipt}>
      <legend>Kirim barang</legend>
      <div className="form-group"><label>Outlet tujuan<select value={destination} onChange={e => setDestination(e.target.value)}>
        <option value="">Pilih outlet</option>{outlets.filter(x => x.active && x.id !== active).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select></label></div>
      <div className="form-group"><label>Produk<select value={product} onChange={e => { setProduct(e.target.value); setSku(""); setSkus([]); }}>
        <option value="">Pilih produk</option>{products.filter(x => x.active !== false && x.tracksStock !== false).map(x => <option key={x.id} value={x.id}>{x.nama}</option>)}
      </select></label></div>
      <div className="form-group"><label>SKU<select value={sku} onChange={e => setSku(e.target.value)}>
        <option value="">Pilih SKU</option>{skus.map(x => <option key={x.productVariantId ?? "base"} value={x.productVariantId ?? "base"}>{x.sku} — {x.label} ({x.stok} tersedia)</option>)}
      </select></label></div>
      <div className="form-group"><label>Jumlah kirim<input type="number" min={1} max={chosen?.stok} step={1} value={quantity} onChange={e => setQuantity(e.target.value)}/></label></div>
      <div className="form-group"><label>Alasan<textarea value={reason} maxLength={200} onChange={e => setReason(e.target.value)}/></label></div>
      <button className="btn-primary" disabled={!destination || !chosen || !reason.trim() || !Number.isInteger(Number(quantity)) || Number(quantity) < 1 || Number(quantity) > chosen.stok} onClick={() => void send()}>Kirim stok</button>
    </fieldset>}
    {error && <p role="alert">{error}</p>}
    <div style={{overflowX:"auto"}}><table className="data-table"><thead><tr><th>Asal → tujuan</th><th>SKU</th><th>Status</th><th>Aksi</th></tr></thead>
      <tbody>{transfers.map(t => <tr key={t.id}>
        <td>{outletName(t.sourceOutletId)} → {outletName(t.destinationOutletId)}<br/>{t.reason}</td>
        <td>{t.lines.map(l => <div key={l.id}>{l.sku}: {l.sentQuantity} dikirim / {l.receivedQuantity ?? "—"} diterima</div>)}</td>
        <td>{stateLabel[t.status] ?? t.status}{t.discrepancyReason && <p>{t.discrepancyReason}</p>}</td>
        <td>{t.destinationOutletId === active && t.status === "in_transit" && <button className="btn-secondary" disabled={busy || !!pendingReceipt} onClick={() => startReceive(t)}>Terima</button>}
        {t.status === "received_with_discrepancy" && <button className="btn-secondary" disabled={busy || !!receipt || !!pendingSend}
          onClick={() => setReconciling(t)}>Rekonsiliasi selisih</button>}</td>
      </tr>)}</tbody></table></div>
    {!transfers.length && <p>Belum ada transfer.</p>}
    {reconciling && <ReconciliationPanel key={reconciling.id} transfer={reconciling} outletId={active}
      onChanged={() => void refresh(active).catch(e => setError(formatApiError(e)))}
      onClose={() => setReconciling(null)}/>}

    {receipt && <fieldset disabled={busy}><legend>Konfirmasi penerimaan</legend>
      <p>{outletName(receipt.sourceOutletId)} → {outletName(receipt.destinationOutletId)}</p>
      {receipt.lines.map(x => <div className="form-group" key={x.id}>
        <label>{x.sku} — dikirim {x.sentQuantity}<input type="number" min={0} max={x.sentQuantity} step={1} disabled={!!pendingReceipt}
          value={counts[x.id] ?? ""} onChange={e => setCounts(old => ({ ...old, [x.id]: e.target.value }))}/></label>
      </div>)}
      {hasDiscrepancy && <div className="form-group"><label>Alasan selisih<textarea maxLength={200} disabled={!!pendingReceipt} value={discrepancyReason} onChange={e => setDiscrepancyReason(e.target.value)}/></label></div>}
      <button className="btn-primary" disabled={!pendingReceipt && (!validReceipt || !!hasDiscrepancy && !discrepancyReason.trim())} onClick={() => void receive()}>{pendingReceipt ? "Ulangi konfirmasi" : "Simpan penerimaan"}</button>
      <button className="btn-secondary" disabled={!!pendingReceipt} onClick={() => setReceipt(null)}>Batal</button>
    </fieldset>}
  </div>;
}

function ReconciliationPanel({transfer, outletId, onChanged, onClose}: {
  transfer: Transfer; outletId: string; onChanged: () => void; onClose: () => void;
}) {
  const [data, setData] = useState<Reconciliation | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{lineId: string; recoveredQuantity: number; reason: string} | null>(null);
  const lock = useRef(false);
  const path = "/api/stock-transfers/" + transfer.id + "/reconciliation";
  useEffect(() => {
    const c = new AbortController();
    api.get<Reconciliation>(path, {...headers(outletId), signal: c.signal})
      .then(r => { if (!c.signal.aborted) setData(r.data); })
      .catch(e => { if (!c.signal.aborted) setError(formatApiError(e)); });
    return () => c.abort();
  }, [path, outletId]);
  async function resolve(payload: {lineId: string; recoveredQuantity: number; reason: string}) {
    if (lock.current || !data?.canReconcile) return;
    lock.current = true; setBusy(true); setError(""); setPending(payload);
    try {
      await api.post(path + "/" + payload.lineId, {recoveredQuantity: payload.recoveredQuantity, reason: payload.reason}, headers(outletId));
      const r = await api.get<Reconciliation>(path, headers(outletId));
      setData(r.data); setPending(null); onChanged();
    } catch(e) { setError(formatApiError(e) + " Periksa status atau ulangi keputusan yang sama."); }
    finally { lock.current = false; setBusy(false); }
  }
  async function reload() {
    try {
      const r = await api.get<Reconciliation>(path, headers(outletId));
      setData(r.data);
      if (pending && r.data.resolutions.some(x => x.lineId === pending.lineId)) setPending(null);
      setError("");
    } catch(e) { setError(formatApiError(e)); }
  }
  const shortages = transfer.lines.filter(x => x.receivedQuantity !== null && x.sentQuantity > x.receivedQuantity);
  return <section className="table-card" style={{padding:16, marginTop:12}}>
    <h4>Rekonsiliasi selisih transfer</h4>
    <p>Jumlah penerimaan awal tetap tercatat. Hanya barang susulan yang benar-benar ada di outlet tujuan menambah stok. Sisa selisih dinyatakan hilang; keputusan bersifat final.</p>
    {error && <p role="alert">{error}</p>}
    {!data && !error && <p>Memuat status...</p>}
    {data && shortages.every(l => data.resolutions.some(r => r.lineId === l.id)) && <p role="status">Seluruh selisih sudah direkonsiliasi.</p>}
    {data && !data.canReconcile && <p>Hanya owner pada outlet tujuan dapat membuat keputusan.</p>}
    {data && shortages.map(l => {
      const prior = data.resolutions.find(r => r.lineId === l.id);
      const shortage = l.sentQuantity - (l.receivedQuantity ?? 0);
      return <div key={l.id} style={{marginTop:12}}>
        <strong>{l.sku} · Selisih {shortage}</strong>
        {prior ? <p>Ditemukan {prior.recoveredQuantity} · Hilang {prior.lostQuantity} · {prior.reason} · {new Date(prior.resolvedAt).toLocaleString("id-ID")}</p>
          : data.canReconcile ? <ResolveLineForm shortage={shortage} disabled={busy || !!pending}
              onResolve={(recoveredQuantity, reason) => void resolve({lineId:l.id, recoveredQuantity, reason})}/>
          : <p>Menunggu keputusan owner.</p>}
      </div>;
    })}
    {pending && <button className="btn-primary" disabled={busy} onClick={() => void resolve(pending)}>Ulangi keputusan</button>}
    <button className="btn-secondary" disabled={busy} onClick={() => void reload()}>Muat ulang status</button>
    <button className="btn-secondary" disabled={busy} onClick={onClose}>Tutup detail</button>
  </section>;
}
function ResolveLineForm({shortage, disabled, onResolve}: {
  shortage: number; disabled: boolean; onResolve: (quantity: number, reason: string) => void;
}) {
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const n = Number(quantity);
  const valid = quantity.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= shortage && !!reason.trim();
  return <fieldset disabled={disabled}>
    <div className="form-group"><label>Barang ditemukan di tujuan<input type="number" min={0} max={shortage} step={1}
      value={quantity} onChange={e => setQuantity(e.target.value)}/></label></div>
    {quantity.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= shortage && <p>Barang dinyatakan hilang: {shortage - n}</p>}
    <div className="form-group"><label>Alasan / bukti pemeriksaan<textarea maxLength={200} value={reason}
      onChange={e => setReason(e.target.value)}/></label></div>
    <button type="button" className="btn-primary" disabled={!valid}
      onClick={() => { if (window.confirm("Simpan keputusan final selisih ini?")) onResolve(n, reason.trim()); }}>Selesaikan selisih</button>
  </fieldset>;
}
