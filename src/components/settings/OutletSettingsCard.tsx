import { useCallback, useEffect, useState } from "react";
import api from "../../lib/api";
import {
  resolveActiveOutlet,
  notifyOutletsUpdated,
  setActiveOutletId,
  type Outlet,
} from "../../lib/outlet";

function getErrorMessage(error: unknown) {
  if (typeof error !== "object" || error === null) {
    return "Terjadi kesalahan pada outlet.";
  }

  const apiError = error as {
    message?: string;
    response?: { data?: { message?: string; title?: string } };
  };

  return (
    apiError.response?.data?.message ??
    apiError.response?.data?.title ??
    apiError.message ??
    "Terjadi kesalahan pada outlet."
  );
}

export default function OutletSettingsCard() {
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [success, setSuccess] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const response = await api.get<Outlet[]>("/api/outlets");
      setOutlets(response.data);
      const selected = resolveActiveOutlet(response.data);
      if (selected) {
        setActiveOutletId(selected.id);
      }
    } catch (requestError) {
      setLoadError(getErrorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function createOutlet() {
    setSuccess("");
    if (!name.trim() || !code.trim()) {
      setError("Nama dan kode outlet wajib diisi.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      await api.post("/api/outlets", {
        name: name.trim(),
        code: code.trim(),
        address: address.trim(),
        phone: phone.trim(),
        isDefault: outlets.length === 0,
      });
      setName("");
      setCode("");
      setAddress("");
      setPhone("");
      setSuccess("Outlet berhasil ditambahkan.");
      await load();
      notifyOutletsUpdated();
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function makeDefault(outlet: Outlet) {
    setSuccess("");
    setBusy(true);
    setError("");
    try {
      await api.put(`/api/outlets/${outlet.id}`, {
        code: outlet.code,
        name: outlet.name,
        address: outlet.address,
        phone: outlet.phone,
        isDefault: true,
        active: true,
      });
      setActiveOutletId(outlet.id);
      setSuccess(`${outlet.name} menjadi outlet default.`);
      await load();
      notifyOutletsUpdated();
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card-panel setup-panel">
      <div className="card-header"><h3>Outlet</h3></div>
      <div className="settings-form">
        <p className="setup-panel-note">Setiap outlet punya transaksi dan nomor WhatsApp struk sendiri.</p>
        {success && <div className="setup-alert is-success" role="status">{success}</div>}
        {loading ? (
          <p role="status">Memuat outlet...</p>
        ) : loadError ? (
          <div className="setup-alert is-error" role="alert">
            <span>{loadError}</span>
            <button type="button" className="btn-secondary" onClick={() => void load()}>Coba lagi</button>
          </div>
        ) : (
          <>
            <div className="outlet-list">
              {outlets.length === 0 && <p className="outlet-empty">Belum ada outlet. Tambahkan outlet pertama untuk usaha ini.</p>}
              {outlets.map((outlet) => (
                <div key={outlet.id} className={`outlet-item ${outlet.isDefault ? "is-default" : ""}`}>
                  <div className="outlet-item-body">
                    <div className="outlet-item-title">
                      <strong>{outlet.name}</strong>
                      {outlet.isDefault && <span className="outlet-default-pill">Default</span>}
                    </div>
                    <div className="outlet-item-meta">{outlet.code}</div>
                    {outlet.address && <div className="outlet-item-meta">{outlet.address}</div>}
                  </div>
                  {!outlet.isDefault && (
                    <button type="button" className="btn-secondary" disabled={busy} onClick={() => void makeDefault(outlet)}>
                      Jadikan Default
                    </button>
                  )}
                </div>
              ))}
            </div>

            <form className="outlet-create-form" onSubmit={(event) => { event.preventDefault(); void createOutlet(); }} noValidate>
              <h4>Tambah outlet</h4>
              <fieldset disabled={busy} className="outlet-fields">
                <div className="form-group">
                  <label htmlFor="outlet-name">Nama Outlet</label>
                  <input id="outlet-name" type="text" value={name} onChange={(event) => setName(event.target.value)} placeholder="Contoh: Ubud" required />
                </div>
                <div className="form-group">
                  <label htmlFor="outlet-code">Kode Outlet</label>
                  <input id="outlet-code" type="text" value={code} onChange={(event) => setCode(event.target.value)} placeholder="UBUD" required />
                </div>
                <div className="form-group">
                  <label htmlFor="outlet-address">Alamat outlet</label>
                  <textarea id="outlet-address" rows={2} value={address} onChange={(event) => setAddress(event.target.value)} placeholder="Alamat outlet" />
                </div>
                <div className="form-group">
                  <label htmlFor="outlet-phone">No. Telepon Outlet</label>
                  <input id="outlet-phone" type="text" inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="08xxxxxxxxxx" />
                </div>
              </fieldset>
              {error && <div className="setup-alert is-error" role="alert">{error}</div>}
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? "Memproses..." : "Tambah Outlet"}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
