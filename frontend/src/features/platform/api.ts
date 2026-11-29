import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Page } from '@/api/client';
import type { components } from '@/api/schema';
import type { PageRequest } from '@/design-system';
import { subdomainFromHost } from '@/lib/tenant';
import { platformApi } from './client';

type S = components['schemas'];
export type Overview = S['OverviewOut'];
export type Parish = S['ParishOut'];
export type ParishCreate = S['ParishCreate'];
export type Diocese = S['DioceseOut'];
export type DioceseCreate = S['DioceseCreate'];
export type ParishStats = S['ParishStatsOut'];
export type ParishAdmin = S['ParishAdminOut'];
export type AdminCreated = S['AdminCreatedOut'];
export type PasswordReset = S['PasswordResetOut'];
export type SupportGrant = S['SupportGrantOut'];
export type SupportStart = S['SupportStartOut'];
export type PlatformAudit = S['PlatformAuditOut'];

export const PARISH_STATUSES = ['ACTIVE', 'TRIAL', 'SUSPENDED', 'ARCHIVED'] as const;

export interface ParishFilters {
  q?: string;
  status?: string;
  diocese?: string;
}

export async function fetchParishes(req: PageRequest, f: ParishFilters = {}): Promise<Page<Parish>> {
  return (await platformApi.get<Page<Parish>>('/parishes', { params: { ...req, ...f } })).data;
}

export async function fetchDioceses(req: PageRequest, q?: string): Promise<Page<Diocese>> {
  return (await platformApi.get<Page<Diocese>>('/dioceses', { params: { ...req, q } })).data;
}

export function useOverview() {
  return useQuery({ queryKey: ['platform', 'overview'], queryFn: async () => (await platformApi.get<Overview>('/overview')).data });
}

export function useAllDioceses() {
  return useQuery({
    queryKey: ['platform', 'dioceses', 'all'],
    queryFn: async () => (await platformApi.get<Page<Diocese>>('/dioceses', { params: { size: 100, sort: 'name' } })).data.items,
  });
}

export function useParish(id: string) {
  return useQuery({ queryKey: ['platform', 'parish', id], queryFn: async () => (await platformApi.get<Parish>(`/parishes/${id}`)).data });
}

export function useParishStats(id: string, enabled: boolean) {
  return useQuery({
    queryKey: ['platform', 'parish', id, 'stats'],
    enabled,
    queryFn: async () => (await platformApi.get<ParishStats>(`/parishes/${id}/stats`)).data,
  });
}

export function useParishAdmins(id: string, enabled: boolean) {
  return useQuery({
    queryKey: ['platform', 'parish', id, 'admins'],
    enabled,
    queryFn: async () => (await platformApi.get<ParishAdmin[]>(`/parishes/${id}/admins`)).data,
  });
}

export function useParishAudit(id: string) {
  return useQuery({
    queryKey: ['platform', 'parish', id, 'audit'],
    queryFn: async () => (await platformApi.get<PlatformAudit[]>(`/parishes/${id}/audit`, { params: { limit: 30 } })).data,
  });
}

export function useSupportGrants(parishId?: string) {
  return useQuery({
    queryKey: ['platform', 'support', parishId ?? 'all'],
    queryFn: async () =>
      (await platformApi.get<SupportGrant[]>('/support', { params: { parish: parishId, limit: parishId ? 20 : 100 } })).data,
    refetchInterval: 30_000,
  });
}

/** Invalidate everything the console shows about parishes after a change. */
export function useRefreshPlatform() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['platform'] });
}

export function useEndSupport() {
  const refresh = useRefreshPlatform();
  return useMutation({
    mutationFn: async (grantId: string) => (await platformApi.post<SupportGrant>(`/support/${grantId}/end`)).data,
    onSuccess: () => void refresh(),
  });
}

/**
 * Where the support link opens: the parish's own address on the domain the console is served from (on a
 * bare `localhost` development server, the same origin with the parish code).
 */
export function supportLink(start: SupportStart, parish: Pick<Parish, 'code' | 'subdomain'>): string {
  const code = encodeURIComponent(start.code);
  if (isBareLocal(window.location.hostname)) {
    return `${window.location.origin}/support#code=${code}&parish=${encodeURIComponent(parish.code)}`;
  }
  return `${window.location.protocol}//${parishHost(parish.subdomain)}/support#code=${code}`;
}

function isBareLocal(hostname: string): boolean {
  return hostname === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(hostname);
}

/** Host name of a parish site, derived from the host the console is served on. */
export function parishHost(subdomain: string): string {
  const { hostname, port } = window.location;
  if (isBareLocal(hostname)) return `${hostname}${port ? `:${port}` : ''}`;
  // The console may be opened on the bare domain or on a parish address: strip a parish label.
  const base = subdomainFromHost(hostname)
    ? hostname.split('.').slice(1).join('.')
    : hostname.replace(/^(www|platform|admin|app)\./, '');
  return `${subdomain}.${base}${port ? `:${port}` : ''}`;
}

/** Address of the parish's own sign-in page. */
export function parishSiteUrl(subdomain: string, code: string): string {
  const { hostname, protocol, origin } = window.location;
  if (isBareLocal(hostname)) return `${origin}/login?parish=${code}`;
  return `${protocol}//${parishHost(subdomain)}/login`;
}
