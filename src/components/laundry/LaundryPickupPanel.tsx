import {useRef,useState} from "react";
import api from "../../lib/api";
import {getApiError} from "../../lib/apiError";
import type {LaundryWorkOrder} from "../../types/laundry";

export default function LaundryPickupPanel({order,outletId,onUpdate,busy}:{
  order: LaundryWorkOrder;outletId:string;onUpdate:()=>Promise<void>;busy:boolean;
}){
  const [name,setName]=useState("");
  const [relation,setRelation]=useState<"customer"|"representative">("customer");
  const [proof,setProof]=useState("");
  const [scan,setScan]=useState("");
  const [codes,setCodes]=useState<string[]>([]);
  const [verified,setVerified]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [uncertain,setUncertain]=useState(false);
  const lock=useRef(false);
  const attempt=useRef<{fingerprint:string;requestId:string}|null>(null);
  const bags=order.bags??[];
  const allBags=bags.every(b=>codes.includes(b.code))&&codes.length===bags.length;
  const paid=order.paymentStatus==="paid"&&(order.outstandingBalance??0)===0&&!!order.transactionId;
  const qc=!order.requiresQualityCheck||order.qualityCheck?.result==="passed";
  const valid=paid&&qc&&name.trim().length>=2&&name.trim().length<=100&&proof.trim().length>0&&allBags&&verified;
  function addBag(){
    const code=scan.trim().toUpperCase();
    if(!bags.some(b=>b.code===code)){setError("Kode tas tidak termasuk pesanan ini.");return;}
    if(codes.includes(code)){setError("Tas ini sudah diperiksa.");return;}
    setCodes(old=>[...old,code]);setScan("");setVerified(false);setError("");
  }
  async function submit(){
    if(!valid||!outletId||busy||lock.current||order.status!=="ready")return;
    lock.current=true;setSaving(true);setError("");
    const payload={collectorName:name.trim(),relationship:relation,proofReference:proof.trim(),
      bagCodes:[...codes].sort(),physicallyVerified:true};
    const fingerprint=JSON.stringify(payload);
    if(attempt.current?.fingerprint!==fingerprint)
      attempt.current={fingerprint,requestId:crypto.randomUUID()};
    try{
      await api.post("/api/laundry/work-orders/"+order.id+"/status",
        {status:"completed",pickup:{...payload,requestId:attempt.current.requestId}},
        {headers:{"X-Outlet-Id":outletId}});
      setUncertain(true);setError("Serah terima tercatat. Jangan serahkan tas lagi; muat ulang status jika daftar belum berubah.");await onUpdate();
    }catch(e){setUncertain(true);setError(getApiError(e).message+" Periksa status sebelum menyerahkan tas lagi.");}
    finally{setSaving(false);lock.current=false;}
  }
  if(order.pickup)return <section className="form-group">
    <strong>Serah terima tercatat</strong>
    <p>{order.pickup.collectorName} · {order.pickup.relationship==="customer"?"Pelanggan":"Perwakilan"}</p>
    <p>{order.pickup.bagCodes.length} tas · {order.pickup.actorName} · {new Date(order.pickup.at).toLocaleString("id-ID")}</p>
  </section>;
  if(order.status!=="ready"||!paid)return null;
  return <details className="form-group">
    <summary>Verifikasi serah terima</summary>
    <p>Periksa bukti milik pengambil, identitas, dan seluruh tas sebelum menutup pesanan.</p>
    {!qc&&<p role="alert">QC belum lolos.</p>}
    {error&&<p role="alert">{error}</p>}
    {uncertain&&<div>
      <p>Status serah terima belum pasti. Periksa server sebelum menyerahkan tas lagi.</p>
      <button type="button" className="btn-secondary" disabled={saving||busy} onClick={()=>void onUpdate()}>Muat ulang status</button>
      <button type="button" className="btn-secondary" disabled={!valid||saving||busy} onClick={()=>void submit()}>Ulangi referensi yang sama</button>
    </div>}
    <fieldset disabled={saving||busy||uncertain||!qc||!outletId}>
      <label>Nama pengambil<input maxLength={100} value={name} onChange={e=>{setName(e.target.value);setVerified(false);}}/></label>
      <label>Hubungan dengan pelanggan<select value={relation} onChange={e=>{setRelation(e.target.value as "customer"|"representative");setVerified(false);}}>
        <option value="customer">Pelanggan</option><option value="representative">Perwakilan</option></select></label>
      <label>Nomor order atau struk yang ditunjukkan pengambil<input value={proof} maxLength={100} onChange={e=>{setProof(e.target.value);setVerified(false);}} autoComplete="off"/></label>
      {bags.length>0?<div>
        <strong>Tas diperiksa: {codes.length}/{bags.length}</strong>
        {bags.map(b=><p key={b.code}>Tas {b.number} · Rak {b.rack??"belum ditetapkan"} · {codes.includes(b.code)?"Cocok":"Belum diperiksa"}</p>)}
        <label>Scan atau ketik kode label<input value={scan} onChange={e=>setScan(e.target.value)}
          onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();addBag();}}} autoComplete="off"/></label>
        <button type="button" className="btn-secondary" onClick={addBag} disabled={!scan.trim()}>Periksa label</button>
        <button type="button" className="btn-secondary" onClick={()=>{setCodes([]);setVerified(false);}}>Ulang pemeriksaan tas</button>
      </div>:<p>Order lama tanpa label: periksa jumlah dan kondisi pakaian secara fisik.</p>}
      <label><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/> Identitas pengambil, bukti pesanan, jumlah dan kondisi tas sudah diperiksa oleh petugas.</label>
      <button type="button" className="btn-primary" disabled={!valid} onClick={()=>void submit()}>Konfirmasi serah terima</button>
    </fieldset>
  </details>;
}
