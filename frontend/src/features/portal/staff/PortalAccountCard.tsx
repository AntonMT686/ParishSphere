import KeyIcon from '@mui/icons-material/KeyOutlined';
import PrintIcon from '@mui/icons-material/PrintOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CardHeader from '@mui/material/CardHeader';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '@/api/client';
import { useTenantBranding } from '@/api/tenant';
import type { PortalAccount, PortalAccountIssued } from '@/api/types';
import { useCan } from '@/auth/authStore';
import { StatusBadge, useFeedback } from '@/design-system';
import { formatDateTime } from '@/lib/format';

/** Staff card on the family page: give the family a portal login, reset its password, or switch it off. */
export function PortalAccountCard({ familyId, familyName }: { familyId: string; familyName: string }) {
  const { t } = useTranslation();
  const can = useCan();
  const qc = useQueryClient();
  const { toastError, toast, confirm } = useFeedback();
  const { data: branding } = useTenantBranding();
  const key = ['portal-account', familyId];
  const { data: a } = useQuery({ queryKey: key, queryFn: async () => (await api.get<PortalAccount>(`/families/${familyId}/portal-account`)).data });
  const [issued, setIssued] = useState<PortalAccountIssued | null>(null);
  const issue = useMutation({
    mutationFn: async () => (await api.post<PortalAccountIssued>(`/families/${familyId}/portal-account`)).data,
    onSuccess: (x) => { setIssued(x); qc.setQueryData(key, x); },
    onError: toastError,
  });
  const disable = useMutation({
    mutationFn: async () => (await api.post<PortalAccount>(`/families/${familyId}/portal-account/disable`)).data,
    onSuccess: (x) => { qc.setQueryData(key, x); toast(t('portal.staff.disabled')); },
    onError: toastError,
  });
  if (!a) return null;
  const manage = can('family.manage_portal');
  const portalUrl = `${window.location.origin}/login`;
  return (
    <Card sx={{ mb: 2 }}>
      <CardHeader title={t('portal.staff.title')} action={a.exists ? <StatusBadge status={a.is_active ? 'ACTIVE' : 'INACTIVE'} /> : undefined} />
      <CardContent sx={{ pt: 0 }}>
        {!a.exists ? (
          <Typography variant="body2" color="text.secondary">{t('portal.staff.none')}</Typography>
        ) : (
          <Stack spacing={0.5}>
            <Typography variant="body2">{t('portal.staff.loginWith', { code: a.username })}</Typography>
            <Typography variant="body2" color="text.secondary">
              {a.last_login_at ? t('portal.staff.lastLogin', { when: formatDateTime(a.last_login_at) }) : t('portal.staff.neverUsed')}
            </Typography>
          </Stack>
        )}
        {manage && (
          <Stack direction="row" spacing={1} sx={{ mt: 1.5 }} flexWrap="wrap" useFlexGap>
            <Button size="small" variant={a.exists ? 'outlined' : 'contained'} startIcon={<KeyIcon />} disabled={issue.isPending} onClick={() => issue.mutate()}>
              {!a.exists ? t('portal.staff.enable') : a.is_active ? t('portal.staff.reset') : t('portal.staff.reenable')}
            </Button>
            {a.exists && a.is_active && <Button size="small" color="error" onClick={() => void confirm({ title: t('portal.staff.disable'), message: t('portal.staff.disableConfirm'), destructive: true }).then((ok) => ok && disable.mutate())}>{t('portal.staff.disable')}</Button>}
          </Stack>
        )}
      </CardContent>
      <Dialog open={Boolean(issued)} onClose={() => setIssued(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{t('portal.staff.slipTitle')}</DialogTitle>
        <DialogContent>
          <Alert severity="warning" sx={{ mb: 2 }}>{t('portal.staff.onlyOnce')}</Alert>
          <Box id="portal-slip" sx={{ border: 1, borderColor: 'divider', borderRadius: 2, p: 2 }}>
            <Typography variant="subtitle1" fontWeight={700}>{branding?.display_name}</Typography>
            <Typography variant="body2" gutterBottom>{t('portal.staff.slipFor', { name: familyName })}</Typography>
            <Typography variant="body2">{t('portal.staff.slipAddress')}: <strong>{portalUrl}</strong></Typography>
            <Typography variant="body2">{t('portal.familyIdLabel')}: <strong>{issued?.username}</strong></Typography>
            <Typography variant="body2">{t('portal.staff.tempPassword')}: <strong style={{ fontFamily: 'monospace', fontSize: '1.2em' }}>{issued?.temporary_password}</strong></Typography>
            <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 1 }}>{t('portal.staff.slipNote')}</Typography>
          </Box>
        </DialogContent>
        <DialogActions>
          <Button startIcon={<PrintIcon />} onClick={() => window.print()}>{t('portal.staff.print')}</Button>
          <Button variant="contained" onClick={() => setIssued(null)}>{t('common.close')}</Button>
        </DialogActions>
      </Dialog>
    </Card>
  );
}
