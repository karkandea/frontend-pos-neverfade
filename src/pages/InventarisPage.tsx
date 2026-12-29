import { useEffect, useState } from "react";
import AppShell from "../components/layout/AppShell";
import StockTransfersPanel from "../components/inventory/StockTransfersPanel";
import api from "../lib/api";
import { OUTLET_CHANGED_EVENT } from "../lib/outlet";

type Product = {
  id: string;
  kode: string;
  nama: string;
  kategori: string;
  stok: number;
  active?: boolean;
  tracksStock?: boolean;
};

type StockSku = { productVariantId: string | null; sku: string; label: string; stok: number };

type Settings = {
  minStok: number;
};

type StockHistory = {
  id: string;
  produkNama: string;
  variantSku?: string;
  variantLabel?: string;
  tipe: string;
  jumlah: number;
  stokAkhir: number;
  tanggal: string;
  keterangan: string;
};

type Form = {
  produkId: string;
  tipe: "masuk" | "keluar" | "penyesuaian";
  jumlah: number;
  stokFinal: number;
  keterangan: string;
};

const emptyForm: Form = {
  produkId: "",
  tipe: "masuk",
  jumlah: 0,
  stokFinal: 0,
  keterangan: "",
};

export default function InventarisPage() {
  const [products, setProducts] =
    useState<Product[]>([]);

  const [history, setHistory] =
    useState<StockHistory[]>([]);

  const [settings, setSettings] =
    useState<Settings>({
      minStok: 5,
    });

  const [loading, setLoading] =
    useState(true);

  const [open, setOpen] =
    useState(false);

  const [skus, setSkus] = useState<StockSku[]>([]);
  const [skuKey, setSkuKey] = useState("");
  const [movementId, setMovementId] = useState("");
  const [skuLoading, setSkuLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const selectedSku = skus.find(s => (s.productVariantId ?? "base") === skuKey);

  const [form, setForm] =
    useState<Form>(emptyForm);

  useEffect(() => {
    void load();
    const onOutletChanged = () => { setOpen(false); setSkus([]); setSkuKey(""); void load(); };
    window.addEventListener(OUTLET_CHANGED_EVENT, onOutletChanged);
    return () => window.removeEventListener(OUTLET_CHANGED_EVENT, onOutletChanged);
  }, []);

  useEffect(() => {
    if (!open || !form.produkId) return;
    const controller = new AbortController();
    // Product changes clear the previous SKU synchronously in onChange.
    api.get<StockSku[]>("/api/stock-history/skus", {
      params: { produkId: form.produkId }, signal: controller.signal
    }).then(({data}) => {
      if (controller.signal.aborted) return;
      setSkus(data);
      if (data.length === 1) setSkuKey(data[0].productVariantId ?? "base");
    }).catch(() => {
      if (!controller.signal.aborted) setError("SKU tidak dapat dimuat. Pilih ulang produk.");
    }).finally(() => {
      if (!controller.signal.aborted) setSkuLoading(false);
    });
    return () => controller.abort();
  }, [open, form.produkId]);

  async function load() {
    setLoading(true);

    try {
      const [productsRes, historyRes, settingsRes] =
        await Promise.all([
          api.get("/api/products"),
          api.get("/api/stock-history"),
          api.get("/api/settings"),
        ]);

      setProducts(productsRes.data);
      setHistory(historyRes.data);
      setSettings(settingsRes.data);
    } finally {
      setLoading(false);
    }
  }

  function openModal(
    tipe: Form["tipe"]
  ) {
    setForm({
      ...emptyForm,
      tipe,
    });

    setSkus([]);
    setSkuKey("");
    setError("");
    setSkuLoading(false);
    setMovementId(crypto.randomUUID());
    setOpen(true);
  }

  function closeModal() {
    setOpen(false);
  }

  function onChange(
    e: React.ChangeEvent<
      HTMLInputElement |
      HTMLSelectElement |
      HTMLTextAreaElement
    >
  ) {
    if (e.target.name === "produkId") { setSkuLoading(Boolean(e.target.value)); setSkus([]); setSkuKey(""); }
    setError("");
    setForm({
      ...form,
      [e.target.name]:
        e.target.name === "jumlah" ||
        e.target.name === "stokFinal"
          ? Number(e.target.value)
          : e.target.value,
    });
  }

  async function save() {
    if (saving || skuLoading || !selectedSku || !form.keterangan.trim()) return;
    if (form.tipe !== "penyesuaian" && (!Number.isInteger(form.jumlah) || form.jumlah <= 0)) {
      setError("Jumlah harus bilangan bulat positif."); return;
    }
    if (form.tipe === "penyesuaian" && (!Number.isInteger(form.stokFinal) || form.stokFinal < 0)) {
      setError("Stok fisik harus bilangan bulat non-negatif."); return;
    }
    setSaving(true);
    setError("");
    const payload = {
      movementId,
      produkId: form.produkId,
      productVariantId: selectedSku.productVariantId,
      expectedStok: form.tipe === "penyesuaian" ? selectedSku.stok : undefined,
      tipe: form.tipe,
      jumlah: Number(form.jumlah),
      stokFinal:
        form.tipe === "penyesuaian"
          ? Number(form.stokFinal)
          : undefined,
      keterangan: form.keterangan,
    };

    try {
      await api.post("/api/stock-history", payload);
      closeModal();
      await load();
    } catch {
      setError("Mutasi belum tersimpan atau belum terkonfirmasi. Periksa riwayat dan muat ulang sebelum mencoba lagi.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell>
      <section className="content-section active">

        <div className="section-header">

          <div>
            <h2>Inventaris</h2>

            <p>
              Kelola stok dan
              pergerakan barang
            </p>
          </div>

          <div className="section-actions">

            <button
              className="btn-secondary"
              onClick={() =>
                openModal("masuk")
              }
            >
              Masuk
            </button>

            <button
              className="btn-secondary"
              onClick={() =>
                openModal("keluar")
              }
            >
              Keluar
            </button>

            <button
              className="btn-secondary"
              onClick={() =>
                openModal(
                  "penyesuaian"
                )
              }
            >
              Sesuaikan
            </button>

          </div>
        </div>

        <StockTransfersPanel products={products} onChanged={() => void load()} />

        <div className="table-card">

          <div className="card-header">
            <h3>Status Stok</h3>
          </div>

          {loading ? (
            <p>Loading...</p>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Produk</th>
                  <th>Kategori</th>
                  <th>Stok</th>
                  <th>Status</th>
                </tr>
              </thead>

              <tbody>
                {products.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="text-center"
                    >
                      Belum ada data.
                    </td>
                  </tr>
                ) : (
                  products.map((p) => (
                    <tr key={p.id}>
                      <td>{p.nama}</td>
                      <td>{p.kategori}</td>
                      <td>{p.stok}</td>

                      <td>
                        {p.stok <= settings.minStok ? (
                          <span
                            className="status-badge"
                            style={{
                              color: "#dc2626",
                            }}
                          >
                            Stok Menipis
                          </span>
                        ) : (
                          <span
                            className="status-badge"
                          >
                            Aman
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>

        <div className="table-card mt-4">

          <div className="card-header">
            <h3>
              Riwayat Pergerakan
              Stok
            </h3>
          </div>

          <table className="data-table">
            <thead>
              <tr>
                <th>Tanggal</th>
                <th>Produk</th>
                <th>Tipe</th>
                <th>Jumlah</th>
                <th>Stok Akhir</th>
                <th>Keterangan</th>
              </tr>
            </thead>

            <tbody>
              {history.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="text-center"
                  >
                    Belum ada riwayat.
                  </td>
                </tr>
              ) : (
                history.map((h) => (
                  <tr key={h.id}>
                    <td>{h.tanggal}</td>
                    <td>{h.produkNama}{h.variantSku ? " — " + h.variantSku : ""}</td>
                    <td>{h.tipe}</td>
                    <td>{h.jumlah}</td>
                    <td>{h.stokAkhir}</td>
                    <td>
                      {h.keterangan ||
                        "-"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div
          className={
            "modal-overlay" +
            (open ? " open" : "")
          }
        >
          <div className="modal">
            <div className="modal-header">
              <h3>
                Adjustment Stok
              </h3>

              <button
                className="modal-close"
                onClick={closeModal}
              >
                ×
              </button>
            </div>

            <div className="modal-body">

              <div className="form-group">
                <label>Produk</label>

                <select
                  name="produkId"
                  value={form.produkId}
                  onChange={onChange}
                >
                  <option value="">
                    Pilih Produk
                  </option>

                  {products.filter(p => p.active !== false && p.tracksStock !== false).map((p) => (
                    <option
                      key={p.id}
                      value={p.id}
                    >
                      {p.nama}
                    </option>
                  ))}
                </select>
              </div>

              {form.produkId && <div className="form-group">
                <label>SKU / Varian</label>
                <select value={skuKey} onChange={e => { setSkuKey(e.target.value); setError(""); }} disabled={skuLoading || saving}>
                  <option value="">{skuLoading ? "Memuat SKU..." : "Pilih SKU"}</option>
                  {skus.map(s => <option key={s.productVariantId ?? "base"} value={s.productVariantId ?? "base"}>{s.sku} — {s.label} (stok {s.stok})</option>)}
                </select>
                {selectedSku && <p>Stok sistem outlet: {selectedSku.stok}</p>}
                {selectedSku && form.tipe === "penyesuaian" && <p>Selisih: {form.stokFinal - selectedSku.stok}</p>}
              </div>}
              <div className="form-group">
                <label>Tipe</label>

                <input
                  value={form.tipe}
                  disabled
                />
              </div>

              {form.tipe ===
              "penyesuaian" ? (
                <div className="form-group">
                  <label>
                    Stok Final
                  </label>

                  <input
                    type="number"
                    name="stokFinal"
                    value={
                      form.stokFinal
                    }
                    onChange={onChange}
                  />
                </div>
              ) : (
                <div className="form-group">
                  <label>
                    Jumlah
                  </label>

                  <input
                    type="number"
                    name="jumlah"
                    value={form.jumlah}
                    onChange={onChange}
                  />
                </div>
              )}

              <div className="form-group">
                <label>
                  Alasan mutasi (wajib)
                </label>

                <textarea
                  required
                  maxLength={500}
                  name="keterangan"
                  value={
                    form.keterangan
                  }
                  onChange={onChange}
                />
              </div>
            </div>

            {error && <p role="alert">{error}</p>}
            <div className="modal-footer">
              <button
                className="btn-secondary"
                onClick={closeModal}
              >
                Batal
              </button>

              <button
                className="btn-primary"
                disabled={saving || skuLoading || !selectedSku || !form.keterangan.trim()}
                onClick={save}
              >
                Simpan
              </button>
            </div>
          </div>
        </div>

      </section>
    </AppShell>
  );
}
