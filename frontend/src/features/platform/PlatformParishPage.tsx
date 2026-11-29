import AddIcon from '@mui/icons-material/PersonAddAlt1Outlined';
import LockIcon from '@mui/icons-material/LockOutlined';
import OpenIcon from '@mui/icons-material/OpenInNewOutlined';
import SupportIcon from '@mui/icons-material/SupportAgentOutlined';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CardHeader from '@mui/material/CardHeader';
import Grid from '@mui/material/Grid2';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { PageHeader, StatusBadge, useErrorMessage, useFeedback } from '@/design-system';
import { formatDate, formatDateTime } from '@/lib/format';
import { platformApi } from './client';
import {
  PARISH_STATUSES,
  parishSiteUrl,
  useParish,
  useParishAdmins,
  useParishAudit,
  useParishStats,
  useRefreshPlatform,
  type AdminCreated,
  type Parish,
  type ParishAdmin,
  type PasswordReset,
} from './api';
import { AddAdminDialog, SecretDialog, SupportDialog } from './dialogs';
import { SupportGrantsCard } from './PlatformPages';

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <Stack spacing={0.25}>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
      <Typography component="div">{value ?? '—'}</Typography>
    </Stack>
  );
}

export function PlatformParishPage() {
  const { parishId = '' } = useParams();
  const { t } = useTranslation();
  const { data: parish, isLoading, error } = useParish(parishId);
  const [support, setSupport] = useState(false);
  const errorMessage = useErrorMessage();
  if (error) return <Alert severity="error">{errorMessage(error)}</Alert>;
  if (isLoading || !parish) return <Skeleton variant="rounded" height={320} />;
  const ready = !['PROVISIONING', 'FAILED'].includes(parish.status);
  const usable = parish.status === 'ACTIVE' || parish.status === 'TRIAL';

  return (
    <>
      <PageHeader
        title={parish.name}
        subtitle={`${parish.code} · ${parish.diocese_name}`}
        breadcrumbs={[{ label: t('platform.nav.parishes'), to: '/platform/parishes' }, { label: parish.name }]}
        actions={
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            {ready && (
              <Button variant="outlined" endIcon={<OpenIcon />} component="a" href={parishSiteUrl(parish.subdomain, parish.code)} target="_blank" rel="noopener noreferrer">
                {t('platform.parish.visit')}
              </Button>
            )}
            <Tooltip title={usable ? '' : t('platform.support.notActive')}>
              <span>
                <Button variant="contained" color="warning" startIcon={<SupportIcon />} disabled={!usable} onClick={() => setSupport(true)}>
                  {t('platform.support.openParish')}
                </Button>
              </span>
            </Tooltip>
          </Stack>
        }
      />
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, md: 6 }}><ParishCard parish={parish} /></Grid>
        <Grid size={{ xs: 12, md: 6 }}><StatsCard parish={parish} ready={ready} /></Grid>
        <Grid size={12}>{ready && <AdminsCard parish={parish} />}</Grid>
        <Grid size={12}><SupportGrantsCard parishId={parish.id} title={t('platform.support.title')} /></Grid>
        <Grid size={12}><AuditCard parishId={parish.id} /></Grid>
      </Grid>
      <SupportDialog parish={parish} open={support} onClose={() => setSupport(false)} />
    </>
  );
}

