import {
  type ChangeEvent,
  useEffect,
  useState,
} from "react";

import { Link } from "react-router-dom";
import AppShell from "../components/layout/AppShell";
import OutletSettingsCard from "../components/settings/OutletSettingsCard";
import WhatsAppSettingsCard from "../components/settings/WhatsAppSettingsCard";
import WhatsAppOutboxCard from "../components/settings/WhatsAppOutboxCard";
import MfaSettingsCard from "../components/settings/MfaSettingsCard";
import { useAuthStore } from "../stores/auth";
import { useTenantContextStore } from "../stores/tenantContext";
import api from "../lib/api";

type PriceOverridePolicy = { enabled: boolean; allowedRoles: string[]; canOverride: boolean };

type Settings = {
  namaToko: string;
  alamat: string;
  telepon: string;
  email: string;
  website: string;
  headerStruk: string;
  footerStruk: string;
  showTax: boolean;
  showPoint: boolean;
  defaultTax: number;
  minStok: number;
  poinRate: number;
};

const emptySettings: Settings = {
  namaToko: "",
  alamat: "",
  telepon: "",
  email: "",
  website: "",
  headerStruk: "",
  footerStruk: "",
  showTax: false,
  showPoint: true,
  defaultTax: 0,
  minStok: 5,
  poinRate: 1,
};

function getErrorMessage(error: unknown) {
  if (typeof error !== "object" || error === null) {
    return "Terjadi kesalahan.";
  }

  const apiError = error as {
    message?: string;
    response?: {
      data?: {
        message?: string;
        title?: string;
      };
    };
  };

  return (
    apiError.response?.data?.message ??
    apiError.response?.data?.title ??
    apiError.message ??
    "Terjadi kesalahan."
  );
}

