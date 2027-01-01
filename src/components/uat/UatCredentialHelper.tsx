import { useRef, useState, type FormEvent } from "react";
import "./uatCredentialHelper.css";

const modes = {
  general_retail: { label: "General Retail", description: "Kasir, produk & stok" },
  fashion_retail: { label: "Fashion Retail", description: "Varian & harga" },
  food_beverage: { label: "Food & Beverage", description: "Meja, pesanan & dapur" },
  laundry: { label: "Laundry", description: "Intake, QC & pengambilan" },
  salon_barbershop: { label: "Salon & Barbershop", description: "Booking, layanan & komisi" },
} as const;

type Mode = keyof typeof modes;
type Credential = { mode: Mode; username: string; email?: string; password: string };

function isCredential(value: unknown): value is Credential {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<Credential>;
  return typeof row.mode === "string" && Object.hasOwn(modes, row.mode) &&
    typeof row.username === "string" && row.username.length > 0 &&
    typeof row.password === "string" && row.password.length > 0 &&
    (row.email === undefined || typeof row.email === "string");
}

function CopyField({ label, value, secret = false, onCopy }: {
  label: string; value: string; secret?: boolean; onCopy: (label: string, value: string) => void;
}) {
  const [revealed, setRevealed] = useState(false);
  return (
    <div className="uat-field">
      <div className="uat-field-value">
        <span>{label}</span>
        <code title={secret && !revealed ? undefined : value}>{secret && !revealed ? "••••••••••••" : value}</code>
      </div>
      {secret && <button type="button" className="uat-quiet" aria-label={revealed ? "Sembunyikan password UAT" : "Lihat password UAT"} onClick={() => setRevealed((previous) => !previous)}>{revealed ? "Tutup" : "Lihat"}</button>}
      <button type="button" className="uat-copy" aria-label={`Copy ${label}`} onClick={() => onCopy(label, value)}>Copy</button>
    </div>
  );
}

export default function UatCredentialHelper({ onFill }: { onFill: (username: string, password: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [code, setCode] = useState("");
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  function clear() {
    pending.current?.abort();
    pending.current = null;
    setCode("");
    setCredentials([]);
    setLoading(false);
    setError("");
    setStatus("");
  }

  function close() {
    clear();
    dialog.current?.close();
  }

  async function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || !code.trim()) return;
    setError("");
    setStatus("");
    setLoading(true);
    const controller = new AbortController();
    pending.current = controller;
    try {
      const response = await fetch("/__neverfade-uat/credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accessCode: code.trim() }),
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        setError("Kode akses salah atau tidak berlaku.");
        return;
      }
      if (response.status === 429) {
        setError("Terlalu banyak percobaan. Coba lagi nanti.");
        return;
      }
      if (!response.ok) throw new Error("Unavailable");
      const body: unknown = await response.json();
      if (controller.signal.aborted) return;
      const rows = (body as { tenants?: unknown })?.tenants;
      if (!Array.isArray(rows) || rows.length !== Object.keys(modes).length || !rows.every(isCredential) ||
        new Set(rows.map((row) => row.mode)).size !== rows.length) throw new Error("Invalid response");
      setCredentials(rows);
      setCode("");
    } catch {
      if (!controller.signal.aborted) setError("Helper UAT belum tersedia. Hubungi administrator.");
    } finally {
      if (!controller.signal.aborted) { setLoading(false); pending.current = null; }
    }
  }

  async function copy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setStatus(`${label} berhasil disalin.`);
    } catch {
      setStatus("Gagal menyalin. Gunakan tombol Isi login atau salin secara manual.");
    }
  }

  return (
    <>
      <button type="button" className="uat-trigger" aria-label="UAT Helper" aria-haspopup="dialog" aria-controls="uat-dialog" title="UAT Helper" onClick={() => { clear(); dialog.current?.showModal(); }}>
        <svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-3.8-.9L4 21l1.7-4.5A8.5 8.5 0 1 1 21 11.5Z" />
          <path d="M8 10h9M8 14h6" />
        </svg>
      </button>
      <dialog ref={dialog} id="uat-dialog" className="uat-dialog" aria-labelledby="uat-title" onClose={clear}
        onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
        <div className="uat-panel">
          <header className="uat-header">
            <div>
              <h2 id="uat-title">UAT Helper</h2>
              <p>Akun testing Neverfade</p>
            </div>
            <button type="button" className="uat-close" aria-label="Tutup UAT Helper" onClick={close} autoFocus>
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg>
            </button>
          </header>
          {credentials.length === 0 ? (
            <form className="uat-unlock" onSubmit={unlock}>
              <label htmlFor="uat-access">Kode akses UAT</label>
              <input id="uat-access" type="password" autoComplete="off" spellCheck={false} maxLength={128}
                value={code} onChange={(event) => setCode(event.target.value)} required placeholder="Masukkan kode akses" />
              <p>Khusus akun UAT sementara. Akun lama tidak ditampilkan. Aktivitas testing masuk ke database production.</p>
              {error && <p className="uat-error" role="alert">{error}</p>}
              <button type="submit" className="uat-primary" disabled={loading}>{loading ? "Membuka…" : "Buka akun testing"}</button>
            </form>
          ) : (
            <>
              <div className="uat-accounts">
                {Object.keys(modes).map((key) => {
                  const mode = key as Mode;
                  const row = credentials.find((item) => item.mode === mode)!;
                  const meta = modes[mode];
                  return (
                    <section className="uat-account" key={mode} aria-label={meta.label}>
                      <div className="uat-account-heading">
                        <div><h3>{meta.label}</h3><p>{meta.description}</p></div>
                      </div>
                      {row.email && <CopyField label="Email" value={row.email} onCopy={copy} />}
                      <CopyField label="Username" value={row.username} onCopy={copy} />
                      <CopyField label="Password" value={row.password} secret onCopy={copy} />
                      <button type="button" className="uat-fill" onClick={() => { onFill(row.username, row.password); close(); }}>Isi login <span aria-hidden="true">→</span></button>
                    </section>
                  );
                })}
              </div>
              <footer className="uat-footer">
                <p role="status" aria-live="polite">{status || "Hasil testing tersimpan di production. Gunakan akun hanya untuk UAT."}</p>
                <button type="button" className="uat-quiet" onClick={clear}>Kunci lagi</button>
              </footer>
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
