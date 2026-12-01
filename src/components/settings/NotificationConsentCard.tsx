import { useEffect, useState } from "react";
import api, { formatApiError } from "../../lib/api";
import { getActiveOutletId, OUTLET_CHANGED_EVENT } from "../../lib/outlet";

type Purpose = { purpose: string; granted: boolean; updatedAt: string | null };
type Consent = { outletId: string; phoneMasked: string | null; contactVersion: string | null; purposes: Purpose[] };
const labels: Record<string, string> = { receipt_v1: "Notifikasi pembayaran", laundry_ready_v1: "Laundry siap diambil" };

export default function NotificationConsentCard({customerId}: {customerId: string}) {
  const [outlet, setOutlet] = useState(getActiveOutletId);
  useEffect(() => {
    const changed = () => setOutlet(getActiveOutletId());
    window.addEventListener(OUTLET_CHANGED_EVENT, changed);
    return () => window.removeEventListener(OUTLET_CHANGED_EVENT, changed);
  }, []);
  return <ConsentView key={customerId + ":" + outlet} customerId={customerId} outlet={outlet}/>;
}

function ConsentView({customerId, outlet}: {customerId: string; outlet: string}) {
  const [data, setData] = useState<Consent | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const path = "/api/customers/" + customerId + "/notification-consent";
  useEffect(() => {
    const controller = new AbortController();
    api.get<Consent>(path, { headers: outlet ? {"X-Outlet-Id": outlet} : {}, signal: controller.signal })
      .then(r => { if (!controller.signal.aborted) setData(r.data); })
      .catch(e => { if (!controller.signal.aborted) setError(formatApiError(e)); });
    return () => controller.abort();
  }, [path, outlet]);
  async function update(purpose: Purpose) {
    if (!data || busy || getActiveOutletId() !== outlet) return;
    const granted = !purpose.granted;
    if (!window.confirm(granted ? "Pelanggan secara eksplisit mengizinkan notifikasi ini ke nomor yang tertera?" :
      "Cabut izin notifikasi ini? Pesan yang sudah disubmit tidak dapat ditarik kembali.")) return;
    setBusy(true); setError("");
    const headers = {"X-Outlet-Id": data.outletId};
    try {
      await api.post(path, {purpose: purpose.purpose, granted, contactVersion: data.contactVersion}, {headers});
      const result = await api.get<Consent>(path, {headers});
      setData(result.data);
    } catch(e) { setError(formatApiError(e)); }
    finally { setBusy(false); }
  }
  return <section className="table-card" style={{padding:16, marginTop:12}}>
    <h4>Izin notifikasi WhatsApp · outlet aktif</h4>
    <p>Hanya untuk tujuan yang disetujui pelanggan, bukan promosi. Perubahan nomor memerlukan izin baru.</p>
    {error && <p role="alert">{error}</p>}
    {data && <>
      <p>Nomor tersimpan: {data.phoneMasked ?? "Belum valid"}</p>
      {data.purposes.map(p => <div key={p.purpose} style={{display:"flex", gap:8, alignItems:"center", marginTop:8}}>
        <span style={{flex:1}}>{labels[p.purpose] ?? p.purpose} — {p.granted ? "Diizinkan" : "Tidak diizinkan"}</span>
        <button type="button" className="btn-secondary" disabled={busy || (!p.granted && !data.phoneMasked)}
          onClick={() => void update(p)}>{p.granted ? "Cabut izin" : "Catat izin"}</button>
      </div>)}
    </>}
  </section>;
}
