import {useRef,useState} from "react";
import api from "../../lib/api";
import {getApiError} from "../../lib/apiError";
import type {LaundryFullPayment,LaundryDeposit,LaundryWorkOrder} from "../../types/laundry";

type PaymentView={fullPayment?:LaundryFullPayment|null;fullPaymentEnabled:boolean;deposit?:LaundryDeposit|null;paymentStatus:string;transactionId?:string|null;outstandingBalance:number};
const money=(n:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:2}).format(n);
export default function LaundryFullPaymentPanel({order,outletId,actorId,isAdmin,onUpdate,busy}:{
  order:LaundryWorkOrder;outletId:string;actorId:string;isAdmin:boolean;onUpdate:()=>Promise<void>;busy:boolean;
}){
  const [data,setData]=useState<PaymentView|null>(null);
  const [cash,setCash]=useState("");
  const [reason,setReason]=useState("");
  const [verified,setVerified]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const lock=useRef(false);
  const attempt=useRef<{requestId:string;cash:number}|null>(null);
  const path="/api/laundry/work-orders/"+order.id+"/deposit";
  const config={headers:{"X-Outlet-Id":outletId}};
  const pending=data?data.fullPayment:order.fullPayment;
  const deposit=data?data.deposit:order.deposit;
  const paymentStatus=data?.paymentStatus??order.paymentStatus;
  const enabled=data?.fullPaymentEnabled??order.fullPaymentEnabled;
  const allowed=!!enabled&&!deposit&&paymentStatus==="unpaid"&&!!order.servicePlan&&
    ["received","in_progress","ready"].includes(order.status);
  const validCash=/^\d+(\.\d{1,2})?$/.test(cash)&&Number.isFinite(Number(cash))&&Number(cash)>=order.total&&Number(cash)<=1000000000000&&order.total>0;
  async function refresh(){
    setVerified(false);
    try{setData((await api.get<PaymentView>(path,config)).data);}
    catch(e){setData(null);setError(getApiError(e).message+" Periksa status server sebelum menerima uang.");}
  }
  async function submit(action:string,payload:unknown){
    if(lock.current||busy||!outletId)return;
    lock.current=true;setSaving(true);setError("");
    try{
      await api.post(path+"/full/"+action,payload,config);
      if(action==="abandon")attempt.current=null;
    }
    catch(e){setError(getApiError(e).message+" Jangan terima uang ulang sebelum rekonsiliasi.");}
    finally{try{await refresh();await onUpdate();}finally{setSaving(false);lock.current=false;}}
  }
  if(!pending&&!allowed)return null;
  return <details className="form-group">
    <summary>Pembayaran tunai penuh</summary>
    <p>Total tagihan: <strong>{money(order.total)}</strong></p>
    {error&&<p role="alert">{error}</p>}
    {pending?.confirmedAt?<p role="status">Lunas · struk {pending.transactionId}. Pengerjaan dan QC tetap mengikuti status pesanan.</p>:
      pending?<fieldset disabled={saving||busy||!data}>
        <p role="status">Pembayaran disiapkan: {money(pending.cash)} · Kembalian {money(pending.cash-order.total)}</p>
        <p>Jangan terima uang dua kali. Periksa uang fisik terlebih dahulu.</p>
        {pending.actorId===actorId?<><label><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/> Uang dan kembalian sudah diperiksa.</label>
          <button type="button" className="btn-primary" disabled={!verified} onClick={()=>void submit("confirm",{requestId:pending.requestId,cashReceived:true})}>Konfirmasi pembayaran penuh</button></>:<p>Kasir asal harus menyelesaikan pembayaran ini.</p>}
        {isAdmin&&<details><summary>Batalkan percobaan setelah rekonsiliasi</summary>
          <p>Hanya jika uang belum diterima atau telah dikembalikan.</p>
          <textarea aria-label="Alasan rekonsiliasi" maxLength={200} value={reason} onChange={e=>setReason(e.target.value)}/>
          <button type="button" className="btn-secondary" disabled={reason.trim().length<3} onClick={()=>void submit("abandon",{requestId:pending.requestId,cashReceived:false,reason:reason.trim()})}>Batalkan persiapan</button>
        </details>}
      </fieldset>:allowed&&data?<fieldset disabled={saving||busy}>
        <label>Uang diterima<input type="number" min={order.total} step=".01" value={cash} onChange={e=>setCash(e.target.value)}/></label>
        {validCash&&<p>Kembalian: {money(Number(cash)-order.total)}</p>}
        <p>Siapkan pembayaran sebelum menerima uang. Pembayaran penuh tidak mengubah status pengerjaan.</p>
        <button type="button" className="btn-primary" disabled={!validCash} onClick={()=>{
          const amount=Number(cash);
          if(attempt.current?.cash!==amount)attempt.current={requestId:crypto.randomUUID(),cash:amount};
          void submit("prepare",attempt.current);
        }}>Siapkan pembayaran</button>
      </fieldset>:<p>Periksa status server terlebih dahulu.</p>}
    <button type="button" className="btn-secondary" disabled={saving||busy||!outletId} onClick={()=>void refresh()}>Periksa status pembayaran</button>
  </details>;
}
