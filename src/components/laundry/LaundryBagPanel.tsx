import {useRef,useState} from "react";
import QRCode from "qrcode";
import api from "../../lib/api";
import {getApiError} from "../../lib/apiError";
import type {LaundryBag} from "../../types/laundry";

type BagOrder={id:string;orderNumber:string;status:string;bags?:LaundryBag[]};
async function printLabels(order:BagOrder){
  const tab=window.open("","_blank");
  if(!tab)throw new Error("Izinkan pop-up untuk mencetak label.");
  tab.opener=null;
  const doc=tab.document;
  doc.title="Label laundry "+order.orderNumber;
  const style=doc.createElement("style");
  style.textContent="@page{margin:5mm}body{font:14px system-ui;margin:10px}article{width:65mm;min-height:38mm;box-sizing:border-box;padding:4mm;border:1px solid #aaa;break-inside:avoid;margin:0 0 4mm}h2{font-size:16px;margin:0 0 5px}p{margin:3px 0;overflow-wrap:anywhere}img{width:29mm;height:29mm}@media print{button{display:none}}";
  doc.head.append(style);
  try{
    for(const bag of order.bags??[]){
      const card=doc.createElement("article");
      const title=doc.createElement("h2");title.textContent=order.orderNumber+" · Tas "+bag.number+"/"+order.bags!.length;
      const qr=doc.createElement("img");qr.alt="QR kode tas";
      qr.src=await QRCode.toDataURL(bag.code,{width:240,margin:4,errorCorrectionLevel:"M"});
      await qr.decode();
      const code=doc.createElement("p");code.textContent=bag.code;
      card.append(title,qr,code);
      doc.body.append(card);
    }
    const print=doc.createElement("button");print.textContent="Cetak label";print.onclick=()=>tab.print();
    doc.body.prepend(print);
  }catch(e){tab.close();throw e;}
}
export default function LaundryBagPanel({order,endpoint,outletId,onUpdate,busy=false,allowPrint=false}:{
  order:BagOrder;endpoint:string;outletId:string;onUpdate:()=>Promise<void>;busy?:boolean;allowPrint?:boolean;
}){
  const [editing,setEditing]=useState<{code:string;expectedRack:string;rack:string;requestId:string}|null>(null);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const lock=useRef(false);
  const closed=order.status==="completed"||order.status==="cancelled";
  async function save(){
    if(!editing||lock.current||closed||busy||!outletId)return;
    lock.current=true;setSaving(true);setError("");
    try{
      await api.put(endpoint+"/bags/"+encodeURIComponent(editing.code)+"/rack",
        {expectedRack:editing.expectedRack,rack:editing.rack,requestId:editing.requestId},
        {headers:{"X-Outlet-Id":outletId}});
      setEditing(null);await onUpdate();
    }catch(e){setError(getApiError(e).message+" Periksa lokasi terbaru sebelum mengulang.");}
    finally{lock.current=false;setSaving(false);}
  }
  if(!order.bags?.length)return <small>Pesanan lama belum memiliki label tas.</small>;
  return <details className="form-group">
    <summary>{order.bags.length} tas · Label dan rak</summary>
    {error&&<p role="alert">{error}</p>}
    {order.bags.map(bag=><div key={bag.code} style={{padding:"8px 0"}}>
      <strong>Tas {bag.number} · {bag.rack||"Belum ada rak"}</strong>
      <small style={{display:"block",overflowWrap:"anywhere"}}>{bag.code}</small>
      {!closed&&editing?.code!==bag.code&&<button type="button" className="btn-secondary" disabled={saving||busy||!outletId}
        onClick={()=>setEditing({code:bag.code,expectedRack:bag.rack??"",rack:bag.rack??"",requestId:crypto.randomUUID()})}>Ubah rak</button>}
      {editing?.code===bag.code&&!closed&&<fieldset disabled={saving||busy}>
        <label>Lokasi rak<input value={editing.rack} maxLength={30} placeholder="A-01" onChange={e=>setEditing(old=>old?{...old,rack:e.target.value,requestId:crypto.randomUUID()}:null)}/></label>
        <button type="button" className="btn-primary" onClick={()=>void save()}>Simpan rak</button>
        <button type="button" className="btn-secondary" onClick={()=>{setEditing(null);void onUpdate();}}>Batal / muat ulang</button>
      </fieldset>}
    </div>)}
    {allowPrint&&<button type="button" className="btn-secondary" disabled={busy||saving}
      onClick={()=>{setError("");void printLabels(order).catch(e=>setError(e instanceof Error?e.message:"Gagal membuat label."));}}>Cetak label tas</button>}
  </details>;
}
