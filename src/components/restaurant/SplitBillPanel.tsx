import {useState} from "react";
import type {RestaurantOrder,RestaurantCheck,SplitAllocation} from "../../types/restaurant";
const money=(n:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:2}).format(n);
export default function SplitBillPanel({order,busy,isAdmin,onSave,onReset,onClose,onPay,paymentBlocked,onRefresh,taxAllowed,taxRate,onPrepare,onAbandon,actorId}:{
  order:RestaurantOrder;busy:boolean;isAdmin:boolean;
  onSave:(checks:SplitAllocation[][],discountRate:number)=>void;onReset:()=>void;onClose:()=>void;
  actorId:string;onPrepare:(check:RestaurantCheck,cash:number)=>void;onAbandon:(check:RestaurantCheck,reason:string)=>void;
  onPay:(check:RestaurantCheck,cash:number)=>void;paymentBlocked:boolean;onRefresh:()=>void;taxAllowed:boolean;taxRate:number|null;
}){
  const items=order.items.filter(x=>x.kitchenStatus!=="cancelled");
  const [count,setCount]=useState(2);
  const [discount,setDiscount]=useState("0");
  const discountRate=Number(discount);
  const validRates=taxRate!==null && Number.isFinite(taxRate) && taxRate>=0 && taxRate<=100 && /^\d+(\.\d{1,2})?$/.test(discount) && discountRate>=0 && discountRate<=100 && (isAdmin || discountRate===0);
  const [values,setValues]=useState<Record<string,string>>({});
  const quantities=(id:string)=>Array.from({length:count},(_,i)=>Number(values[id+":"+i]??"0"));
  const checks=Array.from({length:count},(_,i)=>items.map(x=>({itemId:x.id,quantity:quantities(x.id)[i]})).filter(x=>x.quantity>0));
  const valid=items.length>0 && items.every(x=>quantities(x.id).every(n=>Number.isInteger(n)&&n>=0&&n<=x.qty)&&quantities(x.id).reduce((a,b)=>a+b,0)===x.qty)
    && checks.every(x=>x.length>0);
  return <section className="finance-panel" style={{padding:16,marginBottom:12}}>
    <div className="finance-panel-heading"><div><h3>Split bill</h3><p>{order.orderNumber} · {money(order.subtotal)}</p></div>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Tutup</button></div>
    {order.splitPlan ? <>
      <p role="status">Tunai saja, tanpa poin pelanggan. Meja tetap aktif hingga semua tagihan lunas.</p>
      {!taxAllowed && <p role="alert">Pembayaran pembagian lama belum tersedia. Reset pembagian yang belum dibayar atau periksa pengaturan pajak.</p>}
      {paymentBlocked && <div role="alert"><p>Status pembayaran belum terkonfirmasi. Jangan terima uang lagi sebelum memeriksa status.</p>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onRefresh}>Periksa status pembayaran</button></div>}
      <p>Sudah dibayar: <strong>{money(order.splitPlan.checks.filter(c=>c.transactionId).reduce((sum,c)=>sum+(c.total??c.subtotal),0))}</strong></p>
      <p>Sisa pembayaran: <strong>{money(order.splitPlan.checks.filter(c=>!c.transactionId).reduce((sum,c)=>sum+(c.total??c.subtotal),0))}</strong></p>
      {order.splitPlan.checks.map(c=><div key={c.id} className="form-group">
        <strong>Tagihan {c.number} · {money(c.total??c.subtotal)}</strong>
        {c.lines.map(l=><p key={l.itemId}>{l.quantity} × {l.name} · {money(l.subtotal)}</p>)}
        <p>Subtotal {money(c.subtotal)} · Diskon {money(c.discountAmount??0)} · Pajak {money(c.taxAmount??0)}</p>
        {c.transactionId ? <p role="status">Lunas · {c.transactionNo??c.transactionId}</p>:
          <CashCheckForm key={c.id} check={c} disabled={busy||paymentBlocked||order.status!=="open"||(!taxAllowed&&!c.cashAttempt)}
            actorId={actorId} isAdmin={isAdmin} onPrepare={cash=>onPrepare(c,cash)} onPay={cash=>onPay(c,cash)} onAbandon={reason=>onAbandon(c,reason)}/>}

      </div>)}
      <p>Subtotal {money(order.splitPlan.subtotal)} · Diskon ({order.splitPlan.discountRate??0}%) {money(order.splitPlan.discountAmount??0)} · Pajak ({order.splitPlan.taxRate??0}%) {money(order.splitPlan.taxAmount??0)}</p>
      <p>Total: <strong>{money(order.splitPlan.total??order.splitPlan.subtotal)}</strong></p>
      {isAdmin && !order.splitPlan.checks.some(c=>c.transactionId||c.cashAttempt) && <button type="button" className="btn btn-secondary" disabled={busy||paymentBlocked} onClick={onReset}>Batalkan pembagian</button>}
      {!isAdmin && <p>Hubungi owner/admin untuk membatalkan pembagian.</p>}
    </>:<fieldset disabled={busy}>
      <p>Alokasikan setiap jumlah item ke tagihan berbeda. Semua item harus habis dialokasikan, tanpa duplikasi. Pajak mengikuti pengaturan toko. Diskon hanya oleh owner/admin. Nominal final dihitung server saat disimpan.</p>
      <label>Jumlah tagihan <select value={count} onChange={e=>{setCount(Number(e.target.value));setValues({});}}>
        {Array.from({length:11},(_,i)=>i+2).map(n=><option key={n} value={n}>{n}</option>)}
      </select></label>
      <p>Pajak: {taxRate===null?"Belum terverifikasi":taxRate+"%"}</p>
      {isAdmin && <label>Diskon pesanan (%)<input type="number" min={0} max={100} step=".01" value={discount} onChange={e=>setDiscount(e.target.value)}/></label>}
      {items.map(item=>{
        const left=item.qty-quantities(item.id).reduce((a,b)=>a+b,0);
        return <div className="form-group" key={item.id} style={{marginTop:12}}>
          <strong>{item.nama} · {item.qty} × {money(item.hargaJual)}</strong>
          {item.modifiers?.map(m=><small key={m.optionId}>{m.group}: {m.label}</small>)}
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(90px,1fr))",gap:8}}>
          {Array.from({length:count},(_,i)=><label key={i}>Tagihan {i+1}<input type="number" min={0} max={item.qty} step={1} value={values[item.id+":"+i]??"0"}
            onChange={e=>setValues(old=>({...old,[item.id+":"+i]:e.target.value}))}/></label>)}</div>
          <small>{left===0?"Teralokasi":left>0?`Sisa ${left}`:`Kelebihan ${-left}`}</small>
        </div>;
      })}
      {checks.map((lines,i)=><p key={i}>Tagihan {i+1}: <strong>{money(lines.reduce((sum,l)=>sum+l.quantity*(items.find(x=>x.id===l.itemId)?.hargaJual??0),0))}</strong></p>)}
      <button type="button" className="btn btn-primary" disabled={!valid||!validRates} onClick={()=>onSave(checks,discountRate)}>Simpan pembagian</button>
    </fieldset>}
  </section>;
}

