import {useEffect,useRef,useState,useSyncExternalStore} from "react";
import AppShell from "../components/layout/AppShell";
import SalonBookingPanel from "../components/salon/SalonBookingPanel";
import SalonCommissionPanel from "../components/salon/SalonCommissionPanel";
import api from "../lib/api";
import {getApiError} from "../lib/apiError";
import {getActiveOutletId,OUTLET_CHANGED_EVENT} from "../lib/outlet";
import {useAuthStore} from "../stores/auth";

type Option={id:string;name:string};
type Profile={productId:string;durationMinutes:number;bufferMinutes:number;staffIds:string[];commissionPercent?:number};
type Chair={id:string;code:string;active:boolean};
type Configuration={services:Profile[];chairs:Chair[]};
type View={version:string;timeZone:string;configuration:Configuration;availableServices:Option[];availableStaff:Option[]};
const path="/api/salon/configuration";
function subscribe(change:()=>void){
  window.addEventListener(OUTLET_CHANGED_EVENT,change);
  return ()=>window.removeEventListener(OUTLET_CHANGED_EVENT,change);
}
export default function SalonConfigurationPage(){
  const outletId=useSyncExternalStore(subscribe,getActiveOutletId);
  const user=useAuthStore(s=>s.user);
  return <SalonConfiguration key={(user?.id??"")+":"+outletId} outletId={outletId} isAdmin={user?.role==="owner"||user?.role==="admin"} actorId={user?.id??""}/>;
}
function SalonConfiguration({outletId,isAdmin,actorId}:{outletId:string;isAdmin:boolean;actorId:string}){
  const [view,setView]=useState<View|null>(null);
  const [draft,setDraft]=useState<Configuration|null>(null);
  const [productId,setProductId]=useState("");
  const [chairCode,setChairCode]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const lock=useRef(false);
  const headers={"X-Outlet-Id":outletId};
  useEffect(()=>{
    if(!outletId)return;
    const controller=new AbortController();
    api.get<View>(path,{headers:{"X-Outlet-Id":outletId},signal:controller.signal})
      .then(r=>{if(!controller.signal.aborted){setView(r.data);setDraft(r.data.configuration);}})
      .catch(e=>{if(!controller.signal.aborted)setError(getApiError(e).message);});
    return ()=>controller.abort();
  },[outletId]);
  async function reload(){
    if(!outletId||lock.current)return;
    lock.current=true;setBusy(true);setError("");setNotice("");
    try{const {data}=await api.get<View>(path,{headers});setView(data);setDraft(data.configuration);}
    catch(e){setError(getApiError(e).message);}
    finally{setBusy(false);lock.current=false;}
  }
  async function save(){
    if(!view||!draft||!isAdmin||!outletId||lock.current)return;
    lock.current=true;setBusy(true);setError("");setNotice("");
    try{
      const {data}=await api.put<View>(path,{version:view.version,configuration:draft},{headers});
      setView(data);setDraft(data.configuration);setNotice("Konfigurasi outlet disimpan.");
    }catch(e){setError(getApiError(e).message+" Periksa konfigurasi terbaru sebelum mengulang.");}
    finally{setBusy(false);lock.current=false;}
  }
  function changeProfile(id:string,change:Partial<Profile>){
    setDraft(old=>old?{...old,services:old.services.map(p=>p.productId===id?{...p,...change}:p)}:null);
  }
  const dirty=!!draft&&!!view&&JSON.stringify(draft)!==JSON.stringify(view.configuration);
  const valid=!!draft&&draft.services.every(p=>Number.isInteger(p.durationMinutes)&&p.durationMinutes>=5&&p.durationMinutes<=480&&
    Number.isInteger(p.bufferMinutes)&&p.bufferMinutes>=0&&p.bufferMinutes<=120&&Number.isFinite(p.commissionPercent??0)&&(p.commissionPercent??0)>=0&&(p.commissionPercent??0)<=100)&&
    draft.chairs.every(c=>/^[A-Z0-9_ -]{1,30}$/.test(c.code))&&new Set(draft.chairs.map(c=>c.code)).size===draft.chairs.length;
  return <AppShell>
    <div className="page-header"><div><h1>Salon</h1><p>Atur jasa, stylist dan kursi pada outlet aktif.</p></div></div>
    {!outletId?<p>Pilih outlet terlebih dahulu.</p>:<>
      <p className="section-sub">Booking, walk-in, antrean, layanan dan checkout salon pada outlet aktif.</p>
      {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
      <button type="button" className="btn-secondary" disabled={busy} onClick={()=>{if(!dirty||window.confirm("Buang perubahan yang belum disimpan?"))void reload();}}>Muat ulang</button>
      {view&&draft&&<>
        <p>Zona waktu: {view.timeZone}</p>
        <SalonBookingPanel key={view.version} view={view} outletId={outletId} actorId={actorId}/>
        {isAdmin&&<SalonCommissionPanel outletId={outletId}/>}
        <section className="card"><h2>Jasa & stylist</h2>
          <p>Durasi layanan dan buffer setelah layanan. Pilih stylist yang memiliki skill untuk jasa ini.</p>
          <fieldset disabled={!isAdmin||busy} style={{border:0,padding:0}}>
            {isAdmin&&<div className="form-group"><label>Tambahkan jasa
              <select value={productId} onChange={e=>setProductId(e.target.value)}>
                <option value="">Pilih jasa nonstok</option>
                {view.availableServices.filter(x=>!draft.services.some(p=>p.productId===x.id)).map(x=><option value={x.id} key={x.id}>{x.name}</option>)}
              </select></label>
              <button type="button" className="btn-secondary" disabled={!productId||draft.services.some(p=>p.productId===productId)} onClick={()=>{
                setDraft(old=>old?{...old,services:[...old.services,{productId,durationMinutes:30,bufferMinutes:10,staffIds:[],commissionPercent:0}]}:null);setProductId("");
              }}>Tambah jasa</button></div>}
            {!draft.services.length&&<p>Belum ada jasa yang dikonfigurasi.</p>}
            {draft.services.map(p=><div className="form-group" key={p.productId} style={{padding:"12px 0",borderBottom:"1px solid var(--border)"}}>
              <h3>{view.availableServices.find(x=>x.id===p.productId)?.name??"Jasa tidak aktif"}</h3>
              <div className="form-grid-2">
                <label>Durasi (menit)<input type="number" min={5} max={480} value={p.durationMinutes} onChange={e=>changeProfile(p.productId,{durationMinutes:Number(e.target.value)})}/></label>
                <label>Buffer (menit)<input type="number" min={0} max={120} value={p.bufferMinutes} onChange={e=>changeProfile(p.productId,{bufferMinutes:Number(e.target.value)})}/></label>
              </div>
              <label>Komisi stylist per jasa (%)<input type="number" min={0} max={100} step="0.01" value={p.commissionPercent??0} onChange={e=>changeProfile(p.productId,{commissionPercent:Number(e.target.value)})}/></label>
              <p>Tarif disimpan saat booking baru atau jadwal ulang; komisi dihitung setelah pembayaran lunas.</p>
              <p>Total blok waktu: {p.durationMinutes+p.bufferMinutes} menit</p>
              <p>Stylist eligible ({p.staffIds.length})</p>
              {view.availableStaff.map(x=><label key={x.id} style={{display:"block"}}><input type="checkbox" checked={p.staffIds.includes(x.id)}
                onChange={e=>changeProfile(p.productId,{staffIds:e.target.checked?[...p.staffIds,x.id]:p.staffIds.filter(id=>id!==x.id)})}/>{x.name}</label>)}
              {p.staffIds.some(id=>!view.availableStaff.some(x=>x.id===id))&&<button type="button" className="btn-secondary"
                onClick={()=>changeProfile(p.productId,{staffIds:p.staffIds.filter(id=>view.availableStaff.some(x=>x.id===id))})}>Hapus staf tidak aktif</button>}
              {isAdmin&&<button type="button" className="btn-secondary" onClick={()=>setDraft(old=>old?{...old,services:old.services.filter(x=>x.productId!==p.productId)}:null)}>Hapus konfigurasi jasa</button>}
            </div>)}
          </fieldset>
        </section>
        <section className="card" style={{marginTop:16}}><h2>Kursi layanan</h2><p>Setiap kursi memiliki identitas tetap; nonaktifkan kursi yang tidak tersedia.</p>
          <fieldset disabled={!isAdmin||busy} style={{border:0,padding:0}}>
            {isAdmin&&<div className="form-group"><label>Kode kursi<input maxLength={30} value={chairCode} placeholder="A-01" onChange={e=>setChairCode(e.target.value.toUpperCase())}/></label>
              <button type="button" className="btn-secondary" disabled={!/^[A-Z0-9_ -]{1,30}$/.test(chairCode.trim())||draft.chairs.some(c=>c.code===chairCode.trim())} onClick={()=>{
                setDraft(old=>old?{...old,chairs:[...old.chairs,{id:crypto.randomUUID(),code:chairCode.trim(),active:true}]}:null);setChairCode("");
              }}>Tambah kursi</button></div>}
            {!draft.chairs.length&&<p>Belum ada kursi.</p>}
            {draft.chairs.map(c=><label key={c.id} style={{display:"block",padding:"8px 0"}}><input type="checkbox" checked={c.active}
              onChange={e=>setDraft(old=>old?{...old,chairs:old.chairs.map(x=>x.id===c.id?{...x,active:e.target.checked}:x)}:null)}/>{c.code} · {c.active?"Aktif":"Nonaktif"}</label>)}
          </fieldset>
        </section>
        {isAdmin?<button type="button" className="btn-primary" disabled={!dirty||!valid||busy} onClick={()=>void save()} style={{marginTop:16}}>Simpan konfigurasi</button>:<p>Konfigurasi hanya dapat diubah owner/admin.</p>}
      </>}
    </>}
  </AppShell>;
}
