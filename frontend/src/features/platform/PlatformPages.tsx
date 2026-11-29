import AddIcon from '@mui/icons-material/AddOutlined';
import ChurchIcon from '@mui/icons-material/ChurchOutlined';
import DioceseIcon from '@mui/icons-material/AccountBalanceOutlined';
import SupportIcon from '@mui/icons-material/SupportAgentOutlined';
import PauseIcon from '@mui/icons-material/PauseCircleOutline';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CardHeader from '@mui/material/CardHeader';
import Grid from '@mui/material/Grid2';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import type { GridColDef } from '@mui/x-data-grid';
import { useDeferredValue, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { DataTable, EmptyState, PageHeader, StatCard, StatusBadge, useFeedback } from '@/design-system';
import { formatDate, formatDateTime } from '@/lib/format';
import {
  PARISH_STATUSES,
  fetchDioceses,
  fetchParishes,
  useAllDioceses,
  useEndSupport,
  useOverview,
  useSupportGrants,
  type Diocese,
  type Parish,
  type SupportGrant,
} from './api';
import { CreateDioceseDialog, CreateParishDialog, SecretDialog } from './dialogs';

export function PlatformOverviewPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data, isLoading } = useOverview();
  const n = (s: string) => data?.by_status[s] ?? 0;
  return (
    <>
      <PageHeader title={t('platform.overview.title')} subtitle={t('platform.overview.subtitle')} />
      <Grid container spacing={2} sx={{ mb: 3 }}>
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard label={t('platform.overview.parishes')} value={data?.parishes ?? 0} icon={<ChurchIcon />} loading={isLoading}
            hint={t('platform.overview.activeHint', { active: n('ACTIVE'), trial: n('TRIAL') })} onClick={() => navigate('/platform/parishes')} />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard label={t('platform.overview.suspended')} value={n('SUSPENDED')} icon={<PauseIcon />} tone="warning" loading={isLoading}
            hint={t('platform.overview.archivedHint', { count: n('ARCHIVED') })} onClick={() => navigate('/platform/parishes?status=SUSPENDED')} />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard label={t('platform.overview.dioceses')} value={data?.dioceses ?? 0} icon={<DioceseIcon />} loading={isLoading}
            onClick={() => navigate('/platform/dioceses')} />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <StatCard label={t('platform.overview.support')} value={data?.active_support_sessions ?? 0} icon={<SupportIcon />}
            tone={data?.active_support_sessions ? 'warning' : 'primary'} loading={isLoading} onClick={() => navigate('/platform/support')} />
        </Grid>
      </Grid>
      <SupportGrantsCard title={t('platform.support.recent')} limit={5} />
    </>
  );
}

export function PlatformParishesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const params = new URLSearchParams(window.location.search);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [diocese, setDiocese] = useState(params.get('diocese') ?? '');
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<Parish | null>(null);
  const { data: dioceses } = useAllDioceses();
  const dq = useDeferredValue(q);
  const filters = { q: dq.trim() || undefined, status: status || undefined, diocese: diocese || undefined };
  const columns: GridColDef<Parish>[] = [
    { field: 'name', headerName: t('platform.parish.name'), flex: 1.3, minWidth: 200 },
    { field: 'code', headerName: t('platform.parish.code'), width: 120 },
    { field: 'subdomain', headerName: t('platform.parish.subdomain'), width: 140, sortable: false },
    { field: 'diocese_name', headerName: t('platform.diocese'), flex: 1, minWidth: 170, sortable: false },
    { field: 'city', headerName: t('platform.parish.city'), width: 130, sortable: false },
    { field: 'status', headerName: t('common.status'), width: 130, sortable: false, renderCell: ({ row }) => <StatusBadge status={row.status} /> },
    { field: 'created_at', headerName: t('common.created'), width: 130, valueFormatter: (v: string) => formatDate(v) },
  ];
  return (
    <>
      <PageHeader title={t('platform.parishes.title')} subtitle={t('platform.parishes.subtitle')}
        actions={<Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>{t('platform.parish.new')}</Button>} />
      <DataTable<Parish>
        queryKey={['platform', 'parishes', filters]}
        fetchPage={(req) => fetchParishes(req, filters)}
        columns={columns}
        onRowClick={(p) => navigate(`/platform/parishes/${p.id}`)}
        initialSort={[{ field: 'name', sort: 'asc' }]}
        emptyTitle={t('platform.parishes.empty')}
        toolbar={
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            <TextField label={t('common.search')} value={q} onChange={(e) => setQ(e.target.value)} sx={{ maxWidth: { sm: 300 } }} />
            <TextField select label={t('platform.diocese')} value={diocese} onChange={(e) => setDiocese(e.target.value)} sx={{ minWidth: 200, maxWidth: { sm: 280 } }}>
              <MenuItem value="">{t('common.all')}</MenuItem>
              {(dioceses ?? []).map((d) => <MenuItem key={d.id} value={d.id}>{d.name}</MenuItem>)}
            </TextField>
            <TextField select label={t('common.status')} value={status} onChange={(e) => setStatus(e.target.value)} sx={{ minWidth: 150, maxWidth: { sm: 180 } }}>
              <MenuItem value="">{t('common.all')}</MenuItem>
              {[...PARISH_STATUSES, 'FAILED'].map((s) => <MenuItem key={s} value={s}>{t(`status.${s}`, { defaultValue: s })}</MenuItem>)}
            </TextField>
          </Stack>
        }
      />
      <CreateParishDialog open={creating} onClose={() => setCreating(false)}
        onCreated={(p) => { setCreating(false); if (p.admin_temporary_password) setCreated(p); else navigate(`/platform/parishes/${p.id}`); }} />
      <SecretDialog secret={created?.admin_temporary_password ?? null} username={created?.admin_username}
        title={t('platform.parish.createdTitle', { parish: created?.name ?? '' })}
        onClose={() => { const id = created?.id; setCreated(null); if (id) navigate(`/platform/parishes/${id}`); }} />
    </>
  );
}