export default function PengaturanPage() {
  const userRole = useAuthStore((state) => state.user?.role ?? "");
  const isOwner = userRole === "owner";
  const hasMultiPricing = useTenantContextStore((state) => state.hasCapability("multi_pricing"));
  const [priceOverridePolicy, setPriceOverridePolicy] = useState<PriceOverridePolicy | null>(null);
  const [priceOverrideSaving, setPriceOverrideSaving] = useState(false);
  const [settings, setSettings] = useState<Settings>(emptySettings);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [priceFeedback, setPriceFeedback] = useState<typeof feedback>(null);

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (!hasMultiPricing) return;
    let active = true;
    void api.get<PriceOverridePolicy>("/api/retail/price-override-policy")
      .then((response) => { if (active) setPriceOverridePolicy(response.data); })
      .catch(() => { if (active) setPriceOverridePolicy(null); });
    return () => { active = false; };
  }, [hasMultiPricing]);

  async function load() {
    setLoading(true);
    setLoadError("");

    try {
      const response = await api.get<Settings>("/api/settings");
      setSettings(response.data);
    } catch (error) {
      setLoadError(getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  function onChange(
    event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) {
    const target = event.target;
    setFeedback(null);

    setSettings((current) => ({
      ...current,
      [target.name]:
        target.type === "checkbox"
          ? (target as HTMLInputElement).checked
          : target.type === "number"
          ? Number(target.value)
          : target.value,
    }));
  }

  async function savePriceOverridePolicy() {
    if (!priceOverridePolicy || !isOwner) return;
    setPriceOverrideSaving(true);
    setPriceFeedback(null);
    try {
      const response = await api.put<PriceOverridePolicy>("/api/retail/price-override-policy", {
        enabled: priceOverridePolicy.enabled,
        allowedRoles: ["owner", ...(priceOverridePolicy.allowedRoles.includes("admin") ? ["admin"] : [])],
      });
      setPriceOverridePolicy(response.data);
      setPriceFeedback({ tone: "success", text: "Hak perubahan harga berhasil diperbarui." });
    } catch (error) {
      setPriceFeedback({ tone: "error", text: getErrorMessage(error) });
    } finally {
      setPriceOverrideSaving(false);
    }
  }

  async function save() {
    if (!settings.namaToko.trim()) {
      setFeedback({ tone: "error", text: "Nama toko wajib diisi." });
      return;
    }

    if (settings.defaultTax < 0 || settings.defaultTax > 100) {
      setFeedback({ tone: "error", text: "Pajak default harus antara 0 sampai 100." });
      return;
    }

    if (settings.minStok < 0) {
      setFeedback({ tone: "error", text: "Minimum stok tidak boleh negatif." });
      return;
    }

    if (settings.poinRate < 0) {
      setFeedback({ tone: "error", text: "Rasio poin tidak boleh negatif." });
      return;
    }

    setSaving(true);
    setFeedback(null);

    try {
      await api.put("/api/settings", settings);
      setFeedback({ tone: "success", text: "Pengaturan berhasil disimpan." });
      try {
        const response = await api.get<Settings>("/api/settings");
        setSettings(response.data);
      } catch {
        setFeedback({ tone: "success", text: "Pengaturan tersimpan. Data terbaru belum dapat dimuat ulang." });
      }
    } catch (error) {
      setFeedback({ tone: "error", text: getErrorMessage(error) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell>
      <section className="content-section active setup-settings-page">
        <div className="section-header setup-header">
          <div>
            <h1 className="section-title">Pengaturan</h1>
            <p className="section-sub">Kelola profil, outlet, struk, dan operasional toko.</p>
          </div>
          <Link className="btn-secondary" to="/mulai">Checklist setup usaha</Link>
        </div>

        {loading ? (
          <div className="card-panel">
            <div className="settings-form">
              <p role="status">Memuat pengaturan...</p>
            </div>
          </div>
        ) : loadError ? (
          <div className="card-panel">
            <div className="settings-form">
              <div role="alert" className="setup-alert is-error">{loadError}</div>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void load()}
              >
                Coba Lagi
              </button>
            </div>
          </div>
        ) : (
          <div className="setup-settings-groups">
            <section className="settings-group" aria-labelledby="business-settings-title">
              <div className="settings-group-head"><h2 id="business-settings-title">Profil & operasional</h2></div>
              <form onSubmit={(event) => { event.preventDefault(); void save(); }} noValidate>
                <fieldset disabled={saving} className="settings-grid settings-fields">
            <div className="card-panel">
              <div className="card-header">
                <h3>Informasi Toko</h3>
              </div>

              <div className="settings-form">
                <div className="form-group">
                  <label htmlFor="settings-namaToko">Nama Toko</label>
                  <input
                    type="text"
                    id="settings-namaToko"
                    name="namaToko"
                    placeholder="Nama toko"
                    value={settings.namaToko}
                    onChange={onChange}
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="settings-alamat">Alamat</label>
                  <textarea
                    id="settings-alamat"
                    name="alamat"
                    rows={3}
                    placeholder="Alamat lengkap toko"
                    value={settings.alamat}
                    onChange={onChange}
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="settings-telepon">No. Telepon</label>
                  <input
                    type="text"
                    id="settings-telepon"
                    name="telepon"
                    placeholder="08xxxxxxxxxx"
                    value={settings.telepon}
                    onChange={onChange}
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="settings-email">Email (opsional)</label>
                  <input
                    id="settings-email"
                    type="email"
                    name="email"
                    placeholder="email@toko.com"
                    value={settings.email}
                    onChange={onChange}
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="settings-website">Website</label>
                  <input
                    type="text"
                    id="settings-website"
                    name="website"
                    placeholder="www.tokoanda.com"
                    value={settings.website}
                    onChange={onChange}
                  />
                </div>
              </div>
            </div>

            <div className="card-panel">
              <div className="card-header">
                <h3>Pengaturan Struk</h3>
              </div>

              <div className="settings-form">
                <div className="form-group">
                  <label htmlFor="settings-headerStruk">Header Struk</label>
                  <textarea
                    id="settings-headerStruk"
                    name="headerStruk"
                    rows={4}
                    placeholder="Teks pembuka struk"
                    value={settings.headerStruk}
                    onChange={onChange}
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="settings-footerStruk">Footer Struk</label>
                  <textarea
                    id="settings-footerStruk"
                    name="footerStruk"
                    rows={4}
                    placeholder="Teks penutup struk"
                    value={settings.footerStruk}
                    onChange={onChange}
                  />
                </div>
              </div>
            </div>

            <div className="card-panel">
              <div className="card-header">
                <h3>Pengaturan Sistem</h3>
              </div>

              <div className="settings-form">
                <label className="settings-tax-toggle">
                  <input
                    type="checkbox"
                    name="showTax"
                    checked={settings.showTax}
                    onChange={onChange}
                  />
                  Aktifkan PPN otomatis di kasir
                </label>

                <div className="form-group">
                  <label htmlFor="settings-tax-rate">Tarif PPN otomatis (%)</label>
                  <input
                    id="settings-tax-rate"
                    type="number"
                    name="defaultTax"
                    min={0}
                    max={100}
                    step="0.01"
                    value={settings.defaultTax}
                    onChange={onChange}
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="settings-minStok">Stok Minimum Alert</label>
                  <input
                    type="number"
                    id="settings-minStok"
                    name="minStok"
                    min={0}
                    value={settings.minStok}
                    onChange={onChange}
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="settings-poinRate">Poin per Rp 1.000</label>
                  <input
                    type="number"
                    id="settings-poinRate"
                    name="poinRate"
                    min={0}
                    value={settings.poinRate}
                    onChange={onChange}
                  />
                </div>

                <label className="settings-tax-toggle">
                  <input
                    type="checkbox"
                    name="showPoint"
                    checked={settings.showPoint}
                    onChange={onChange}
                  />
                  <span>Aktifkan perhitungan poin</span>
                </label>
              </div>
            </div>
                </fieldset>
                <div className="settings-save-row">
                  {feedback && (
                    <div role={feedback.tone === "error" ? "alert" : "status"} className={`setup-alert is-${feedback.tone}`}>
                      {feedback.text}
                    </div>
                  )}
                  <button type="submit" className="btn-primary" disabled={saving || loading || Boolean(loadError)}>
                    {saving ? "Menyimpan..." : "Simpan"}
                  </button>
                </div>
              </form>
            </section>

            <section className="settings-group" aria-labelledby="outlet-settings-title">
              <div className="settings-group-head"><h2 id="outlet-settings-title">Lokasi usaha</h2></div>
              <OutletSettingsCard />
            </section>
            <section className="settings-group" aria-labelledby="message-settings-title">
              <div className="settings-group-head"><h2 id="message-settings-title">Notifikasi WhatsApp</h2></div>
              <WhatsAppSettingsCard />
              <WhatsAppOutboxCard />
            </section>
            <section className="settings-group" aria-labelledby="security-settings-title">
              <div className="settings-group-head"><h2 id="security-settings-title">Keamanan & akses</h2></div>
              <div className="settings-grid">
                <MfaSettingsCard />
            {hasMultiPricing && priceOverridePolicy ? (
              <div className="card-panel">
                <div className="card-header"><h3>Hak perubahan harga khusus</h3></div>
                <div className="settings-form">
                  <p>Harga khusus mengubah harga satuan pada satu baris keranjang. Setiap perubahan wajib memiliki alasan dan tersimpan di audit transaksi.</p>
                  <label className="settings-tax-toggle">
                    <input type="checkbox" checked={priceOverridePolicy.enabled} disabled={!isOwner || priceOverrideSaving}
                      onChange={(event) => setPriceOverridePolicy((current) => current ? { ...current, enabled: event.target.checked } : current)} />
                    Aktifkan fitur harga khusus
                  </label>
                  <label className="settings-tax-toggle">
                    <input type="checkbox" checked={priceOverridePolicy.allowedRoles.includes("admin")} disabled={!isOwner || !priceOverridePolicy.enabled || priceOverrideSaving}
                      onChange={(event) => setPriceOverridePolicy((current) => current ? {
                        ...current, allowedRoles: event.target.checked ? [...new Set([...current.allowedRoles, "owner", "admin"])] : current.allowedRoles.filter((role) => role !== "admin"),
                      } : current)} />
                    Izinkan Admin melakukan override harga
                  </label>
                  <small>Owner selalu memiliki akses. Kasir tidak pernah mendapat izin override. Perubahan harga hanya berlaku untuk pembayaran tunai.</small>
                  {priceFeedback && <div role={priceFeedback.tone === "error" ? "alert" : "status"} className={`setup-alert is-${priceFeedback.tone}`}>{priceFeedback.text}</div>}
                  {isOwner ? <button type="button" className="btn-secondary" disabled={priceOverrideSaving}
                    onClick={() => void savePriceOverridePolicy()}>
                    {priceOverrideSaving ? "Menyimpan..." : "Simpan hak akses harga"}
                  </button> : <small>Hanya owner yang dapat mengubah delegasi ini.</small>}
                </div>
              </div>
            ) : null}

              </div>
            </section>
          </div>
        )}
      </section>
    </AppShell>
  );
}
