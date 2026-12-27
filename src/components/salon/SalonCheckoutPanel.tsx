import {useEffect,useRef,useState} from "react";
import api from "../../lib/api";
import {getApiError} from "../../lib/apiError";
type Attempt={requestId:string;actorId:string;cash:number;confirmedAt?:string|null;transactionId?:string|null};
type View={enabled:boolean;id:string;price:number;status:string;transactionId?:string|null;attempt?:Attempt|null};
type Recovery={requestId:string;cash:number};
const money=(n:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR"}).format(n);
export default function SalonCheckoutPanel({id,outletId,actorId,disabled,onPaid}:{id:string;outletId:string;actorId:string;disabled:boolean;onPaid:()=>Promise<void>}){
  const path="/api/salon/appointments/"+id+"/checkout";
  const key="nfpos:salon-checkout:"+actorId+":"+outletId+":"+id;
  const [state,setState]=useState<View|null>(null);
  const [cash,setCash]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [recovery,setRecovery]=useState<Recovery|null>(()=>{try{const raw=sessionStorage.getItem(key);return raw?JSON.parse(raw):null;}catch{return null;}});
  const lock=useRef(false);
  const headers={"X-Outlet-Id":outletId};
  function apply(v:View){
    setState(v);
    if(v.attempt?.actorId===actorId||v.transactionId){sessionStorage.removeItem(key);setRecovery(null);}
  }
  async function run(work:()=>Promise<void>){
    if(lock.current||disabled)return;
    lock.current=true;setBusy(true);setError("");
    try{await work();}catch(e){setError(getApiError(e).message);}finally{lock.current=false;setBusy(false);}
  }
  useEffect(()=>{
    const c=new AbortController();
    api.get<View>(path,{headers:{"X-Outlet-Id":outletId},signal:c.signal}).then(r=>{
      if(c.signal.aborted)return;
      setState(r.data);
      if(r.data.attempt?.actorId===actorId||r.data.transactionId){sessionStorage.removeItem(key);setRecovery(null);}
    }).catch(e=>{if(!c.signal.aborted)setError(getApiError(e).message);});
    return ()=>c.abort();
  },[id,outletId,actorId,key,path]);
  function prepare(payload:Recovery){
    void run(async()=>{
      sessionStorage.setItem(key,JSON.stringify(payload));setRecovery(payload);
      try{apply((await api.post<View>(path+"/prepare",payload,{headers})).data);}
      catch(e){
        const code=(e as {response?:{data?:{code?:string}}}).response?.data?.code;
        if(code&&["SALON_CHECKOUT_DISABLED","SALON_CHECKOUT_UNAVAILABLE","SALON_CHECKOUT_TAX_UNSUPPORTED","SALON_CHECKOUT_AMOUNT_INVALID","SALON_CHECKOUT_SHIFT_REQUIRED"].includes(code)){
          sessionStorage.removeItem(key);setRecovery(null);
        }
        throw e;
      }
    });
  }
  const attempt=state?.attempt;
  return <div style={{padding:"12px 0"}}>
    <h4>Pembayaran salon</h4>
    {error&&<p role="alert">{error}</p>}
    <button type="button" disabled={busy||disabled} className="btn-secondary" onClick={()=>void run(async()=>apply((await api.get<View>(path,{headers})).data))}>Periksa status pembayaran</button>
    {state?.transactionId?<p role="status">Lunas · {state.transactionId}</p>:state&&<>
      <p>Total {money(state.price)}</p>
      {attempt?<>
        <p>Uang diterima {money(attempt.cash)} · Kembalian {money(attempt.cash-state.price)}</p>
        {attempt.actorId!==actorId?<p>Kasir asal harus menyelesaikan pembayaran ini.</p>:
          <button type="button" disabled={busy||disabled} className="btn-primary" onClick={()=>{
            if(window.confirm("Pastikan uang fisik sudah diterima dan kembalian diserahkan. Konfirmasi pembayaran?"))void run(async()=>{
              apply((await api.post<View>(path+"/confirm",{requestId:attempt.requestId,cashReceived:true},{headers})).data);await onPaid();
            });
          }}>Konfirmasi pembayaran</button>}
        <p>Jika uang belum diterima atau sudah dikembalikan, hubungi owner/admin untuk membatalkan attempt.</p>
      </>:recovery?<button type="button" disabled={busy||disabled} onClick={()=>prepare(recovery)}>Pulihkan persiapan pembayaran</button>:
        state.enabled?<fieldset disabled={busy||disabled}>
          <label>Nominal tunai<input type="number" min={state.price} step="1" value={cash} onChange={e=>setCash(e.target.value)}/></label>
          <button type="button" className="btn-primary" disabled={!cash||!Number.isFinite(Number(cash))||Number(cash)<state.price}
            onClick={()=>prepare({requestId:crypto.randomUUID(),cash:Number(cash)})}>Siapkan pembayaran</button>
        </fieldset>:<p>Checkout belum diaktifkan.</p>}
    </>}
  </div>;
}
