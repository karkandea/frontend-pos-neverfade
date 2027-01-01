import axios from "axios";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";

import {
  flushLoginFailureTelemetry,
  reportLoginFailure,
} from "../lib/loginTelemetry";
import { useAuthStore } from "../stores/auth";
import UatCredentialHelper from "../components/uat/UatCredentialHelper";
import { useTenantContextStore } from "../stores/tenantContext";

type LoginLocationState = {
  returnTo?: string;
};

function safeReturnPath(value: unknown) {
  if (
    typeof value === "string" &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.startsWith("/login")
  ) {
    return value;
  }

  return null;
}

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const login = useAuthStore((s) => s.login);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [mfaCode, setMfaCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(
    searchParams.get("reason") === "suspended"
      ? "Tenant sedang ditangguhkan. Hubungi administrator platform."
      : ""
  );

  useEffect(() => {
    void flushLoginFailureTelemetry();
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();

    setLoading(true);
    setError("");
    const startedAt = performance.now();

    try {
      await login(username, password, rememberMe,
        mfaRequired && !useRecovery ? mfaCode.trim() : undefined,
        mfaRequired && useRecovery ? mfaCode.trim() : undefined);
      const authState = useAuthStore.getState();
      const token = authState.token;
      const user = authState.user;

      if (!token) {
        throw new Error("Token login tidak tersedia.");
      }

      await useTenantContextStore.getState().restore(token);

      const tenantContextState = useTenantContextStore.getState();
      if (
        tenantContextState.loadedForToken !== token ||
        !tenantContextState.context
      ) {
        return;
      }

      const returnTo = safeReturnPath(
        (location.state as LoginLocationState | null)?.returnTo
      );

      navigate(
        returnTo ?? (user?.role === "dapur" ? "/dapur" : user?.role === "laundry_operator" ? "/laundry/antrean" : user?.role === "kasir" ? "/kasir" : "/produk"),
        { replace: true }
      );
    } catch (error: unknown) {
      const errorCode = axios.isAxiosError<{ code?: string }>(error)
        ? error.response?.data?.code : undefined;
      if (errorCode === "MFA_REQUIRED") {
        setMfaRequired(true);
        setError("");
        return;
      }
      if (errorCode === "MFA_INVALID" || errorCode === "MFA_REPLAY_DENIED" ||
          errorCode === "MFA_RATE_LIMIT") setMfaRequired(true);
      void reportLoginFailure(
        error,
        performance.now() - startedAt
      );

      const apiMessage =
        axios.isAxiosError<{
          error?: string;
          message?: string;
          code?: string;
        }>(error)
          ? error.response?.data?.message ??
            error.response?.data?.error
          : undefined;

      const message =
        error instanceof Error
          ? error.message
          : undefined;

      setError(
        apiMessage ??
          message ??
          "Login gagal."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div id="page-login" className="page active">
      <div className="login-bg">
        <div className="login-grid-overlay"></div>
      </div>

      <div className="login-container">
        <div className="login-brand">
          <div className="logo-text-wrap">
            <span className="logo-never">NEVER</span>
            <span className="logo-fade">FADE.</span>
          </div>

          <div className="brand-tagline-login">
            Business Management Suite
          </div>
        </div>

        <div className="login-card">
          <div className="login-header">
            <h1>Selamat Datang</h1>
            <p>Masuk ke akun Anda untuk melanjutkan</p>
          </div>

          <form className="login-form" onSubmit={handleSubmit}>
            <div className="form-group">
              <label htmlFor="login-username">Username</label>

              <div className="input-wrapper">
                <svg
                  className="input-icon"
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                >
                  <circle cx="12" cy="8" r="4" />
                  <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
                </svg>

                <input
                  id="login-username"
                  type="text"
                  autoComplete="username"
                  name="username"
                  spellCheck={false}
                  placeholder="Masukkan username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>
            </div>

            <div className="form-group">
              <label htmlFor="login-password">Password</label>

              <div className="input-wrapper">
                <svg
                  className="input-icon"
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                >
                  <rect
                    x="3"
                    y="11"
                    width="18"
                    height="11"
                    rx="2"
                  />

                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>

                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  name="password"
                  placeholder="Masukkan password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />

                <button
                  type="button"
                  className="toggle-password"
                  id="toggle-pw"
                  aria-label={
                    showPassword
                      ? "Sembunyikan password"
                      : "Tampilkan password"
                  }
                  onClick={() => setShowPassword((v) => !v)}
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  >
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                </button>
              </div>
            </div>

            {mfaRequired && (
              <div className="form-group">
                <label htmlFor="login-mfa-code">
                  {useRecovery ? "Kode pemulihan MFA" : "Kode autentikator (6 digit)"}
                </label>
                <div className="input-wrapper">
                  <input
                    id="login-mfa-code"
                    type="text"
                    inputMode={useRecovery ? "text" : "numeric"}
                    autoComplete={useRecovery ? "off" : "one-time-code"}
                    autoFocus
                    maxLength={useRecovery ? 20 : 6}
                    value={mfaCode}
                    onChange={(event) => setMfaCode(event.target.value.trim())}
                    placeholder={useRecovery ? "Kode pemulihan sekali pakai" : "000000"}
                    required
                  />
                </div>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    setUseRecovery((value) => !value);
                    setMfaCode("");
                    setError("");
                  }}
                >
                  {useRecovery ? "Gunakan kode autentikator" : "Gunakan kode pemulihan"}
                </button>
              </div>
            )}

            <div className="login-options">
              <label className="checkbox-label">
                <input
                  id="remember-me"
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />

                <span className="checkbox-custom"></span>

                Ingat saya
              </label>
            </div>

            <button
              id="btn-login"
              className="btn-primary btn-full"
              type="submit"
              disabled={loading}
            >
              <span>
                {loading ? "Masuk…" : "Masuk"}
              </span>

              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M5 12h14" />
                <path d="M12 5l7 7-7 7" />
              </svg>
            </button>

            <div
              id="login-error"
              className={`login-error ${error ? "" : "hidden"}`}
              role="alert"
            >
              {error}
            </div>
          </form>
        </div>

        {import.meta.env.VITE_UAT_HELPER_ENABLED === "true" && (
          <UatCredentialHelper onFill={(uatUsername, uatPassword) => {
            setUsername(uatUsername);
            setPassword(uatPassword);
            setMfaRequired(false);
            setMfaCode("");
            setUseRecovery(false);
            setRememberMe(false);
            setShowPassword(false);
            setError("");
          }} />
        )}

        {!import.meta.env.PROD && (
          <div className="login-footer">
            Demo: owner/owner123 · admin/admin123 · kasir/kasir123
          </div>
        )}
      </div>
    </div>
  );
}
