import { platform, signal, Storage } from "nsh";

const SERVER_URL_STORAGE_KEY = "dsa.serverBaseUrl";

function defaultBaseUrl(): string {
  // Web in a browser serves from the same FastAPI origin; headless web tests without
  // `location.origin` fall back to local 127.0.0.1:8000; Android emulator uses 10.0.2.2.
  if (platform.os === "web") {
    const loc = (globalThis as { location?: { origin?: string } }).location;
    if (loc && typeof loc.origin === "string" && loc.origin && loc.origin !== "null") {
      return "";
    }
    return "http://127.0.0.1:8000";
  }
  if (platform.os === "android") {
    return "http://10.0.2.2:8000";
  }
  return "http://127.0.0.1:8000";
}

export const serverBaseUrl = signal<string>(defaultBaseUrl());

export async function initApiBaseUrl(): Promise<void> {
  try {
    const saved = await Storage.getItem(SERVER_URL_STORAGE_KEY);
    if (saved !== null) {
      serverBaseUrl.set(normalizeBaseUrl(saved));
    }
  } catch {
    // Ignore storage read errors in headless test environments.
  }
}

export async function saveApiBaseUrl(rawUrl: string): Promise<string> {
  const normalized = normalizeBaseUrl(rawUrl);
  serverBaseUrl.set(normalized);
  try {
    if (normalized) {
      await Storage.setItem(SERVER_URL_STORAGE_KEY, normalized);
    } else {
      await Storage.removeItem(SERVER_URL_STORAGE_KEY);
    }
  } catch {
    // Best-effort persistence.
  }
  return normalized;
}

export function normalizeBaseUrl(raw: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  return trimmed.replace(/\/+$/, "");
}

export function resolveApiUrl(path: string): string {
  const base = serverBaseUrl();
  if (!base) return path;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 0, code = "api_error") {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

function extractErrorMessage(payload: unknown, fallback: string): { message: string; code: string } {
  if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    if (typeof obj.message === "string" && obj.message.trim()) {
      return {
        message: obj.message.trim(),
        code: typeof obj.error === "string" ? obj.error : "http_error",
      };
    }
    if (obj.detail && typeof obj.detail === "object") {
      const detail = obj.detail as Record<string, unknown>;
      if (typeof detail.message === "string" && detail.message.trim()) {
        return {
          message: detail.message.trim(),
          code: typeof detail.error === "string" ? detail.error : "http_error",
        };
      }
    }
    if (typeof obj.detail === "string" && obj.detail.trim()) {
      return { message: obj.detail.trim(), code: "http_error" };
    }
  }
  return { message: fallback, code: "http_error" };
}

export async function requestJson<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const url = resolveApiUrl(path);
  const headers: Record<string, string> = {};
  if (init.headers && typeof init.headers === "object" && !Array.isArray(init.headers)) {
    Object.assign(headers, init.headers as Record<string, string>);
  }
  if (init.body && !(init.body instanceof FormData) && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers,
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new ApiError(`无法连接后端服务（${url}）：${detail}`, 0, "network_error");
  }

  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }

  if (!response.ok) {
    const { message, code } = extractErrorMessage(
      parsed,
      `请求失败（HTTP ${response.status}）`,
    );
    throw new ApiError(message, response.status, code);
  }

  return parsed as T;
}
