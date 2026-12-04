import {useRef,useState} from "react";
import api from "../../lib/api";
import {getApiError} from "../../lib/apiError";
import type {LaundryQualityCheck} from "../../types/laundry";

type QualityOrder={id:string;status:string;requiresQualityCheck?:boolean;qualityCheck?:LaundryQualityCheck|null};
export default function LaundryQualityPanel({order,endpoint,outletId,onUpdate,busy=false}:{
  order:QualityOrder;endpoint:string;outletId:string;onUpdate:()=>Promise<void>;busy?:boolean;
}){
  const [result,setResult]=useState<"passed"|"failed"|null>(null);
  const [reason,setReason]=useState("");
  const [verified,setVerified]=useState(false);
  const [error,setError]=useState("");
  const [saving,setSaving]=useState(false);
  const lock=useRef(false);
  const attempt=useRef<{requestId:string;fingerprint:string}|null>(null);
  const revision=order.qualityCheck?.revision??0;
  async function submit(){
    if(!result||lock.current||busy||!outletId||order.status!=="in_progress"||
      (result==="failed"&&reason.trim().length<3)||(result==="passed"&&!verified))return;
    const fingerprint=JSON.stringify({revision,result,reason:reason.trim()});
    if(attempt.current?.fingerprint!==fingerprint)attempt.current={requestId:crypto.randomUUID(),fingerprint};
    lock.current=true;setSaving(true);setError("");
    try{
      await api.post(endpoint+"/"+order.id+"/status",{status:result==="passed"?"ready":"in_progress",
        quality:{requestId:attempt.current.requestId,expectedRevision:revision,result,reason:reason.trim()}},
        {headers:{"X-Outlet-Id":outletId}});
      attempt.current=null;setResult(null);setReason("");setVerified(false);
      await onUpdate();
    }catch(e){setError(getApiError(e).message+" Periksa hasil QC terbaru sebelum mengulang.");}
    finally{lock.current=false;setSaving(false);}
  }
  return <section className="form-group">
    {order.qualityCheck&&<div role="status">
      <strong>{order.qualityCheck.result==="passed"?"QC lolos":"QC gagal · perlu pengerjaan ulang"}</strong>
      <p>Pemeriksaan {revision} · {order.qualityCheck.checkedBy} · {new Date(order.qualityCheck.checkedAt).toLocaleString("id-ID")}</p>
      {order.qualityCheck.reason&&<p>{order.qualityCheck.reason}</p>}
    </div>}
    {error&&<p role="alert">{error}</p>}
    {order.status==="in_progress"&&<fieldset disabled={busy||saving||!outletId}>
      <legend>Quality Control</legend>
      <button type="button" className="btn-secondary" aria-pressed={result==="passed"} onClick={()=>{setResult("passed");setVerified(false);setReason("");}}>QC lolos</button>
      <button type="button" className="btn-secondary" aria-pressed={result==="failed"} onClick={()=>{setResult("failed");setReason("");setVerified(false);}}>QC gagal</button>
      {result&&<>
        <label>{result==="failed"?"Alasan gagal / instruksi ulang":"Catatan QC (opsional)"}
          <textarea maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/>
        </label>
        {result==="passed"&&<label><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/> Kondisi, jumlah, kebersihan dan identitas tas sudah diperiksa.</label>}
        <button className="btn-primary" type="button" disabled={result==="failed"?reason.trim().length<3:!verified} onClick={()=>void submit()}>{result==="passed"?"Konfirmasi siap ambil":"Kembalikan ke proses"}</button>
        <button className="btn-secondary" type="button" onClick={()=>setResult(null)}>Batal</button>
      </>}
      {error&&<button className="btn-secondary" type="button" onClick={()=>void onUpdate()}>Muat ulang status</button>}
    </fieldset>}
  </section>;
}
