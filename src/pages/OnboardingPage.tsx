import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import AppShell from "../components/layout/AppShell";
import api from "../lib/api";

type SetupStep = {
  id: string;
  title: string;
  description: string;
  actionPath: string;
  required: boolean;
  complete: boolean;
};
type Setup = {
  tenantId: string;
  mode: "live" | "demo";
  businessType: string;
  completedRequired: number;
  totalRequired: number;
  requiredStepsComplete: boolean;
  steps: SetupStep[];
};

function errorText(error: unknown) {
  if (error && typeof error === "object" && "response" in error) {
    const body = (error as { response?: { data?: { message?: string } } }).response?.data;
    if (body?.message) return body.message;
  }
  return "Checklist belum dapat dimuat. Coba lagi.";
}

export default function OnboardingPage() {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<"all" | "pending" | "complete">("all");

  useEffect(() => {
    let active = true;
    void api
      .get<Setup>("/api/tenant/onboarding")
      .then((response) => {
        if (active) {
          setSetup(response.data);
          setError("");
        }
      })
      .catch((cause) => {
        if (active) setError(errorText(cause));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function refresh() {
    setLoading(true);
    try {
      const response = await api.get<Setup>("/api/tenant/onboarding");
      setSetup(response.data);
      setError("");
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setLoading(false);
    }
  }

  const steps = setup?.steps ?? [];
  const totalSteps = steps.length;
  const completedSteps = steps.filter((step) => step.complete).length;
  const pendingRequired = Math.max(0, (setup?.totalRequired ?? 0) - (setup?.completedRequired ?? 0));
  const progressPercent = setup
    ? setup.totalRequired > 0
      ? Math.max(0, Math.min(100, Math.round((setup.completedRequired / setup.totalRequired) * 100)))
      : setup.requiredStepsComplete ? 100 : 0
    : 0;
  const filters = [
    { id: "all", label: "Semua", count: totalSteps },
    { id: "pending", label: "Perlu dilengkapi", count: totalSteps - completedSteps },
    { id: "complete", label: "Selesai", count: completedSteps },
  ] as const;
  const filteredSteps = steps.filter((step) =>
    filter === "all" || (filter === "pending" ? !step.complete : step.complete)
  );

  return (
    <AppShell>
      <section className="content-section active setup-page" aria-label="Checklist setup usaha">
        <div className="section-header setup-header">
          <div>
            <h1 className="section-title">Setup Usaha</h1>
            <p className="section-sub">Lengkapi data usaha untuk memulai operasional.</p>
          </div>
          <div className="setup-header-actions">
            {setup && (
              <span className={`setup-mode-pill is-${setup.mode}`}>
                {setup.mode === "demo" ? "Mode Demo" : "Mode Live"}
              </span>
            )}
            <button className="btn-secondary" type="button" onClick={() => void refresh()} disabled={loading}>
              {loading ? "Memuat..." : "Periksa Lagi"}
            </button>
          </div>
        </div>

        {error && (
          <div role="alert" className="setup-alert is-error">
            <strong>Gagal memuat checklist</strong>
            <span>{error}{setup ? " Data terakhir masih ditampilkan." : ""}</span>
          </div>
        )}

        {loading && !setup && (
          <div className="setup-skeleton-grid" role="status">
            <span className="sr-only">Memuat checklist usaha</span>
            <div className="setup-skeleton-hero" />
            <div className="setup-skeleton-row" />
            <div className="setup-skeleton-row" />
          </div>
        )}

        {setup && (
          <>
            <div className="setup-hero-card" aria-busy={loading}>
              <div className="setup-hero-top">
                <div className="setup-hero-body">
                  <span className="setup-hero-kicker">Kesiapan usaha</span>
                  <h2 className="setup-hero-title">{setup.completedRequired} dari {setup.totalRequired} langkah wajib</h2>
                  <p className="setup-hero-copy">
                    {setup.requiredStepsComplete
                      ? "Semua langkah wajib telah selesai."
                      : `${pendingRequired} langkah wajib masih perlu dilengkapi.`}
                  </p>
                </div>
                <strong className="setup-progress-number" aria-hidden="true">{progressPercent}%</strong>
              </div>
              <progress className="setup-progress-track" aria-label="Progres setup" value={progressPercent} max={100} />
              <div className="setup-hero-footer">
                <span>{completedSteps} dari {totalSteps} langkah keseluruhan selesai</span>
                <span className={`setup-status-badge ${setup.requiredStepsComplete ? "is-complete" : "is-required"}`}>
                  {setup.requiredStepsComplete ? "Setup dasar lengkap" : "Belum lengkap"}
                </span>
              </div>
            </div>

            <div role="note" className="setup-notice">
              {setup.mode === "demo"
                ? "Tenant demo menggunakan data contoh. Status checklist bukan persetujuan rilis production; QRIS demo tetap nonaktif."
                : "Checklist setup dasar bukan sertifikasi kesiapan production atau aktivasi payment gateway."}
            </div>

            <div className="setup-toolbar">
              <h2>Checklist usaha</h2>
              <div className="setup-filter-group" role="group" aria-label="Filter langkah setup">
                {filters.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={filter === item.id}
                    className={`setup-filter-btn ${filter === item.id ? "is-active" : ""}`}
                    onClick={() => setFilter(item.id)}
                  >
                    {item.label} ({item.count})
                  </button>
                ))}
              </div>
            </div>

            <div className="setup-steps-list">
              {filteredSteps.length === 0 ? (
                <div className="setup-empty-card" role="status">
                  <strong>{filter === "pending" ? "Tidak ada langkah tersisa" : filter === "complete" ? "Belum ada langkah selesai" : "Belum ada checklist"}</strong>
                  {filter !== "all" && (
                    <button type="button" className="btn-secondary" onClick={() => setFilter("all")}>Lihat semua langkah</button>
                  )}
                </div>
              ) : (
                filteredSteps.map((step) => {
                  const statusTone = step.complete ? "is-complete" : step.required ? "is-required" : "is-optional";
                  const statusLabel = step.complete ? "Selesai" : step.required ? "Wajib" : "Opsional";
                  return (
                    <article className={`setup-step-card ${statusTone}`} key={step.id}>
                      <span className="setup-step-index" aria-hidden="true">{step.complete ? "✓" : "○"}</span>
                      <div className="setup-step-body">
                        <h3 className="setup-step-title">{step.title}</h3>
                        <p className="setup-step-desc">{step.description}</p>
                        <span className={`setup-status-badge ${statusTone}`}>{statusLabel}</span>
                      </div>
                      {!step.complete && step.actionPath.startsWith("/") && !step.actionPath.startsWith("//") && (
                        <Link className={`${step.required ? "btn-primary" : "btn-secondary"} setup-action-link`} to={step.actionPath}>
                          Buka pengaturan <span aria-hidden="true">→</span>
                        </Link>
                      )}
                    </article>
                  );
                })
              )}
            </div>
          </>
        )}
      </section>
    </AppShell>
  );
}
