import axios, { AxiosError } from 'axios';
import { create } from 'zustand';
import { ApiError, type ApiErrorBody } from '@/api/client';
import type { components } from '@/api/schema';

type S = components['schemas'];
export type PlatformUser = S['PlatformUserOut'];
type TokenOut = S['PlatformTokenOut'];

/**
 * The platform console talks to `/api/v1/platform` with its own bearer token, separate from any parish
 * sign-in. The token is kept for the browser tab (sessionStorage), renewed while the console is in use
 * and refused by the server 12 hours after the password was entered.
 */
const KEY = 'ps.platform';
interface Stored {
  token: string;
  expiresAt: number;
}

function load(): Stored | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    const s = raw ? (JSON.parse(raw) as Stored) : null;
    return s && s.expiresAt > Date.now() ? s : null;
  } catch {
    return null;
  }
}

function save(s: Stored | null) {
  try {
    if (s) window.sessionStorage.setItem(KEY, JSON.stringify(s));
    else window.sessionStorage.removeItem(KEY);
  } catch {
    /* storage unavailable: the token lives in memory only */
  }
}

interface PlatformAuth {
  token: string | null;
  expiresAt: number;
  user: PlatformUser | null;
  ended: 'expired' | null;
  login: (email: string, password: string) => Promise<void>;
  loadMe: () => Promise<void>;
  renew: () => Promise<void>;
  logout: (ended?: 'expired' | null) => void;
}

const initial = load();

export const usePlatformAuth = create<PlatformAuth>((set, get) => ({
  token: initial?.token ?? null,
  expiresAt: initial?.expiresAt ?? 0,
  user: null,
  ended: null,
  login: async (email, password) => {
    const { data } = await platformApi.post<TokenOut>('/auth/login', { email, password });
    const s = { token: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
    save(s);
    set({ ...s, ended: null });
    await get().loadMe();
  },
  loadMe: async () => {
    const { data } = await platformApi.get<PlatformUser>('/auth/me');
    set({ user: data });
  },
  renew: async () => {
    const { data } = await platformApi.post<TokenOut>('/auth/renew');
    const s = { token: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
    save(s);
    set(s);
  },
  logout: (ended = null) => {
    save(null);
    set({ token: null, expiresAt: 0, user: null, ended });
  },
}));

export const platformApi = axios.create({ baseURL: '/api/v1/platform', timeout: 120_000 });

platformApi.interceptors.request.use((config) => {
  const { token } = usePlatformAuth.getState();
  if (token) config.headers.set('Authorization', `Bearer ${token}`);
  return config;
});

platformApi.interceptors.response.use(
  (r) => r,
  (err: AxiosError<ApiErrorBody>) => {
    const body = err.response?.data?.error;
    const e = body
      ? new ApiError(err.response!.status, body.code, body.message, body.details, body.trace_id)
      : new ApiError(err.response?.status ?? 0, 'NETWORK_ERROR', err.message);
    if (e.status === 401 && !err.config?.url?.endsWith('/auth/login') && usePlatformAuth.getState().token) {
      usePlatformAuth.getState().logout('expired');
    }
    return Promise.reject(e);
  },
);