function CashCheckForm({check,disabled,onPay,onPrepare,onAbandon,actorId,isAdmin}:{
  check:RestaurantCheck;disabled:boolean;actorId:string;isAdmin:boolean;onPay:(cash:number)=>void;
  onPrepare:(cash:number)=>void;onAbandon:(reason:string)=>void;
}){
  const [cash,setCash]=useState("");
  const [reason,setReason]=useState("");
  const [confirmed,setConfirmed]=useState(false);
  const amount=Number(cash);
  const due=check.total??check.subtotal;
  const valid=cash.trim()!=="" && /^\d+(\.\d{1,2})?$/.test(cash.trim()) && Number.isFinite(amount) && amount>=due && amount<=1000000000000;
  const attempt=check.cashAttempt;
  if(attempt)return <fieldset disabled={disabled}>
    <p role="status">Pembayaran disiapkan · {money(attempt.cash)} · {new Date(attempt.preparedAt).toLocaleString("id-ID")}</p>
    <p>Kembalian: {money(Math.round((attempt.cash-due)*100)/100)}</p>
    {attempt.actorId===actorId?<><label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Uang fisik dan kembalian telah diperiksa. Jangan terima uang dua kali.</label>
      <button type="button" className="btn btn-primary" disabled={!confirmed} onClick={()=>onPay(attempt.cash)}>Selesaikan pembayaran ini</button></>:
      <p>Kasir asal harus menyelesaikan pembayaran; hubungi owner/admin untuk rekonsiliasi.</p>}
    {isAdmin&&<details><summary>Batalkan percobaan (setelah cek kas)</summary>
      <p>Hanya jika uang belum diterima atau sudah dikembalikan secara fisik. Ini bukan refund transaksi yang sudah lunas.</p>
      <label>Alasan rekonsiliasi<textarea maxLength={200} value={reason} onChange={e=>setReason(e.target.value)}/></label>
      <button type="button" className="btn btn-secondary" disabled={reason.trim().length<3} onClick={()=>onAbandon(reason.trim())}>Konfirmasi pembatalan percobaan</button>
    </details>}
  </fieldset>;
  return <fieldset disabled={disabled}>
    <label>Nominal uang yang akan diterima (Rp)<input type="number" min={due} step=".01" value={cash} onChange={e=>setCash(e.target.value)}/></label>
    {valid && <p>Kembalian: {money(Math.round((amount-due)*100)/100)}</p>}
    <p>Siapkan pembayaran sebelum menerima uang fisik.</p>
    <button type="button" className="btn btn-primary" disabled={!valid} onClick={()=>onPrepare(amount)}>Siapkan pembayaran</button>
  </fieldset>;
}