function ParishCard({ parish }: { parish: Parish }) {
  const { t } = useTranslation();
  const { confirm, toast, toastError } = useFeedback();
  const refresh = useRefreshPlatform();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [remarks, setRemarks] = useState('');
  const failed = parish.status === 'FAILED' || parish.status === 'PROVISIONING';

  const change = async (status: string) => {
    try {
      await platformApi.patch(`/parishes/${parish.id}/status`, { status, remarks: remarks.trim() || null });
      toast(t('platform.parish.statusChanged', { status: t(`status.${status}`, { defaultValue: status }) }));
      setPending(null);
      setRemarks('');
      void refresh();
    } catch (e) {
      toastError(e);
    }
  };
  const reprovision = async () => {
    if (!(await confirm({ title: t('platform.parish.reprovision'), message: t('platform.parish.reprovisionHint') }))) return;
    try {
      await platformApi.post(`/parishes/${parish.id}/provision`);
      toast(t('platform.parish.reprovisioned'));
      void refresh();
    } catch (e) {
      toastError(e);
    }
  };

  return (
    <Card sx={{ height: '100%' }}>
      <CardHeader title={t('platform.parish.details')} titleTypographyProps={{ variant: 'h3' }}
        action={failed ? (
          <Button onClick={() => void reprovision()}>{t('platform.parish.reprovision')}</Button>
        ) : (
          <>
            <Button onClick={(e) => setAnchor(e.currentTarget)}>{t('platform.parish.changeStatus')}</Button>
            <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)}>
              {PARISH_STATUSES.filter((s) => s !== parish.status).map((s) => (
                <MenuItem key={s} onClick={() => { setAnchor(null); setPending(s); }}>{t(`platform.parish.to.${s}`)}</MenuItem>
              ))}
            </Menu>
          </>
        )} />
      <CardContent sx={{ pt: 0 }}>
        <Grid container spacing={2}>
          <Grid size={6}><Fact label={t('common.status')} value={<StatusBadge status={parish.status} />} /></Grid>
          <Grid size={6}><Fact label={t('platform.parish.subdomain')} value={parish.subdomain} /></Grid>
          <Grid size={6}><Fact label={t('platform.diocese')} value={`${parish.diocese_name} (${parish.diocese_code})`} /></Grid>
          <Grid size={6}><Fact label={t('platform.parish.city')} value={parish.city} /></Grid>
          <Grid size={6}><Fact label={t('common.created')} value={formatDate(parish.created_at)} /></Grid>
          <Grid size={6}><Fact label={t('platform.parish.schema')} value={parish.schema_version} /></Grid>
        </Grid>
        {parish.last_error && <Alert severity="error" sx={{ mt: 2 }}>{parish.last_error}</Alert>}
        {pending && (
          <Alert severity={pending === 'SUSPENDED' || pending === 'ARCHIVED' ? 'warning' : 'info'} sx={{ mt: 2 }}>
            <Typography variant="body2" sx={{ mb: 1 }}>{t(`platform.parish.confirm.${pending}`)}</Typography>
            <TextField label={t('common.remarks')} value={remarks} onChange={(e) => setRemarks(e.target.value)} size="small" sx={{ mb: 1 }} />
            <Stack direction="row" spacing={1}>
              <Button size="small" variant="contained" color={pending === 'ACTIVE' || pending === 'TRIAL' ? 'primary' : 'warning'} onClick={() => void change(pending)}>
                {t(`platform.parish.to.${pending}`)}
              </Button>
              <Button size="small" onClick={() => setPending(null)}>{t('common.cancel')}</Button>
            </Stack>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}

function StatsCard({ parish, ready }: { parish: Parish; ready: boolean }) {
  const { t } = useTranslation();
  const { data, isLoading } = useParishStats(parish.id, ready);
  return (
    <Card sx={{ height: '100%' }}>
      <CardHeader title={t('platform.stats.title')} titleTypographyProps={{ variant: 'h3' }} />
      <CardContent sx={{ pt: 0 }}>
        {!ready ? (
          <Typography color="text.secondary">{t('platform.stats.notReady')}</Typography>
        ) : isLoading || !data ? (
          <Skeleton height={120} />
        ) : (
          <Grid container spacing={2}>
            <Grid size={6}><Fact label={t('platform.stats.families')} value={data.families} /></Grid>
            <Grid size={6}><Fact label={t('platform.stats.members')} value={data.members} /></Grid>
            <Grid size={6}><Fact label={t('platform.stats.staff')} value={data.staff_users} /></Grid>
            <Grid size={6}><Fact label={t('platform.stats.portal')} value={data.portal_accounts} /></Grid>
            <Grid size={12}>
              <Fact label={t('platform.stats.lastLogin')} value={data.last_staff_login_at ? formatDateTime(data.last_staff_login_at) : t('common.never')} />
            </Grid>
          </Grid>
        )}
      </CardContent>
    </Card>
  );
}

function AdminsCard({ parish }: { parish: Parish }) {
  const { t } = useTranslation();
  const { confirm, toast, toastError } = useFeedback();
  const { data, isLoading } = useParishAdmins(parish.id, true);
  const refresh = useRefreshPlatform();
  const [adding, setAdding] = useState(false);
  const [secret, setSecret] = useState<{ value: string; username: string; title: string } | null>(null);

  const reset = async (a: ParishAdmin, method: 'EMAIL' | 'TEMPORARY') => {
    const ok = await confirm({
      title: t('platform.admins.resetTitle', { name: a.full_name }),
      message: t(method === 'EMAIL' ? 'platform.admins.resetEmail' : 'platform.admins.resetTemporary', { email: a.email }),
      confirmLabel: t('platform.admins.reset'),
    });
    if (!ok) return;
    try {
      const { data: r } = await platformApi.post<PasswordReset>(`/parishes/${parish.id}/admins/${a.id}/reset-password`, { method });
      void refresh();
      if (r.temporary_password) setSecret({ value: r.temporary_password, username: a.username, title: t('platform.admins.tempTitle') });
      else toast(r.message);
    } catch (e) {
      toastError(e);
    }
  };

  return (
    <Card>
      <CardHeader title={t('platform.admins.title')} subheader={t('platform.admins.subtitle')} titleTypographyProps={{ variant: 'h3' }}
        action={<Button startIcon={<AddIcon />} onClick={() => setAdding(true)}>{t('platform.admins.add')}</Button>} />
      <CardContent sx={{ pt: 0 }}>
        {isLoading ? <Skeleton height={80} /> : (data ?? []).length === 0 ? (
          <Alert severity="warning">{t('platform.admins.none')}</Alert>
        ) : (
          <List disablePadding>
            {(data ?? []).map((a) => (
              <ListItem key={a.id} divider disableGutters
                sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: { xs: 'flex-start', sm: 'center' }, gap: 1 }}>
                <ListItemText
                  primary={<Stack direction="row" spacing={1} alignItems="center"><span>{a.full_name}</span>{a.locked && <LockIcon fontSize="small" color="warning" titleAccess={t('users.locked')} />}{!a.is_active && <StatusBadge status="INACTIVE" />}</Stack>}
                  secondary={`${a.username}${a.email ? ` · ${a.email}` : ''} · ${t('common.lastLogin')}: ${a.last_login_at ? formatDateTime(a.last_login_at) : t('common.never')}`} />
                <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
                  {a.email && <Button size="small" onClick={() => void reset(a, 'EMAIL')}>{t('platform.admins.sendLink')}</Button>}
                  <Button size="small" onClick={() => void reset(a, 'TEMPORARY')}>{t('platform.admins.tempPassword')}</Button>
                </Stack>
              </ListItem>
            ))}
          </List>
        )}
      </CardContent>
      <AddAdminDialog parish={parish} open={adding} onClose={() => setAdding(false)}
        onCreated={(r: AdminCreated) => {
          setAdding(false);
          if (r.temporary_password) setSecret({ value: r.temporary_password, username: r.admin.username, title: t('platform.admins.addedTitle') });
          else toast(t('platform.admins.invited', { email: r.admin.email }));
        }} />
      <SecretDialog secret={secret?.value ?? null} username={secret?.username} title={secret?.title ?? ''} onClose={() => setSecret(null)} />
    </Card>
  );
}

