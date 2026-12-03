import {useState} from "react";
import type {RestaurantOrder,SplitAllocation} from "../../types/restaurant";
const money=(n:number)=>new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:2}).format(n);
export default function SplitBillPanel({order,busy,isAdmin,onSave,onReset,onClose}:{
  order:RestaurantOrder;busy:boolean;isAdmin:boolean;
  onSave:(checks:SplitAllocation[][])=>void;onReset:()=>void;onClose:()=>void;
}){
  const items=order.items.filter(x=>x.kitchenStatus!=="cancelled");
  const [count,setCount]=useState(2);
  const [values,setValues]=useState<Record<string,string>>({});
  const quantities=(id:string)=>Array.from({length:count},(_,i)=>Number(values[id+":"+i]??"0"));
  const checks=Array.from({length:count},(_,i)=>items.map(x=>({itemId:x.id,quantity:quantities(x.id)[i]})).filter(x=>x.quantity>0));
  const valid=items.length>0 && items.every(x=>quantities(x.id).every(n=>Number.isInteger(n)&&n>=0&&n<=x.qty)&&quantities(x.id).reduce((a,b)=>a+b,0)===x.qty)
    && checks.every(x=>x.length>0);
  return <section className="finance-panel" style={{padding:16,marginBottom:12}}>
    <div className="finance-panel-heading"><div><h3>Split bill</h3><p>{order.orderNumber} · {money(order.subtotal)}</p></div>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Tutup</button></div>
    {order.splitPlan ? <>
      <p role="status">Pembagian tersimpan. Pembayaran per tagihan belum tersedia; jangan terima uang berdasarkan preview ini.</p>
      {order.splitPlan.checks.map(c=><div key={c.id} className="form-group">
        <strong>Tagihan {c.number} · {money(c.subtotal)}</strong>
        {c.lines.map(l=><p key={l.itemId}>{l.quantity} × {l.name} · {money(l.subtotal)}</p>)}
      </div>)}
      <p>Total sebelum diskon/pajak: <strong>{money(order.splitPlan.subtotal)}</strong></p>
      {isAdmin && !order.splitPlan.checks.some(c=>c.transactionId) && <button type="button" className="btn btn-secondary" disabled={busy} onClick={onReset}>Batalkan pembagian</button>}
      {!isAdmin && <p>Hubungi owner/admin untuk membatalkan pembagian.</p>}
    </>:<fieldset disabled={busy}>
      <p>Alokasikan setiap jumlah item ke tagihan berbeda. Semua item harus habis dialokasikan, tanpa duplikasi. Diskon, pajak, dan pembayaran belum termasuk.</p>
      <label>Jumlah tagihan <select value={count} onChange={e=>{setCount(Number(e.target.value));setValues({});}}>
        {Array.from({length:11},(_,i)=>i+2).map(n=><option key={n} value={n}>{n}</option>)}
      </select></label>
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
      <button type="button" className="btn btn-primary" disabled={!valid} onClick={()=>onSave(checks)}>Simpan pembagian</button>
    </fieldset>}
  </section>;
}
