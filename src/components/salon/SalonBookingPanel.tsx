import {useEffect,useRef,useState} from "react";
import api from "../../lib/api";
import {getApiError} from "../../lib/apiError";
import SalonCheckoutPanel from "./SalonCheckoutPanel";
type Option={id:string;name:string};
type Profile={productId:string;durationMinutes:number;bufferMinutes:number;staffIds:string[]};
type Chair={id:string;code:string;active:boolean};
type Config={version:string;timeZone:string;configuration:{services:Profile[];chairs:Chair[]};availableServices:Option[];availableStaff:Option[]};
type Slot={startUtc:string;endUtc:string;blockedUntilUtc:string};
type Slots={configurationVersion:string;timeZone:string;price:number;slots:Slot[]};
type Appointment={id:string;requestId:string;productId:string;staffId:string;chairId:string;customerId:string;productName:string;staffName:string;chairCode:string;customerName:string;startUtc:string;endUtc:string;blockedUntilUtc:string;price:number;status:string;transactionId?:string|null;actualStartUtc?:string|null;actualEndUtc?:string|null};
type Customer={id:string;nama:string};
type QueueEntry={id:string;productId:string;customerId:string;productName:string;customerName:string;date:string;status:string;createdAt:string};
type JoinPayload={requestId:string;productId:string;customerId:string};
type Payload={queueId?:string;walkIn?:boolean;rescheduleId?:string;requestId:string;productId:string;staffId:string;chairId:string;customerId:string;start:string;configurationVersion:string;expectedPrice:number};
const path="/api/salon/appointments";
const dayInWib=(at=Date.now())=>{
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(at));
  const value=(type:string)=>parts.find(p=>p.type===type)?.value??"";
  return value("year")+"-"+value("month")+"-"+value("day");
};
const money=(n:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR"}).format(n);
const time=(s:string,z:string)=>new Date(s).toLocaleTimeString("id-ID",{timeZone:z,hour:"2-digit",minute:"2-digit"});
export default function SalonBookingPanel({view,outletId,actorId}:{view:Config;outletId:string;actorId:string}){
  const [date,setDate]=useState(dayInWib);
  const [clock,setClock]=useState(()=>Date.now());
  useEffect(()=>{
    const timer=window.setInterval(()=>setClock(Date.now()),15000);
    return ()=>window.clearInterval(timer);
  },[]);
  const [productId,setProductId]=useState("");
  const [staffId,setStaffId]=useState("");
  const [chairId,setChairId]=useState("");
  const [customerId,setCustomerId]=useState("");
  const [customers,setCustomers]=useState<Customer[]>([]);
  const [slots,setSlots]=useState<Slots|null>(null);
  const [start,setStart]=useState("");
  const [appointmentList,setAppointmentList]=useState<{date:string;outletId:string;appointments:Appointment[]}|null>(null);
  const listForDate=appointmentList?.date===date&&appointmentList.outletId===outletId?appointmentList:null;
  const appointments=listForDate?.appointments??[];
  const listLoaded=!!listForDate;
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [cancelId,setCancelId]=useState("");
  const [rescheduleId,setRescheduleId]=useState("");
  const [walkIn,setWalkIn]=useState(false);
  const [queueId,setQueueId]=useState("");
  const [queue,setQueue]=useState<QueueEntry[]>([]);
  const queueKey="nfpos:salon-waitlist:"+actorId+":"+outletId;
  const [pendingJoin,setPendingJoin]=useState<JoinPayload|null>(()=>{try{const raw=sessionStorage.getItem(queueKey);return raw?JSON.parse(raw):null;}catch{return null;}});
  const [reason,setReason]=useState("");
  const recoveryKey="nfpos:salon-booking:"+actorId+":"+outletId;
  const [pending,setPending]=useState<Payload|null>(()=>{try{const raw=sessionStorage.getItem(recoveryKey);return raw?JSON.parse(raw):null;}catch{return null;}});
  const lock=useRef(false);
  const queueSequence=useRef(0);
  const listSequence=useRef(0);
  const headers={"X-Outlet-Id":outletId};
  const supported=["Asia/Jakarta","SE Asia Standard Time"].includes(view.timeZone);
  const zone="Asia/Jakarta";
  const profile=view.configuration.services.find(x=>x.productId===productId);
  const valid=!!slots&&slots.configurationVersion===view.version&&slots.slots.some(x=>x.startUtc===start)&&!!customerId;
  const resetSlots=()=>{setSlots(null);setStart("");};
  async function loadList(targetDate:string){
    const sequence=++listSequence.current;
    const r=await api.get<{appointments:Appointment[]}>(path,{headers,params:{date:targetDate}});
    if(sequence===listSequence.current)setAppointmentList({date:targetDate,outletId,appointments:r.data.appointments});
  }
  useEffect(()=>{
    if(!outletId||!supported)return;
    const c=new AbortController();
    api.get<Customer[]>("/api/customers",{headers:{"X-Outlet-Id":outletId},signal:c.signal})
      .then(r=>{if(!c.signal.aborted)setCustomers(r.data);})
      .catch(e=>{if(!c.signal.aborted)setError(getApiError(e).message);});
    return ()=>c.abort();
  },[outletId,supported]);
  useEffect(()=>{
    if(!outletId||!supported||!date)return;
    const c=new AbortController();
    const sequence=++listSequence.current;
    api.get<{appointments:Appointment[]}>(path,{headers:{"X-Outlet-Id":outletId},params:{date},signal:c.signal})
      .then(r=>{if(!c.signal.aborted&&sequence===listSequence.current)setAppointmentList({date,outletId,appointments:r.data.appointments});})
      .catch(e=>{if(!c.signal.aborted)setError(getApiError(e).message);});
    return ()=>c.abort();
  },[outletId,supported,date]);
  async function run(work:()=>Promise<void>){
    if(lock.current||!outletId)return;
    lock.current=true;setBusy(true);setError("");setNotice("");
    try{await work();}
    catch(e){setError(getApiError(e).message);}
    finally{lock.current=false;setBusy(false);}
  }
  async function loadQueue(){
    const sequence=++queueSequence.current;
    const r=await api.get<QueueEntry[]>(path+"/waitlist",{headers,params:{date:dayInWib()}});
    if(sequence===queueSequence.current)setQueue(r.data);
  }
  useEffect(()=>{
    if(!outletId||!supported)return;
    const c=new AbortController();
    const sequence=++queueSequence.current;
    api.get<QueueEntry[]>(path+"/waitlist",{headers:{"X-Outlet-Id":outletId},params:{date:dayInWib()},signal:c.signal})
      .then(r=>{if(!c.signal.aborted&&sequence===queueSequence.current)setQueue(r.data);})
      .catch(e=>{if(!c.signal.aborted)setError(getApiError(e).message);});
    return ()=>c.abort();
  },[outletId,supported]);
  function joinQueue(payload:JoinPayload){
    void run(async()=>{
      sessionStorage.setItem(queueKey,JSON.stringify(payload));setPendingJoin(payload);
      try{
        await api.post(path+"/waitlist",payload,{headers});
        sessionStorage.removeItem(queueKey);setPendingJoin(null);setNotice("Pelanggan masuk antrean.");
      }catch(e){
        const code=(e as {response?:{data?:{code?:string}}}).response?.data?.code;
        if(code&&["SALON_REQUEST_INVALID","SALON_RESOURCE_INVALID","SALON_CUSTOMER_INVALID","SALON_WAITLIST_DUPLICATE"].includes(code)){
          sessionStorage.removeItem(queueKey);setPendingJoin(null);
        }
        throw e;
      }
      await loadQueue();
    });
  }
  function findSlots(){
    resetSlots();
    void run(async()=>{
      const r=await api.get<Slots>(rescheduleId?path+"/"+rescheduleId+"/reschedule-slots":walkIn?path+"/walk-in/slots":path+"/slots",{headers,params:{date,productId,staffId,chairId}});
      if(r.data.configurationVersion!==view.version){setError("Konfigurasi berubah. Muat ulang pengaturan salon.");return;}
      setSlots(r.data);
    });
  }
  function confirm(payload:Payload){
    void run(async()=>{
      sessionStorage.setItem(recoveryKey,JSON.stringify(payload));setPending(payload);
      try{
        const {rescheduleId:target,walkIn:arrival,queueId:queued,...body}=payload;
        const r=await api.post<Appointment>(queued?path+"/waitlist/"+queued+"/book":target?path+"/"+target+"/reschedule":arrival?path+"/walk-in":path,body,{headers});
        sessionStorage.removeItem(recoveryKey);setPending(null);resetSlots();
        setQueueId("");setRescheduleId("");setWalkIn(false);setNotice((target?"Jadwal diperbarui: ":arrival?"Walk-in tercatat: ":"Booking tercatat: ")+r.data.id);
      }catch(e){
        const response=(e as {response?:{status?:number;data?:{code?:string}}}).response;
        // Only a definite rejection on the authoritative endpoint releases the same request.
        // Keep unresolved requests on access errors or ambiguous responses.
        const code=response?.data?.code;
        if(code&&["SALON_SLOT_UNAVAILABLE","SALON_QUOTE_STALE","SALON_RESOURCE_INVALID","SALON_CUSTOMER_INVALID","SALON_DATE_INVALID","SALON_REQUEST_INVALID","SALON_RESCHEDULE_UNAVAILABLE","SALON_RESCHEDULE_UNCHANGED","SALON_WAITLIST_CLOSED","SALON_WAITLIST_MISMATCH"].includes(code)){
          sessionStorage.removeItem(recoveryKey);setPending(null);resetSlots();
        }
        throw e;
      }
      await loadList(date);if(payload.queueId)await loadQueue();
    });
  }
  if(!supported)return <section className="card"><h2>Appointment</h2><p>Booking sementara tersedia untuk outlet WIB karena jadwal karyawan menggunakan WIB.</p></section>;
  return <section className="card" style={{marginTop:16}}>
    <h2>Appointment & kalender</h2>
    <p>Slot 15 menit · durasi dan buffer dihitung server · {view.timeZone}. Slot belum dipesan sampai booking berhasil.</p>
    {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {pending&&<div role="alert"><p>Ada booking yang belum terkonfirmasi. Pulihkan referensi lama sebelum membuat booking baru.</p>
      <button type="button" disabled={busy} className="btn-primary" onClick={()=>confirm(pending)}>Pulihkan booking</button>
    </div>}
    <fieldset disabled={busy||!!pending||!!pendingJoin||!actorId} style={{border:0,padding:0}}>
      {rescheduleId&&<p role="status">Menjadwal ulang booking. Jasa dan pelanggan tetap. <button type="button" onClick={()=>{setRescheduleId("");resetSlots();}}>Batal ubah jadwal</button></p>}
      {queueId&&<p role="status">Memproses antrean. <button type="button" onClick={()=>{setQueueId("");setWalkIn(false);resetSlots();}}>Batal pilihan</button></p>}
      {!rescheduleId&&!queueId&&<label><input type="checkbox" checked={walkIn} onChange={e=>{setWalkIn(e.target.checked);if(e.target.checked)setDate(dayInWib());resetSlots();setCancelId("");}}/> Walk-in hari ini (slot terdekat)</label>}
      <label>Tanggal<input type="date" disabled={walkIn} value={date} onChange={e=>{setDate(e.target.value);resetSlots();setCancelId("");}}/></label>
      <div className="form-grid-2">
        <label>Jasa<select disabled={!!rescheduleId||!!queueId} value={productId} onChange={e=>{setProductId(e.target.value);setStaffId("");resetSlots();}}>
          <option value="">Pilih jasa</option>{view.availableServices.filter(x=>view.configuration.services.some(p=>p.productId===x.id)).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label>Stylist<select value={staffId} onChange={e=>{setStaffId(e.target.value);resetSlots();}}>
          <option value="">Pilih stylist</option>{view.availableStaff.filter(x=>profile?.staffIds.includes(x.id)).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label>Kursi<select value={chairId} onChange={e=>{setChairId(e.target.value);resetSlots();}}>
          <option value="">Pilih kursi</option>{view.configuration.chairs.filter(c=>c.active).map(c=><option key={c.id} value={c.id}>{c.code}</option>)}</select></label>
        <label>Pelanggan<select disabled={!!rescheduleId||!!queueId} value={customerId} onChange={e=>setCustomerId(e.target.value)}>
          <option value="">Pilih pelanggan</option>{customers.map(c=><option key={c.id} value={c.id}>{c.nama}</option>)}</select></label>
      </div>
      <button type="button" className="btn-secondary" disabled={!date||!productId||!staffId||!chairId} onClick={findSlots}>Cek slot tersedia</button>
      {slots&&<><p>Harga {money(slots.price)} · {profile?.durationMinutes} menit layanan + {profile?.bufferMinutes} menit buffer.</p>
        {!slots.slots.length?<p>Tidak ada slot. Coba stylist atau kursi lain, atau tanggal lain untuk booking biasa.</p>:<div style={{display:"flex",flexWrap:"wrap",gap:8}}>
          {slots.slots.map(s=><button key={s.startUtc} type="button" className={start===s.startUtc?"btn-primary":"btn-secondary"} aria-pressed={start===s.startUtc} onClick={()=>setStart(s.startUtc)}>
            {time(s.startUtc,zone)}–{time(s.endUtc,zone)}
          </button>)}</div>}
        <button type="button" className="btn-primary" disabled={!valid} onClick={()=>{if(slots&&valid)confirm({queueId:queueId||undefined,walkIn:walkIn||undefined,rescheduleId:rescheduleId||undefined,requestId:crypto.randomUUID(),productId,staffId,chairId,customerId,start,configurationVersion:slots.configurationVersion,expectedPrice:slots.price});}}>{queueId?"Booking antrean":rescheduleId?"Simpan jadwal baru":walkIn?"Daftarkan walk-in":"Simpan booking"}</button>
      </>}
    </fieldset>
    <h3 style={{marginTop:20}}>Antrean hari ini</h3>
    <p>Antrean diurutkan berdasarkan waktu masuk. Slot belum dipesan sampai booking dikonfirmasi.</p>
    {pendingJoin&&<div role="alert"><p>Pendaftaran antrean belum terkonfirmasi.</p>
      <button type="button" disabled={busy||!!pending} onClick={()=>joinQueue(pendingJoin)}>Pulihkan antrean</button></div>}
    <button type="button" className="btn-primary" disabled={busy||!!pending||!!pendingJoin||!actorId||!productId||!customerId||!!rescheduleId||!!queueId}
      onClick={()=>joinQueue({requestId:crypto.randomUUID(),productId,customerId})}>Tambahkan pelanggan terpilih ke antrean</button>
    <button type="button" className="btn-secondary" disabled={busy} onClick={()=>void run(loadQueue)}>Muat ulang antrean</button>
    {queue.map(q=><article key={q.id} style={{padding:"12px 0",borderBottom:"1px solid var(--border)"}}>
      <strong>{time(q.createdAt,zone)} · {q.customerName} · {q.productName}</strong>
      <p>{q.status==="waiting"?"Menunggu":q.status==="booked"?"Sudah booking":"Dibatalkan"}</p>
      {q.status==="waiting"&&q.date===dayInWib(clock)&&<>
        <button type="button" className="btn-secondary" disabled={busy||!!pending||!!pendingJoin} onClick={()=>{
          setQueueId(q.id);setWalkIn(true);setRescheduleId("");setCancelId("");setDate(dayInWib());
          setProductId(q.productId);setCustomerId(q.customerId);setStaffId("");setChairId("");resetSlots();
        }}>Pilih slot antrean</button>
        <button type="button" className="btn-secondary" disabled={busy||!!pending||!!pendingJoin} onClick={()=>void run(async()=>{
          await api.post(path+"/waitlist/"+q.id+"/cancel",{}, {headers});
          if(queueId===q.id){setQueueId("");setWalkIn(false);resetSlots();}
          await loadQueue();
        })}>Batalkan antrean</button>
      </>}
    </article>)}
    <h3 style={{marginTop:20}}>Jadwal tanggal {date}</h3>
    <button type="button" className="btn-secondary" disabled={busy||!date} onClick={()=>void run(()=>loadList(date))}>Muat ulang jadwal</button>
    {listLoaded&&!appointments.length&&<p>Belum ada booking.</p>}
    {appointments.map(a=><article key={a.id} style={{padding:"12px 0",borderBottom:"1px solid var(--border)"}}>
      <strong>{time(a.startUtc,zone)}–{time(a.endUtc,zone)} · {a.productName}</strong>
      <p>{a.customerName} · {a.staffName} · Kursi {a.chairCode} · {money(a.price)} · {a.status==="cancelled"?"Dibatalkan":a.status==="rescheduled"?"Dijadwal ulang":a.status==="in_service"?"Sedang dilayani":a.status==="completed"?"Selesai layanan":"Booked"}</p>
      {a.actualStartUtc&&<p>Mulai aktual: {time(a.actualStartUtc,zone)}{a.actualEndUtc&&<> · Selesai: {time(a.actualEndUtc,zone)}</>}</p>}
      {a.status==="booked"&&<button type="button" disabled={busy||!!pending||!!pendingJoin||!actorId} className="btn-primary"
        onClick={()=>void run(async()=>{
          await api.post(path+"/"+a.id+"/start",{}, {headers});resetSlots();await loadList(date);setNotice("Layanan dimulai.");
        })}>Mulai layanan</button>}
      {a.status==="in_service"&&<button type="button" disabled={busy||!!pending||!!pendingJoin||!actorId} className="btn-primary"
        onClick={()=>{if(window.confirm("Konfirmasi layanan pelanggan sudah selesai?"))void run(async()=>{
          await api.post(path+"/"+a.id+"/complete",{}, {headers});resetSlots();await loadList(date);setNotice("Layanan selesai. Pembayaran belum dicatat.");
        });}}>Selesaikan layanan</button>}
      {a.status==="completed"&&<SalonCheckoutPanel key={actorId+":"+outletId+":"+a.id} id={a.id} outletId={outletId} actorId={actorId} disabled={busy||!!pending||!!pendingJoin||!actorId} onPaid={()=>loadList(date)}/>}
      {a.status==="booked"&&Date.parse(a.startUtc)>clock&&<button type="button" disabled={busy||!!pending||!!pendingJoin} className="btn-secondary" onClick={()=>{setQueueId("");setWalkIn(false);setRescheduleId(a.id);setCancelId("");setProductId(a.productId);setStaffId(a.staffId);setChairId(a.chairId);setCustomerId(a.customerId);resetSlots();}}>Ubah jadwal</button>}
      {a.status==="booked"&&Date.parse(a.startUtc)>clock&&<button type="button" disabled={busy||!!pending||!!pendingJoin} className="btn-secondary" onClick={()=>{setQueueId("");setWalkIn(false);setRescheduleId("");resetSlots();setCancelId(a.id);setReason("");}}>Batalkan</button>}
      {a.id===cancelId&&a.status==="booked"&&<fieldset disabled={busy||!!pending||!!pendingJoin}>
        <label>Alasan pembatalan<textarea maxLength={200} value={reason} onChange={e=>setReason(e.target.value)}/></label>
        <button type="button" className="btn-primary" disabled={reason.trim().length<3} onClick={()=>void run(async()=>{
          await api.post(path+"/"+a.id+"/cancel",{reason:reason.trim()},{headers});setCancelId("");setReason("");resetSlots();await loadList(date);
        })}>Konfirmasi pembatalan</button>
      </fieldset>}
    </article>)}
  </section>;
}
