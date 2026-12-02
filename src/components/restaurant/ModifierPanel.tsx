import {useState} from "react";
import type {ModifierCatalog, ModifierGroup, RestaurantProduct} from "../../types/restaurant";

const money = (n: number) => new Intl.NumberFormat("id-ID", {style:"currency",currency:"IDR",maximumFractionDigits:2}).format(n);
const option = () => ({id:crypto.randomUUID(),label:"",price:0});
const group = (): ModifierGroup => ({id:crypto.randomUUID(),name:"",min:0,max:1,options:[option()]});

export default function ModifierPanel({product, catalog, editing, busy, onClose, onSelect, onSave}: {
  product: RestaurantProduct; catalog: ModifierCatalog; editing: boolean; busy: boolean;
  onClose: () => void; onSelect: (ids: string[]) => void; onSave: (groups: ModifierGroup[]) => void;
}) {
  const [groups,setGroups] = useState(catalog.groups);
  const [selected,setSelected] = useState<string[]>([]);
  const selectedOptions = catalog.groups.flatMap(g => g.options.filter(o => selected.includes(o.id)));
  const validSelection = catalog.groups.every(g => {
    const n = g.options.filter(o => selected.includes(o.id)).length;
    return n >= g.min && n <= g.max;
  });
  const validGroups = groups.length <= 6 && groups.reduce((sum,g) => sum+g.max,0)<=12 &&
    groups.every(g => !!g.name.trim() && g.name.trim().length <= 40 && Number.isInteger(g.min) &&
      Number.isInteger(g.max) && g.min>=0 && g.max>=1 && g.min<=g.max && g.max<=g.options.length &&
      g.options.length>=1 && g.options.length<=12 && g.options.every(o=>!!o.label.trim() &&
        o.label.trim().length<=40 && Number.isFinite(o.price) && o.price>=0 && o.price<=100000000));
  const updateGroup = (id:string, update:Partial<ModifierGroup>) =>
    setGroups(old=>old.map(g=>g.id===id?{...g,...update}:g));
  return <section className="finance-panel" style={{marginTop:12,padding:16}}>
    <div className="finance-panel-heading"><div><h3>{editing?"Atur modifier":"Pilih modifier"}</h3>
      <p>{product.nama} · {money(product.hargaJual)}</p></div>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Tutup</button></div>
    {editing ? <fieldset disabled={busy}>
      <p>Konfigurasi berlaku untuk menu ini pada seluruh outlet bisnis. Harga pesanan lama tidak berubah.</p>
      {groups.map((g,i)=><div className="form-group" key={g.id} style={{marginBottom:16}}>
        <label>Nama grup {i+1}<input value={g.name} maxLength={40} onChange={e=>updateGroup(g.id,{name:e.target.value})}/></label>
        <label>Minimum pilihan<input type="number" min={0} max={g.options.length} value={g.min} onChange={e=>updateGroup(g.id,{min:Number(e.target.value)})}/></label>
        <label>Maksimum pilihan<input type="number" min={1} max={g.options.length} value={g.max} onChange={e=>updateGroup(g.id,{max:Number(e.target.value)})}/></label>
        {g.options.map((o,j)=><div className="form-group" key={o.id}>
          <label>Opsi {j+1}<input value={o.label} maxLength={40} onChange={e=>updateGroup(g.id,{options:g.options.map(x=>x.id===o.id?{...x,label:e.target.value}:x)})}/></label>
          <label>Tambahan harga (Rp)<input type="number" min={0} step=".01" value={o.price} onChange={e=>updateGroup(g.id,{options:g.options.map(x=>x.id===o.id?{...x,price:Number(e.target.value)}:x)})}/></label>
          <button type="button" className="btn btn-secondary" onClick={()=>updateGroup(g.id,{options:g.options.filter(x=>x.id!==o.id)})}>Hapus opsi</button>
        </div>)}
        <button type="button" className="btn btn-secondary" disabled={g.options.length>=12} onClick={()=>updateGroup(g.id,{options:[...g.options,option()]})}>Tambah opsi</button>
        <button type="button" className="btn btn-secondary" onClick={()=>setGroups(old=>old.filter(x=>x.id!==g.id))}>Hapus grup</button>
      </div>)}
      <button type="button" className="btn btn-secondary" disabled={groups.length>=6} onClick={()=>setGroups(old=>[...old,group()])}>Tambah grup</button>
      <button type="button" className="btn btn-primary" disabled={!validGroups} onClick={()=>onSave(groups)}>Simpan modifier</button>
    </fieldset> : <fieldset disabled={busy}>
      {catalog.groups.map(g=><fieldset key={g.id} style={{marginBottom:12}}>
        <legend>{g.name} · {g.min===0?"Opsional":`Min. ${g.min}`} · Maks. {g.max}</legend>
        {g.options.map(o=><label key={o.id} style={{display:"block"}}>
          <input type={g.max===1?"radio":"checkbox"} name={g.id} checked={selected.includes(o.id)}
            disabled={g.max>1 && !selected.includes(o.id) && g.options.filter(x=>selected.includes(x.id)).length>=g.max}
            onChange={()=>setSelected(old=>g.max===1?[...old.filter(id=>!g.options.some(x=>x.id===id)),o.id]:
              old.includes(o.id)?old.filter(id=>id!==o.id):[...old,o.id])}/>
          {o.label} {o.price>0?"+ "+money(o.price):""}
        </label>)}
        {g.min===0 && g.max===1 && <button type="button" className="btn btn-secondary" onClick={()=>setSelected(old=>old.filter(id=>!g.options.some(o=>o.id===id)))}>Tanpa pilihan</button>}
      </fieldset>)}
      <p>Harga per item: <strong>{money(product.hargaJual+selectedOptions.reduce((sum,o)=>sum+o.price,0))}</strong></p>
      <button type="button" className="btn btn-primary" disabled={!validSelection} onClick={()=>onSelect(selected)}>Tambah ke pesanan</button>
    </fieldset>}
  </section>;
}
