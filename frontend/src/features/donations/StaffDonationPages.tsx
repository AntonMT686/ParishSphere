import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/EditOutlined';
import LaunchIcon from '@mui/icons-material/Launch';
import SettingsIcon from '@mui/icons-material/SettingsOutlined';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CardHeader from '@mui/material/CardHeader';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import Grid from '@mui/material/Grid2';
import IconButton from '@mui/material/IconButton';
import LinearProgress from '@mui/material/LinearProgress';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import type { GridColDef } from '@mui/x-data-grid';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useNavigate, useParams } from 'react-router-dom';
import { api, type Page } from '@/api/client';
import type { DonationDetail, DonationPurposeAdmin, DonationRow, DonationSettings } from '@/api/types';
import { useCan } from '@/auth/authStore';
import { DataTable, PageHeader, StatusBadge, useFeedback } from '@/design-system';
import { inr, useAccounts, useCategories } from '@/features/finance/api';
import { OrgUnitPicker } from '@/features/org/pickers';
import { formatDateTime } from '@/lib/format';

const STATUSES = ['PAID', 'CREATED', 'PROCESSING', 'FAILED', 'REFUNDED'];

/** Finance → Online donations: every checkout, its gateway status and the ledger entry it produced. */
export function DonationsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const can = useCan();
  const [status, setStatus] = useState('PAID');
  const [q, setQ] = useState('');
  const columns: GridColDef<DonationRow>[] = [
    { field: 'code', headerName: t('donations.code'), width: 150 },
    { field: 'created_at', headerName: t('donations.date'), width: 170, valueFormatter: (v: string) => formatDateTime(v) },
    { field: 'donor', headerName: t('donations.donor'), flex: 1, minWidth: 180, sortable: false },
    { field: 'purpose', headerName: t('donate.purpose'), flex: 1, minWidth: 160, sortable: false },
    { field: 'amount', headerName: t('finance.amount'), width: 130, align: 'right', headerAlign: 'right', valueFormatter: (v: string) => inr(v) },
    { field: 'channel', headerName: t('donations.channel'), width: 110, sortable: false, valueFormatter: (v: string) => t(`donations.channels.${v}`) },
    { field: 'status', headerName: t('common.status'), width: 130, sortable: false, renderCell: ({ row }) => <StatusBadge status={row.status} /> },
  ];
  return (
    <>
      <PageHeader title={t('donations.title')} subtitle={t('donations.subtitle')} breadcrumbs={[{ label: t('nav.finance') }, { label: t('donations.title') }]}
        actions={
          <Stack direction="row" spacing={1}>
            <Button startIcon={<LaunchIcon />} component="a" href="/donate" target="_blank" rel="noopener">{t('donations.publicPage')}</Button>
            {can('donation.configure') && <Button startIcon={<SettingsIcon />} component={RouterLink} to="/finance/donations/settings">{t('donations.settings')}</Button>}
          </Stack>
        } />
      <DataTable<DonationRow>
        queryKey={['donations', status, q]}
        fetchPage={async (req) => (await api.get<Page<DonationRow>>('/donations', { params: { ...req, status: status || undefined, q: q || undefined } })).data}
        columns={columns}
        onRowClick={(d) => navigate(`/finance/donations/${d.id}`)}
        initialSort={[{ field: 'created_at', sort: 'desc' }]}
        emptyTitle={t('donations.none')}
        toolbar={
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5}>
            <TextField label={t('common.search')} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('donations.searchHint')} sx={{ maxWidth: { md: 300 } }} />
            <TextField select label={t('common.status')} value={status} onChange={(e) => setStatus(e.target.value)} sx={{ maxWidth: { md: 200 } }}>
              <MenuItem value="">{t('common.all')}</MenuItem>
              {STATUSES.map((s) => <MenuItem key={s} value={s}>{t(`status.${s}`)}</MenuItem>)}
            </TextField>
          </Stack>
        }
      />
    </>
  );
}

