import Alert from '@mui/material/Alert';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CardHeader from '@mui/material/CardHeader';
import Grid from '@mui/material/Grid2';
import LinearProgress from '@mui/material/LinearProgress';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { GridColDef } from '@mui/x-data-grid';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useNavigate, useParams } from 'react-router-dom';
import { api, type Page } from '@/api/client';
import type { PortalRequest } from '@/api/types';
import { DataTable, PageHeader, StatusBadge } from '@/design-system';
import { ApprovalSection } from '@/features/activities/shared';
import { formatDateTime } from '@/lib/format';
import { ChangesTable } from '../PortalRequestsPage';

const STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'RETURNED', 'WITHDRAWN'];

/** Staff: corrections families asked for from the member portal. */
export function PortalRequestsListPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [status, setStatus] = useState('PENDING');
  const columns: GridColDef<PortalRequest>[] = [
    { field: 'code', headerName: t('portal.staff.request'), width: 130, sortable: false },
    { field: 'family', headerName: t('people.family'), flex: 1, minWidth: 180, sortable: false, valueGetter: (_v, r) => `${r.family.name} (${r.family_code})` },
    { field: 'kind', headerName: t('portal.staff.what'), flex: 1, minWidth: 200, sortable: false,
      valueGetter: (_v, r) => `${t(`portal.kind.${r.kind}`)}${r.member ? ` · ${r.member.name}` : ''}` },
    { field: 'submitted_at', headerName: t('portal.staff.received'), width: 170, sortable: false, valueFormatter: (v: string) => formatDateTime(v) },
    { field: 'status', headerName: t('common.status'), width: 130, sortable: false, renderCell: ({ row }) => <StatusBadge status={row.status} /> },
  ];
  return (
    <>
      <PageHeader title={t('portal.staff.requestsTitle')} subtitle={t('portal.staff.requestsSubtitle')} breadcrumbs={[{ label: t('nav.people') }, { label: t('portal.staff.requestsTitle') }]} />
      <DataTable<PortalRequest>
        queryKey={['portal-requests', status]}
        fetchPage={async (req) => (await api.get<Page<PortalRequest>>('/portal-requests', { params: { ...req, status: status || undefined } })).data}
        columns={columns}
        onRowClick={(r) => navigate(`/portal-requests/${r.id}`)}
        emptyTitle={t('portal.staff.noRequests')}
        toolbar={
          <TextField select label={t('common.status')} value={status} onChange={(e) => setStatus(e.target.value)} sx={{ maxWidth: 220 }}>
            <MenuItem value="">{t('common.all')}</MenuItem>
            {STATUSES.map((s) => <MenuItem key={s} value={s}>{t(`status.${s}`)}</MenuItem>)}
          </TextField>
        }
      />
    </>
  );
}

export function PortalRequestPage() {
  const { t } = useTranslation();
  const { requestId = '' } = useParams();
  const qc = useQueryClient();
  const key = ['portal-requests', 'one', requestId];
  const { data: r, isLoading, error } = useQuery({ queryKey: key, queryFn: async () => (await api.get<PortalRequest>(`/portal-requests/${requestId}`)).data });
  if (isLoading) return <LinearProgress />;
  if (error || !r) return <Alert severity="warning">{t('portal.staff.notFound')}</Alert>;
  const refresh = () => void qc.invalidateQueries({ queryKey: ['portal-requests'] });
  return (
    <>
      <PageHeader title={`${t(`portal.kind.${r.kind}`)}${r.member ? ` · ${r.member.name}` : ''}`} subtitle={`${r.code} · ${formatDateTime(r.submitted_at)}`}
        breadcrumbs={[{ label: t('portal.staff.requestsTitle'), to: '/portal-requests' }, { label: r.code }]} />
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, lg: 7 }}>
          <Card sx={{ mb: 2 }}>
            <CardHeader title={<Link component={RouterLink} to={`/families/${r.family.id}`}>{r.family.name} ({r.family_code})</Link>} action={<StatusBadge status={r.status} />} />
            <CardContent sx={{ pt: 0 }}>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{t('portal.staff.compare')}</Typography>
              <ChangesTable r={r} />
              {r.note && <Alert severity="info" icon={false} sx={{ mt: 2, whiteSpace: 'pre-line' }}><strong>{t('portal.staff.familyNote')}:</strong> {r.note}</Alert>}
              {r.decision_note && <Alert severity="success" icon={false} sx={{ mt: 2 }}><strong>{t('portal.officeReply')}:</strong> {r.decision_note}</Alert>}
              {r.status === 'PENDING' && <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 2 }}>{t('portal.staff.applyHint')}</Typography>}
            </CardContent>
          </Card>
        </Grid>
        <Grid size={{ xs: 12, lg: 5 }}>
          {r.approval_id && <ApprovalSection entityType="PORTAL_REQUEST" entityId={r.id} onChange={refresh} />}
        </Grid>
      </Grid>
    </>
  );
}
