import {useEffect,useRef,useState} from "react";
import api from "../../lib/api";
import {formatApiError} from "../../lib/api";
import {getActiveOutletId} from "../../lib/outlet";

type Attempt={requestId:string;actorId:string;shiftId:string;amount:number;reason:string;state:string};
type RefundStatus={amount:number;canRefund:boolean;attempt:Attempt|null;refund:{returnNumber:string;refundAmount:number;reason:string}|null};
const money=(n:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:2}).format(n);

export default function RestaurantRefundPanel({transactionId,actorId}:{transactionId:string;actorId:string}){
  const [data,setData]=useState<RefundStatus|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [reason,setReason]=useState("");
  const [resolution,setResolution]=useState("");
  const [confirmed,setConfirmed]=useState(false);
  const lock=useRef(false);
  const path="/api/restaurant/refunds/"+transactionId;
  const [outletId]=useState(getActiveOutletId);
  const config={headers:outletId?{"X-Outlet-Id":outletId}:{}};
  async function refresh(){
    setData(null);setConfirmed(false);
    try{setData((await api.get<RefundStatus>(path,config)).data);}
    catch(e){setError(formatApiError(e));}
  }
  useEffect(()=>{
    const c=new AbortController();
    api.get<RefundStatus>(path,{headers:outletId?{"X-Outlet-Id":outletId}:{},signal:c.signal})
      .then(r=>{if(!c.signal.aborted)setData(r.data);})
      .catch(e=>{if(!c.signal.aborted)setError(formatApiError(e));});
    return ()=>c.abort();
  },[path,outletId]);
  async function submit(suffix:string,payload:unknown){
    if(lock.current)return;
    lock.current=true;setBusy(true);setError("");
    try{await api.post(path+suffix,payload,config);}
    catch(e){setError(formatApiError(e)+" Jangan menyerahkan uang lagi sebelum status diverifikasi.");}
    finally{await refresh();setBusy(false);lock.current=false;}
  }
  return <section className="form-group" style={{marginTop:16}}>
    <h3>Refund restoran</h3>
    {error&&<p role="alert">{error}</p>}
    {!data?<p>Periksa status sebelum menyerahkan uang.</p>:data.refund?
      <div role="status"><strong>Refund tercatat · {money(data.refund.refundAmount)}</strong>
      <p>{data.refund.returnNumber} · {data.refund.reason}</p></div>:
      data.attempt?<fieldset disabled={busy}>
        <p role="status">Refund disiapkan · {money(data.attempt.amount)}. Stok tidak dikembalikan dan meja tidak dibuka ulang.</p>
        <p>Pastikan kas fisik; jangan menyerahkan uang dua kali.</p>
        {data.attempt.actorId===actorId?<><label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Uang telah dikembalikan secara fisik.</label>
          <button className="btn btn-primary" type="button" disabled={!confirmed} onClick={()=>void submit("",{requestId:data.attempt!.requestId,amount:data.attempt!.amount,reason:data.attempt!.reason,cashReturned:true})}>Catat refund</button></>:<p>Refund disiapkan oleh pengguna lain. Rekonsiliasi dengan pengguna asal.</p>}
        <details><summary>Batalkan persiapan</summary><p>Hanya jika uang belum diserahkan atau sudah diterima kembali.</p>
          <textarea aria-label="Alasan rekonsiliasi" maxLength={200} value={resolution} onChange={e=>setResolution(e.target.value)}/>
          <button type="button" className="btn btn-secondary" disabled={resolution.trim().length<3} onClick={()=>void submit("/abandon",{requestId:data.attempt!.requestId,reason:resolution.trim()})}>Batalkan dengan audit</button>
        </details>
      </fieldset>:data.canRefund?<fieldset disabled={busy}>
        <p>Refund penuh: <strong>{money(data.amount)}</strong>. Siapkan sebelum mengembalikan uang. Tidak ada restock otomatis.</p>
        <label>Alasan refund<textarea maxLength={200} value={reason} onChange={e=>setReason(e.target.value)}/></label>
        <button className="btn btn-primary" type="button" disabled={reason.trim().length<3} onClick={()=>void submit("/prepare",{requestId:crypto.randomUUID(),amount:data.amount,reason:reason.trim(),cashReturned:false})}>Siapkan refund</button>
      </fieldset>:<p>Refund tidak tersedia. Pesanan harus selesai, tunai, tanpa poin atau retur sebelumnya, dan shift aktif memiliki kas cukup.</p>}
    <button type="button" className="btn btn-secondary" disabled={busy} onClick={()=>void refresh()}>Periksa status refund</button>
  </section>;
}