function Row({ label, value }: { label: string; value?: React.ReactNode }) {
  if (value === null || value === undefined || value === '') return null;
  return (
    <TableRow>
      <TableCell component="th" sx={{ color: 'text.secondary', width: '40%', borderBottom: 0, py: 0.75 }}>{label}</TableCell>
      <TableCell sx={{ borderBottom: 0, py: 0.75, wordBreak: 'break-all' }}>{value}</TableCell>
    </TableRow>
  );
}

export function DonationDetailPage() {
  const { t } = useTranslation();
  const { donationId = '' } = useParams();
  const { data: d, isLoading, error } = useQuery({ queryKey: ['donations', 'one', donationId], queryFn: async () => (await api.get<DonationDetail>(`/donations/${donationId}`)).data });
  if (isLoading) return <LinearProgress />;
  if (error || !d) return <Alert severity="warning">{t('donate.notFound')}</Alert>;
  return (
    <>
      <PageHeader title={`${d.code} · ${inr(d.amount)}`} subtitle={`${d.purpose} · ${d.donor}`}
        breadcrumbs={[{ label: t('donations.title'), to: '/finance/donations' }, { label: d.code }]} actions={<StatusBadge status={d.status} />} />
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, md: 6 }}>
          <Card>
            <CardHeader title={t('donations.gift')} />
            <CardContent sx={{ pt: 0 }}>
              <Table size="small"><TableBody>
                <Row label={t('donations.donor')} value={d.donor} />
                <Row label={t('donate.email')} value={d.donor_email} />
                <Row label={t('donate.phone')} value={d.donor_phone} />
                <Row label={t('donations.family')} value={d.family && d.family_id ? <Link component={RouterLink} to={`/families/${d.family_id}`}>{d.family}</Link> : null} />
                <Row label={t('donations.organisation')} value={d.organisation} />
                <Row label={t('donate.message')} value={d.message} />
                <Row label={t('donations.channel')} value={t(`donations.channels.${d.channel}`)} />
                <Row label={t('donations.created')} value={formatDateTime(d.created_at)} />
                <Row label={t('donations.paidAt')} value={d.paid_at ? formatDateTime(d.paid_at) : null} />
                <Row label={t('donations.refunded')} value={Number(d.refunded_amount) > 0 ? inr(d.refunded_amount) : null} />
                <Row label={t('donations.failure')} value={d.failure_reason} />
                <Row label={t('donations.ledger')} value={d.transaction_id ? <Link component={RouterLink} to={`/finance/transactions/${d.transaction_id}`}>{d.transaction_code}</Link> : null} />
              </TableBody></Table>
            </CardContent>
          </Card>
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <Card sx={{ mb: 2 }}>
            <CardHeader title={t('donations.gateway')} subheader={d.gateway === 'TEST' ? t('donations.testGateway') : 'Razorpay'} />
            <CardContent sx={{ pt: 0 }}>
              <Table size="small"><TableBody>
                <Row label={t('donations.orderId')} value={d.gateway_order_id} />
                <Row label={t('donations.paymentId')} value={d.gateway_payment_id} />
                <Row label={t('donations.method')} value={d.payment_method?.toUpperCase()} />
              </TableBody></Table>
            </CardContent>
          </Card>
          <Card>
            <CardHeader title={t('donations.events')} />
            <CardContent sx={{ pt: 0 }}>
              {d.events.length === 0 && <Typography variant="body2" color="text.secondary">{t('donations.noEvents')}</Typography>}
              {d.events.map((e, i) => (
                <Typography key={i} variant="body2" sx={{ mb: 0.5 }}>{formatDateTime(e.received_at)} · <strong>{e.event_type}</strong> → {e.outcome}</Typography>
              ))}
            </CardContent>
          </Card>
        </Grid>
      </Grid>
    </>
  );
}

