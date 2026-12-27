import {useRef,useState} from "react";
import api from "../../lib/api";
import {getApiError} from "../../lib/apiError";
type Summary={paidServices:number;paidRevenue:number;commission:number;missingRate:number};
type Report=Summary&{from:string;to:string;timeZone:string;staff:(Summary&{staffId:string;staffName:string})[]};
const money=(n:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR"}).format(n);
function today(){const p=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());return ["year","month","day"].map(t=>p.find(x=>x.type===t)?.value??"").join("-");}
export default function SalonCommissionPanel({outletId}:{outletId:string}){
  const [from,setFrom]=useState(()=>today().slice(0,8)+"01");
  const [to,setTo]=useState(today);
  const [report,setReport]=useState<Report|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const lock=useRef(false);
  const days=(Date.parse(to)-Date.parse(from))/86400000;
  const valid=!!from&&!!to&&Number.isFinite(days)&&days>=0&&days<=92;
  async function load(){
    if(!valid||lock.current)return;
    lock.current=true;setBusy(true);setError("");setReport(null);
    try{const {data}=await api.get<Report>("/api/salon/commissions",{headers:{"X-Outlet-Id":outletId},params:{from,to}});setReport(data);}
    catch(e){setError(getApiError(e).message);}
    finally{lock.current=false;setBusy(false);}
  }
  return <section className="card" style={{marginTop:16}}>
    <h2>Laporan komisi stylist</h2>
    <p>Periode berdasarkan tanggal pembayaran (WIB). Maksimal 93 hari. Komisi tercatat bukan bukti pembayaran gaji atau komisi kepada stylist.</p>
    <fieldset disabled={busy} style={{border:0,padding:0}}>
      <div className="form-grid-2">
        <label>Dari tanggal<input type="date" value={from} onChange={e=>{setFrom(e.target.value);setReport(null);}}/></label>
        <label>Sampai tanggal<input type="date" value={to} min={from} onChange={e=>{setTo(e.target.value);setReport(null);}}/></label>
      </div>
      <button type="button" className="btn-primary" disabled={!valid} onClick={()=>void load()}>{busy?"Memuat…":"Tampilkan laporan"}</button>
      {!valid&&<p>Pilih rentang 1–93 hari.</p>}
    </fieldset>
    {error&&<p role="alert">{error}</p>}
    {report&&<>
      <p>{report.from} – {report.to} · {report.timeZone}</p>
      <div className="form-grid-2">
        <div><p>Layanan lunas</p><strong>{report.paidServices}</strong></div>
        <div><p>Pendapatan layanan</p><strong>{money(report.paidRevenue)}</strong></div>
        <div><p>Komisi tercatat</p><strong>{money(report.commission)}</strong></div>
        <div><p>Tanpa snapshot tarif</p><strong>{report.missingRate}</strong></div>
      </div>
      {report.missingRate>0&&<p role="status">Sebagian transaksi belum memiliki snapshot tarif. Total komisi hanya mencakup nilai yang tercatat.</p>}
      <p>Penyesuaian refund dan pelunasan komisi kepada stylist belum termasuk dalam laporan ini.</p>
      {!report.staff.length?<p>Tidak ada layanan lunas pada periode ini.</p>:<div style={{overflowX:"auto"}}><table>
        <thead><tr><th>Stylist</th><th>Layanan</th><th>Pendapatan</th><th>Komisi tercatat</th><th>Tanpa tarif</th></tr></thead>
        <tbody>{report.staff.map(x=><tr key={x.staffId}><td>{x.staffName}</td><td>{x.paidServices}</td><td>{money(x.paidRevenue)}</td><td>{money(x.commission)}</td><td>{x.missingRate}</td></tr>)}</tbody>
      </table></div>}
    </>}
  </section>;
}