export function PlatformDiocesesPage() {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();
  const dq = useDeferredValue(q);
  const columns: GridColDef<Diocese>[] = [
    { field: 'name', headerName: t('common.name'), flex: 1.3, minWidth: 200 },
    { field: 'code', headerName: t('platform.parish.code'), width: 110 },
    { field: 'bishop_name', headerName: t('platform.bishop'), flex: 1, minWidth: 170, sortable: false },
    { field: 'city', headerName: t('platform.parish.city'), width: 140, sortable: false },
    { field: 'status', headerName: t('common.status'), width: 120, sortable: false, renderCell: ({ row }) => <StatusBadge status={row.status} /> },
  ];
  return (
    <>
      <PageHeader title={t('platform.nav.dioceses')} subtitle={t('platform.diocesesSubtitle')}
        actions={<Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>{t('platform.newDiocese')}</Button>} />
      <DataTable<Diocese>
        queryKey={['platform', 'dioceses', dq]}
        fetchPage={(req) => fetchDioceses(req, dq.trim() || undefined)}
        columns={columns}
        onRowClick={(d) => navigate(`/platform/parishes?diocese=${d.id}`)}
        initialSort={[{ field: 'name', sort: 'asc' }]}
        toolbar={<TextField label={t('common.search')} value={q} onChange={(e) => setQ(e.target.value)} sx={{ maxWidth: { sm: 300 } }} />}
      />
      <CreateDioceseDialog open={creating} onClose={() => setCreating(false)} />
    </>
  );
}

export function PlatformSupportPage() {
  const { t } = useTranslation();
  return (
    <>
      <PageHeader title={t('platform.support.title')} subtitle={t('platform.support.subtitle')} />
      <SupportGrantsCard />
    </>
  );
}

/** Support sessions, newest first, with "End now" for live ones. */
export function SupportGrantsCard({ parishId, title, limit }: { parishId?: string; title?: string; limit?: number }) {
  const { t } = useTranslation();
  const { confirm, toast, toastError } = useFeedback();
  const { data, isLoading } = useSupportGrants(parishId);
  const end = useEndSupport();
  const rows = (data ?? []).slice(0, limit ?? undefined);
  const onEnd = async (g: SupportGrant) => {
    const ok = await confirm({ title: t('platform.support.endTitle'), message: t('platform.support.endMessage', { parish: g.parish_name }), confirmLabel: t('platform.support.end'), destructive: true });
    if (!ok) return;
    try {
      await end.mutateAsync(g.id);
      toast(t('platform.support.ended'));
    } catch (e) {
      toastError(e);
    }
  };
  return (
    <Card>
      {title && <CardHeader title={title} titleTypographyProps={{ variant: 'h3' }} action={limit ? <Link component={RouterLink} to="/platform/support" sx={{ mr: 1 }}>{t('common.viewAll')}</Link> : undefined} />}
      <CardContent sx={{ pt: title ? 0 : 2 }}>
        {!isLoading && rows.length === 0 ? (
          <EmptyState icon={<SupportIcon />} title={t('platform.support.none')} description={t('platform.support.noneHint')} />
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  {!parishId && <TableCell>{t('platform.parish.label')}</TableCell>}
                  <TableCell>{t('platform.support.by')}</TableCell>
                  <TableCell>{t('platform.support.reason')}</TableCell>
                  <TableCell>{t('platform.support.started')}</TableCell>
                  <TableCell>{t('platform.support.endsAt')}</TableCell>
                  <TableCell>{t('common.status')}</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((g) => (
                  <TableRow key={g.id}>
                    {!parishId && (
                      <TableCell><Link component={RouterLink} to={`/platform/parishes/${g.parish_id}`}>{g.parish_name}</Link></TableCell>
                    )}
                    <TableCell>{g.platform_user}</TableCell>
                    <TableCell sx={{ maxWidth: 320 }}><Typography variant="body2" noWrap title={g.reason}>{g.reason}</Typography></TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDateTime(g.used_at ?? g.created_at)}</TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDateTime(g.ended_at ?? g.expires_at)}</TableCell>
                    <TableCell><StatusBadge status={g.state} /></TableCell>
                    <TableCell align="right">
                      {(g.state === 'ACTIVE' || g.state === 'PENDING') && (
                        <Button size="small" color="error" onClick={() => void onEnd(g)}>{t('platform.support.end')}</Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </CardContent>
    </Card>
  );
}