// ============================================================================ settings
interface SettingsForm {
  enabled: boolean; gateway: string; razorpay_key_id: string; razorpay_key_secret: string; razorpay_webhook_secret: string;
  account_id: string; public_enabled: boolean; allow_anonymous: boolean; min_amount: string; max_amount: string; receipt_note: string;
}

export function DonationSettingsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { toast, toastError } = useFeedback();
  const { data: s } = useQuery({ queryKey: ['donation-settings'], queryFn: async () => (await api.get<DonationSettings>('/donation-settings')).data });
  const { data: accounts = [] } = useAccounts();
  const [f, setF] = useState<SettingsForm | null>(null);
  useEffect(() => {
    if (s) setF({ enabled: s.enabled, gateway: s.gateway, razorpay_key_id: s.razorpay_key_id ?? '', razorpay_key_secret: '', razorpay_webhook_secret: '',
      account_id: s.account_id ?? '', public_enabled: s.public_enabled, allow_anonymous: s.allow_anonymous, min_amount: String(s.min_amount),
      max_amount: String(s.max_amount), receipt_note: s.receipt_note ?? '' });
  }, [s]);
  const save = useMutation({
    mutationFn: async (x: SettingsForm) => (await api.put<DonationSettings>('/donation-settings', {
      ...x, account_id: x.account_id || null, razorpay_key_id: x.razorpay_key_id || null, receipt_note: x.receipt_note || null,
      razorpay_key_secret: x.razorpay_key_secret || null, razorpay_webhook_secret: x.razorpay_webhook_secret || null,
    })).data,
    onSuccess: (x) => { qc.setQueryData(['donation-settings'], x); void qc.invalidateQueries({ queryKey: ['donate'] }); toast(t('common.saved')); },
    onError: toastError,
  });
  if (!s || !f) return <LinearProgress />;
  const set = (p: Partial<SettingsForm>) => setF({ ...f, ...p });
  const parishAccounts = accounts.filter((a) => a.org_unit === null && a.is_active);
  return (
    <>
      <PageHeader title={t('donations.settingsTitle')} breadcrumbs={[{ label: t('donations.title'), to: '/finance/donations' }, { label: t('donations.settings') }]} />
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, lg: 6 }}>
          <Card>
            <CardHeader title={t('donations.gateway')} />
            <CardContent sx={{ pt: 0 }}>
              <Stack spacing={2}>
                <FormControlLabel control={<Switch checked={f.enabled} onChange={(e) => set({ enabled: e.target.checked })} />} label={t('donations.enabled')} />
                <TextField select label={t('donations.gateway')} value={f.gateway} onChange={(e) => set({ gateway: e.target.value })}>
                  <MenuItem value="RAZORPAY">Razorpay</MenuItem>
                  <MenuItem value="TEST" disabled={!s.test_gateway_allowed}>{t('donations.testGateway')}</MenuItem>
                </TextField>
                {f.gateway === 'TEST' && <Alert severity="warning">{t('donations.testGatewayHint')}</Alert>}
                {f.gateway === 'RAZORPAY' && (
                  <>
                    <TextField label={t('donations.keyId')} value={f.razorpay_key_id} onChange={(e) => set({ razorpay_key_id: e.target.value })} placeholder="rzp_live_…" />
                    <TextField label={t('donations.keySecret')} type="password" value={f.razorpay_key_secret} autoComplete="off"
                      onChange={(e) => set({ razorpay_key_secret: e.target.value })} helperText={s.has_key_secret ? t('donations.secretStored') : t('donations.secretMissing')} />
                    <TextField label={t('donations.webhookSecret')} type="password" value={f.razorpay_webhook_secret} autoComplete="off"
                      onChange={(e) => set({ razorpay_webhook_secret: e.target.value })} helperText={s.has_webhook_secret ? t('donations.secretStored') : t('donations.secretMissing')} />
                    <Alert severity="info" icon={false}>
                      <Typography variant="body2">{t('donations.webhookHelp')}</Typography>
                      <Typography variant="body2" sx={{ fontFamily: 'monospace', wordBreak: 'break-all', mt: 0.5 }}>{s.webhook_url}</Typography>
                      <Typography variant="caption">{t('donations.webhookEvents')}</Typography>
                    </Alert>
                  </>
                )}
                <TextField select label={t('donations.account')} value={f.account_id} onChange={(e) => set({ account_id: e.target.value })} helperText={t('donations.accountHint')}>
                  {parishAccounts.map((a) => <MenuItem key={a.id} value={a.id}>{a.name}</MenuItem>)}
                </TextField>
              </Stack>
            </CardContent>
          </Card>
        </Grid>
        <Grid size={{ xs: 12, lg: 6 }}>
          <Card>
            <CardHeader title={t('donations.donors')} />
            <CardContent sx={{ pt: 0 }}>
              <Stack spacing={2}>
                <FormControlLabel control={<Switch checked={f.public_enabled} onChange={(e) => set({ public_enabled: e.target.checked })} />} label={t('donations.publicEnabled')} />
                <FormControlLabel control={<Switch checked={f.allow_anonymous} onChange={(e) => set({ allow_anonymous: e.target.checked })} />} label={t('donations.allowAnonymous')} />
                <Stack direction="row" spacing={2}>
                  <TextField label={t('donations.minAmount')} type="number" value={f.min_amount} onChange={(e) => set({ min_amount: e.target.value })} />
                  <TextField label={t('donations.maxAmount')} type="number" value={f.max_amount} onChange={(e) => set({ max_amount: e.target.value })} />
                </Stack>
                <TextField label={t('donations.receiptNote')} value={f.receipt_note} onChange={(e) => set({ receipt_note: e.target.value })} multiline minRows={2} helperText={t('donations.receiptNoteHint')} />
              </Stack>
            </CardContent>
          </Card>
        </Grid>
        <Grid size={12}>
          <Button variant="contained" disabled={save.isPending} onClick={() => save.mutate(f)}>{t('donations.saveSettings')}</Button>
        </Grid>
        <Grid size={12}><PurposesCard /></Grid>
      </Grid>
    </>
  );
}

