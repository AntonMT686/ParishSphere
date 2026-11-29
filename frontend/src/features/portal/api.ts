import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import type { PortalDonations, PortalFamily, PortalHome, PortalNotice, PortalRequest } from '@/api/types';

export const portalKeys = {
  all: ['portal'] as const,
  home: ['portal', 'home'] as const,
  family: ['portal', 'family'] as const,
  notices: ['portal', 'notices'] as const,
  donations: ['portal', 'donations'] as const,
  requests: ['portal', 'requests'] as const,
};

const get = <T,>(url: string) => async () => (await api.get<T>(url)).data;

export const usePortalHome = () => useQuery({ queryKey: portalKeys.home, queryFn: get<PortalHome>('/portal/home') });
export const usePortalFamily = () => useQuery({ queryKey: portalKeys.family, queryFn: get<PortalFamily>('/portal/family') });
export const usePortalNotices = () => useQuery({ queryKey: portalKeys.notices, queryFn: get<PortalNotice[]>('/portal/notices') });
export const usePortalNotice = (id: string) =>
  useQuery({ queryKey: [...portalKeys.notices, id], queryFn: get<PortalNotice>(`/portal/notices/${id}`) });
export const usePortalDonations = (enabled = true) =>
  useQuery({ queryKey: portalKeys.donations, queryFn: get<PortalDonations>('/portal/donations'), enabled });
export const usePortalRequests = () =>
  useQuery({ queryKey: portalKeys.requests, queryFn: get<PortalRequest[]>('/portal/requests') });

/** Pick the Tamil text when the reader chose Tamil and it exists. */
export function pick(en: string | null | undefined, ta: string | null | undefined, lang: string): string {
  return (lang.startsWith('ta') && ta ? ta : en) ?? '';
}
