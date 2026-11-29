import AddIcon from '@mui/icons-material/Add';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '@/api/client';
import type { PortalRequest } from '@/api/types';
import { StatusBadge, useFeedback } from '@/design-system';
import { formatDateTime } from '@/lib/format';
import { portalKeys, usePortalHome, usePortalRequests } from './api';
import { RequestDialog, type RequestTarget } from './RequestDialog';

export function ChangesTable({ r }: { r: PortalRequest }) {
  const { t } = useTranslation();
  if (r.changes.length === 0) return null;
  return (
    <Table size="small" aria-label={t('portal.changes')}>
      <TableBody>
        {r.changes.map((c) => (
          <TableRow key={c.field}>
            <TableCell component="th" sx={{ fontWeight: 600, width: '30%' }}>{t(`portal.field.${c.field}`, c.field)}</TableCell>
            {r.kind !== 'ADD_MEMBER' && <TableCell sx={{ color: 'text.secondary', textDecoration: 'line-through' }}>{String(c.old ?? '—')}</TableCell>}
            <TableCell sx={{ fontWeight: 600 }}>{String(c.new ?? '—')}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function PortalRequestsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { toastError } = useFeedback();
  const { data: home } = usePortalHome();
  const { data = [], isLoading } = usePortalRequests();
  const [target, setTarget] = useState<RequestTarget | null>(null);
  const withdraw = useMutation({
    mutationFn: async (id: string) => (await api.post(`/portal/requests/${id}/withdraw`)).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: portalKeys.all }),
    onError: toastError,
  });
  if (home && !home.features.allow_requests) return <Alert severity="info">{t('portal.requestsOff')}</Alert>;
  return (
    <Stack spacing={2}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
        <Box sx={{ flexGrow: 1 }}>
          <Typography variant="h1" component="h1">{t('portal.nav.requests')}</Typography>
          <Typography color="text.secondary">{t('portal.requestsIntro')}</Typography>
        </Box>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setTarget({ kind: 'OTHER' })}>{t('portal.kind.OTHER')}</Button>
      </Stack>
      {isLoading && <LinearProgress />}
      {!isLoading && data.length === 0 && <Typography color="text.secondary">{t('portal.noRequests')}</Typography>}
      {data.map((r) => (
        <Card key={r.id} component="article" aria-label={r.code}>
          <CardContent>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
              <Typography variant="h3" component="h2" sx={{ flexGrow: 1 }}>{t(`portal.kind.${r.kind}`)}{r.member ? ` · ${r.member.name}` : ''}</Typography>
              <StatusBadge status={r.status} />
            </Stack>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{r.code} · {formatDateTime(r.submitted_at)}</Typography>
            <ChangesTable r={r} />
            {r.note && <Typography variant="body2" sx={{ mt: 1, whiteSpace: 'pre-line' }}>{r.note}</Typography>}
            {r.decision_note && (
              <Alert severity={r.status === 'APPROVED' ? 'success' : 'warning'} sx={{ mt: 1.5 }}>
                <strong>{t('portal.officeReply')}:</strong> {r.decision_note}
              </Alert>
            )}
            {r.status === 'PENDING' && (
              <Button size="small" color="inherit" sx={{ mt: 1 }} disabled={withdraw.isPending} onClick={() => withdraw.mutate(r.id)}>{t('portal.withdraw')}</Button>
            )}
          </CardContent>
        </Card>
      ))}
      <RequestDialog target={target} onClose={() => setTarget(null)} />
    </Stack>
  );
}