function PurposesCard() {
  const { t } = useTranslation();
  const { data = [] } = useQuery({ queryKey: ['donation-purposes'], queryFn: async () => (await api.get<DonationPurposeAdmin[]>('/donation-purposes')).data });
  const [editing, setEditing] = useState<DonationPurposeAdmin | 'new' | null>(null);
  return (
    <Card>
      <CardHeader title={t('donations.purposes')} subheader={t('donations.purposesHint')}
        action={<Button startIcon={<AddIcon />} onClick={() => setEditing('new')}>{t('donations.newPurpose')}</Button>} />
      <Table size="small" aria-label={t('donations.purposes')}>
        <TableHead><TableRow>
          <TableCell>{t('donate.purpose')}</TableCell><TableCell>{t('finance.category')}</TableCell><TableCell>{t('donations.credits')}</TableCell>
          <TableCell>{t('donations.offered')}</TableCell><TableCell>{t('common.status')}</TableCell><TableCell />
        </TableRow></TableHead>
        <TableBody>
          {data.map((p) => (
            <TableRow key={p.id} hover>
              <TableCell><strong>{p.name}</strong><Typography variant="caption" color="text.secondary" component="div">{p.code}</Typography></TableCell>
              <TableCell>{p.category}</TableCell>
              <TableCell>{p.to_family_anbiyam ? t('donations.familyAnbiyam') : p.org_unit ?? t('donations.parish')}</TableCell>
              <TableCell>{p.is_public ? t('donations.everyone') : t('donations.portalOnly')}</TableCell>
              <TableCell><StatusBadge status={p.is_active ? 'ACTIVE' : 'INACTIVE'} /></TableCell>
              <TableCell align="right"><IconButton aria-label={t('common.edit')} onClick={() => setEditing(p)}><EditIcon fontSize="small" /></IconButton></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {editing && <PurposeDialog purpose={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function PurposeDialog({ purpose, onClose }: { purpose: DonationPurposeAdmin | null; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { toastError } = useFeedback();
  const { data: categories = [] } = useCategories();
  const [f, setF] = useState({
    code: purpose?.code ?? '', name: purpose?.name ?? '', name_local: purpose?.name_local ?? '', description: purpose?.description ?? '',
    category_id: purpose?.category_id ?? '', to_family_anbiyam: purpose?.to_family_anbiyam ?? false,
    suggested: (purpose?.suggested_amounts ?? [100, 500, 1000]).join(', '), is_public: purpose?.is_public ?? true, is_active: purpose?.is_active ?? true,
    sort_order: purpose?.sort_order ?? 100,
  });
  const [unit, setUnit] = useState<{ id: string; name: string; code: string } | null>(purpose?.org_unit_id ? { id: purpose.org_unit_id, name: purpose.org_unit ?? '', code: '' } : null);
  const save = useMutation({
    mutationFn: async () => {
      const body = { ...f, name_local: f.name_local || null, description: f.description || null, org_unit_id: unit?.id ?? null,
        suggested_amounts: f.suggested.split(/[,\s]+/).map(Number).filter((n) => n > 0) };
      return purpose ? api.put(`/donation-purposes/${purpose.id}`, body) : api.post('/donation-purposes', body);
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['donation-purposes'] }); void qc.invalidateQueries({ queryKey: ['donate'] }); onClose(); },
    onError: toastError,
  });
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{purpose ? purpose.name : t('donations.newPurpose')}</DialogTitle>
      <DialogContent>
        <Grid container spacing={2} sx={{ pt: 1 }}>
          <Grid size={{ xs: 12, sm: 4 }}><TextField label={t('donations.code')} required value={f.code} onChange={(e) => set({ code: e.target.value.toUpperCase() })} /></Grid>
          <Grid size={{ xs: 12, sm: 8 }}><TextField label={t('common.name')} required value={f.name} onChange={(e) => set({ name: e.target.value })} /></Grid>
          <Grid size={12}><TextField label={t('donations.nameLocal')} value={f.name_local} onChange={(e) => set({ name_local: e.target.value })} /></Grid>
          <Grid size={12}><TextField label={t('common.description')} value={f.description} onChange={(e) => set({ description: e.target.value })} multiline minRows={2} /></Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            <TextField select label={t('finance.category')} required value={f.category_id} onChange={(e) => set({ category_id: e.target.value })}>
              {categories.filter((c) => c.kind === 'INCOME').map((c) => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}><TextField label={t('donations.suggested')} value={f.suggested} onChange={(e) => set({ suggested: e.target.value })} placeholder="100, 500, 1000" /></Grid>
          <Grid size={12}>
            <FormControlLabel control={<Switch checked={f.to_family_anbiyam} onChange={(e) => { set({ to_family_anbiyam: e.target.checked }); if (e.target.checked) setUnit(null); }} />}
              label={t('donations.toFamilyAnbiyam')} />
          </Grid>
          {!f.to_family_anbiyam && <Grid size={12}><OrgUnitPicker label={t('donations.creditOrganisation')} value={unit} onChange={setUnit} /></Grid>}
          <Grid size={12}>
            <FormControlLabel control={<Switch checked={f.is_public && !f.to_family_anbiyam} disabled={f.to_family_anbiyam} onChange={(e) => set({ is_public: e.target.checked })} />} label={t('donations.offerPublic')} />
            <FormControlLabel control={<Switch checked={f.is_active} onChange={(e) => set({ is_active: e.target.checked })} />} label={t('common.active')} />
          </Grid>
        </Grid>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="contained" disabled={!f.code || !f.name || !f.category_id || save.isPending} onClick={() => save.mutate()}>{t('common.save')}</Button>
      </DialogActions>
    </Dialog>
  );
}
