import {useRef,useState} from "react";
import api from "../../lib/api";
import {getApiError} from "../../lib/apiError";
import type {LaundryWorkOrder,LaundryDeposit} from "../../types/laundry";
type Status={enabled:boolean;deposit:LaundryDeposit|null;outstandingBalance:number};
const money=(n:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:2}).format(n);
export default function LaundryDepositPanel({order,outletId,actorId,isAdmin,onUpdate,busy}:{
  order:LaundryWorkOrder;outletId:string;actorId:string;isAdmin:boolean;onUpdate:()=>Promise<void>;busy:boolean;
}){
  const [data,setData]=useState<Status|null>(null);
  const [amount,setAmount]=useState("");
  const [reason,setReason]=useState("");
  const [verified,setVerified]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const lock=useRef(false);
  const path="/api/laundry/work-orders/"+order.id+"/deposit";
  const config={headers:{"X-Outlet-Id":outletId}};
  const deposit=data?data.deposit:order.deposit;
  async function refresh(){
    if(!outletId)return;
    try{setData((await api.get<Status>(path,config)).data);setVerified(false);}
    catch(e){setData(null);setError(getApiError(e).message);}
  }
  async function submit(action:string,payload:unknown){
    if(lock.current||busy||!outletId)return;
    lock.current=true;setSaving(true);setError("");
    try{await api.post(path+"/"+action,payload,config);}
    catch(e){setError(getApiError(e).message+" Periksa status sebelum menerima uang lagi.");}
    finally{await refresh();await onUpdate();setSaving(false);lock.current=false;}
  }
  const amountValue=Number(amount);
  const valid=amount.trim()!==""&&/^\d+(\.\d{1,2})?$/.test(amount)&&Number.isFinite(amountValue)&&amountValue>0&&amountValue<order.total;
  const active=["received","in_progress"].includes(order.status)&&order.paymentStatus==="unpaid"&&!!order.servicePlan;
  if(!deposit&&!active)return null;
  return <details className="form-group">
    <summary>DP & saldo tagihan</summary>
    <p>Tagihan: {money(order.total)} · DP diterima: {money(deposit?.confirmedAt?deposit.amount:0)}</p>
    <p>Sisa tagihan: <strong>{money(data?.outstandingBalance??order.outstandingBalance??order.total)}</strong></p>
    {error&&<p role="alert">{error}</p>}
    {deposit?.confirmedAt?<p role="status">DP tercatat di kas shift. Pelunasan khusus belum tersedia pada kandidat ini.</p>:
      deposit?<fieldset disabled={saving||busy}>
        <p role="status">DP disiapkan · {money(deposit.amount)}. Jangan terima uang lagi jika sudah diterima.</p>
        {deposit.actorId===actorId?<><label><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/> Uang DP telah diterima dan diperiksa.</label>
          <button type="button" className="btn-primary" disabled={!verified} onClick={()=>void submit("confirm",{requestId:deposit.requestId,cashReceived:true})}>Catat DP</button></>:<p>Hubungi kasir asal untuk penyelesaian.</p>}
        {isAdmin&&<details><summary>Batalkan percobaan setelah rekonsiliasi</summary>
          <p>Hanya jika uang belum diterima atau telah dikembalikan secara fisik.</p>
          <textarea aria-label="Alasan pembatalan" maxLength={200} value={reason} onChange={e=>setReason(e.target.value)}/>
          <button type="button" className="btn-secondary" disabled={reason.trim().length<3} onClick={()=>void submit("abandon",{requestId:deposit.requestId,cashReceived:false,reason:reason.trim()})}>Batalkan percobaan</button>
        </details>}
      </fieldset>:active&&data?.enabled?<fieldset disabled={saving||busy}>
        <label>Nominal DP<input type="number" min=".01" max={order.total} step=".01" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
        <button type="button" className="btn-primary" disabled={!valid} onClick={()=>void submit("prepare",{requestId:crypto.randomUUID(),amount:amountValue})}>Siapkan DP sebelum menerima uang</button>
      </fieldset>:<p>DP belum tersedia. Jangan terima uang sebelum fitur pelunasan diaktifkan.</p>}
    <button type="button" className="btn-secondary" disabled={saving||busy||!outletId} onClick={()=>void refresh()}>Periksa status DP</button>
  </details>;
}