function AuditCard({ parishId }: { parishId: string }) {
  const { t } = useTranslation();
  const { data, isLoading } = useParishAudit(parishId);
  return (
    <Card>
      <CardHeader title={t('platform.audit.title')} subheader={t('platform.audit.subtitle')} titleTypographyProps={{ variant: 'h3' }} />
      <CardContent sx={{ pt: 0 }}>
        {isLoading ? <Skeleton height={80} /> : (data ?? []).length === 0 ? (
          <Typography color="text.secondary">{t('common.noRecords')}</Typography>
        ) : (
          <List dense disablePadding>
            {(data ?? []).map((a, i) => (
              <ListItem key={i} divider disableGutters>
                <ListItemText
                  primary={`${t(`platform.audit.actions.${a.action}`, { defaultValue: a.action })}${a.actor ? ` · ${a.actor}` : ''}`}
                  secondary={`${formatDateTime(a.occurred_at)}${a.details ? ` · ${summarise(a.details)}` : ''}`} />
              </ListItem>
            ))}
          </List>
        )}
      </CardContent>
    </Card>
  );
}

function summarise(details: Record<string, unknown>): string {
  return Object.entries(details)
    .filter(([, v]) => v !== null && v !== '' && typeof v !== 'object')
    .slice(0, 4)
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(', ');
}
