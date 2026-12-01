import axios from "axios";
import { getActiveOutletId } from "./outlet";

export const TOKEN_KEY = "nfpos_token";

const API_BASE_URL = import.meta.env.VITE_API_URL?.trim() || undefined;
const SHARED_SESSION_TOKEN_KEY = "nf_shared_session_token";
const SHARED_MODE_KEY = "nf_shared_mode";

export class ApiNetworkError extends Error {
  code: string;
  originalMessage: string;

  constructor(code: string, originalMessage: string) {
    super("Gagal terhubung ke server. Coba lagi.");
    this.name = "ApiNetworkError";
    this.code = code;
    this.originalMessage = originalMessage;
  }
}


export type ApiErrorPayload = {
  code?: string;
  message?: string;
  correlationId?: string;
  details?: { field?: string; code?: string; message?: string }[];
};

export type ApiErrorPresentation = {
  status?: number;
  code: string;
  message: string;
  correlationId: string;
  action: "login" | "review" | "refresh" | "retry" | "contact_admin";
};

export function getApiErrorPresentation(error: unknown, fallback = "Permintaan belum dapat diproses."): ApiErrorPresentation {
  const value = error as {
    response?: { status?: number; data?: ApiErrorPayload };
    code?: string;
    message?: string;
  };
  const status = value?.response?.status;
  const payload = value?.response?.data;
  const code = payload?.code ?? value?.code ?? "REQUEST_FAILED";
  const message = payload?.message ?? (error instanceof ApiNetworkError ? error.message : fallback);
  const correlationId = payload?.correlationId ?? "";
  const action = status === 401 ? "login" :
    status === 403 ? "contact_admin" :
    status === 409 ? "refresh" :
    status === 429 || status === 503 || !status ? "retry" : "review";
  return { status, code, message, correlationId, action };
}

export function formatApiError(error: unknown, fallback?: string) {
  const result = getApiErrorPresentation(error, fallback);
  return result.correlationId
    ? `${result.message} (Ref: ${result.correlationId})`
    : result.message;
}

export const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
  timeout: 10000,
});

api.interceptors.request.use((config) => {
  const token =
    localStorage.getItem(TOKEN_KEY) ??
    sessionStorage.getItem(TOKEN_KEY);

  // Password/MFA login is a fresh authentication attempt. Never attach a stale tenant JWT.
  if (token && config.url !== "/api/auth/login") {
    config.headers.Authorization = `Bearer ${token}`;
  }

  // Selection is validated against the authenticated user's outlet assignment on the API.
  // Omitting the header preserves the server-resolved default outlet for older clients.
  const activeOutletId = getActiveOutletId();
  if (activeOutletId && !config.headers.has("X-Outlet-Id") && (
    (config.url?.startsWith("/api/customers/") && config.url.endsWith("/notification-consent")) ||
    config.url === "/api/whatsapp/outbox" || config.url?.startsWith("/api/whatsapp/outbox/") ||
    config.url === "/api/register-shifts" || config.url?.startsWith("/api/register-shifts/") ||
    config.url === "/api/stock-transfers" || config.url?.startsWith("/api/stock-transfers/") ||
    config.url === "/api/products" || config.url?.startsWith("/api/products/") ||
    config.url === "/api/stock-history" || config.url?.startsWith("/api/stock-history/") ||
    config.url?.startsWith("/api/retail/") ||
    config.url === "/api/transactions" || config.url?.startsWith("/api/transactions/") ||
    config.url === "/api/payments/current" || config.url?.startsWith("/api/payments/") ||
    config.url === "/api/products" || config.url?.startsWith("/api/products/") ||
    config.url === "/api/stock-history" || config.url?.startsWith("/api/stock-history/") ||
    config.url?.startsWith("/api/retail/") ||
    config.url?.startsWith("/api/restaurant/") ||
    config.url?.startsWith("/api/laundry/")
  )) {
    config.headers.set("X-Outlet-Id", activeOutletId);
  }

  const method = config.method?.toLowerCase();
  const saleCreation =
    method === "post" &&
    (config.url === "/api/transactions" ||
      config.url === "/api/payments/qris");

  if (
    saleCreation &&
    config.data &&
    typeof config.data === "object" &&
    !Array.isArray(config.data)
  ) {
    const outletId = getActiveOutletId();
    if (outletId && !("outletId" in config.data)) {
      config.data = {
        ...config.data,
        outletId,
      };
    }
  }

  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;

    // Expected proof errors are not expired sessions: keep MFA login or
    // authenticator setup on screen so users can retry safely.
    const path = error?.config?.url;
    const code = error?.response?.data?.code;
    const mfaProofRejected =
      (path === "/api/auth/mfa/enroll" && code === "MFA_PASSWORD_INVALID") ||
      (path === "/api/auth/mfa/confirm" && code === "MFA_INVALID");
    if (status === 401 && path !== "/api/auth/login" && !mfaProofRejected) {
      const sharedSessionActive =
        localStorage.getItem(SHARED_MODE_KEY) === "1" &&
        Boolean(sessionStorage.getItem(SHARED_SESSION_TOKEN_KEY));

      localStorage.removeItem(TOKEN_KEY);
      sessionStorage.removeItem(TOKEN_KEY);

      if (sharedSessionActive) {
        sessionStorage.removeItem(SHARED_SESSION_TOKEN_KEY);
        window.location.replace("/shared-pos?reason=expired");
        return Promise.reject(error);
      }

      window.location.replace("/login");
    }

    if (
      status === 403 &&
      error?.response?.data?.code === "TENANT_SUSPENDED"
    ) {
      localStorage.removeItem(TOKEN_KEY);
      sessionStorage.removeItem(TOKEN_KEY);
      window.dispatchEvent(new Event("tenant-session-invalidated"));
      window.location.replace("/login?reason=suspended");
    }

    if (!error.response) {
      return Promise.reject(
        new ApiNetworkError(
          typeof error?.code === "string" ? error.code : "",
          typeof error?.message === "string" ? error.message : ""
        )
      );
    }

    return Promise.reject(error);
  }
);

export default api;