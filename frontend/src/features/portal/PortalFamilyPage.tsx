import EditIcon from '@mui/icons-material/EditOutlined';
import PersonAddIcon from '@mui/icons-material/PersonAddAlt1Outlined';
import StarIcon from '@mui/icons-material/Star';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CardHeader from '@mui/material/CardHeader';
import Chip from '@mui/material/Chip';
import Divider from '@mui/material/Divider';
import Grid from '@mui/material/Grid2';
import IconButton from '@mui/material/IconButton';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PortalMember } from '@/api/types';
import { formatDate } from '@/lib/format';
import { usePortalFamily, usePortalHome } from './api';
import { RequestDialog, type RequestTarget } from './RequestDialog';

function Fact({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  return (
    <Box>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
      <Typography variant="body2">{value}</Typography>
    </Box>
  );
}

function MemberCard({ m, onEdit }: { m: PortalMember; onEdit?: () => void }) {
  const { t } = useTranslation();
  const s = m.sacraments;
  const sac = s ? (['baptism', 'communion', 'confirmation', 'marriage'] as const)
    .map((k) => ({ k, d: s[`${k}_date`], p: s[`${k}_place`] })).filter((x) => x.d) : [];
  return (
    <Card component="article" aria-label={m.name} sx={{ height: '100%' }}>
      <CardContent>
        <Stack direction="row" spacing={1} alignItems="flex-start">
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography variant="h3" component="h3">
              {m.is_head && <StarIcon fontSize="small" sx={{ color: 'warning.main', mr: 0.5, verticalAlign: '-3px' }} aria-label={t('portal.head')} />}
              {m.name}
            </Typography>
            {m.name_local && <Typography variant="body2" color="text.secondary">{m.name_local}</Typography>}
            <Typography variant="body2" color="text.secondary">
              {[t(`people.rel.${m.relationship}`), t(`people.gender.${m.gender}`), m.age != null ? t('dashboard.age', { age: m.age }) : null].filter(Boolean).join(' · ')}
            </Typography>
          </Box>
          {onEdit && (
            <Tooltip title={t('portal.requestCorrection')}>
              <IconButton onClick={onEdit} aria-label={t('portal.correctMember', { name: m.name })}><EditIcon /></IconButton>
            </Tooltip>
          )}
        </Stack>
        <Grid container spacing={1.5} sx={{ mt: 1 }}>
          {m.date_of_birth && <Grid size={6}><Fact label={t('people.dob')} value={formatDate(m.date_of_birth)} /></Grid>}
          {m.phone && <Grid size={6}><Fact label={t('common.phone')} value={m.phone} /></Grid>}
          {m.email && <Grid size={12}><Fact label={t('common.email')} value={m.email} /></Grid>}
          {m.occupation && <Grid size={6}><Fact label={t('people.occupation')} value={m.occupation} /></Grid>}
          {m.education && <Grid size={6}><Fact label={t('people.education')} value={m.education} /></Grid>}
        </Grid>
        {sac.length > 0 && (
          <>
            <Divider sx={{ my: 1.5 }} />
            <Stack spacing={0.5}>
              {sac.map((x) => (
                <Typography key={x.k} variant="body2">
                  <strong>{t(`portal.sacrament.${x.k}`)}:</strong> {formatDate(x.d)}{x.p ? ` · ${x.p}` : ''}
                </Typography>
              ))}
            </Stack>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function PortalFamilyPage() {
  const { t } = useTranslation();
  const { data: f, isLoading, error } = usePortalFamily();
  const { data: home } = usePortalHome();
  const [target, setTarget] = useState<RequestTarget | null>(null);
  if (isLoading) return <LinearProgress />;
  if (error || !f) return <Alert severity="warning">{t('portal.unavailable')}</Alert>;
  const canRequest = home?.features.allow_requests !== false;
  const address = [f.address_line1, f.address_line2, f.city, f.state, f.postal_code].filter(Boolean).join(', ');
  return (
    <Stack spacing={3}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
        <Box sx={{ flexGrow: 1 }}>
          <Typography variant="h1" component="h1">{t('portal.familyTitle', { name: f.name })}</Typography>
          <Typography color="text.secondary">{t('portal.familyId', { code: f.code })} · {t('portal.registeredOn', { date: formatDate(f.registered_on) })}</Typography>
        </Box>
        {canRequest && (
          <Stack direction="row" spacing={1}>
            <Button variant="outlined" startIcon={<EditIcon />} onClick={() => setTarget({ kind: 'UPDATE_FAMILY', family: f })}>{t('portal.correctFamily')}</Button>
            <Button variant="outlined" startIcon={<PersonAddIcon />} onClick={() => setTarget({ kind: 'ADD_MEMBER' })}>{t('portal.addMember')}</Button>
          </Stack>
        )}
      </Stack>

      <Grid container spacing={2}>
        <Grid size={{ xs: 12, md: 6 }}>
          <Card sx={{ height: '100%' }}>
            <CardHeader title={t('portal.contactDetails')} titleTypographyProps={{ variant: 'h3', component: 'h2' }} />
            <CardContent sx={{ pt: 0 }}>
              <Stack spacing={1.25}>
                <Fact label={t('portal.address')} value={address || '—'} />
                <Fact label={t('common.phone')} value={f.phone || '—'} />
                <Fact label={t('common.email')} value={f.email || '—'} />
              </Stack>
            </CardContent>
          </Card>
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <Card sx={{ height: '100%' }}>
            <CardHeader title={t('dashboard.anbiyam')} subheader={f.anbiyam?.name ?? t('portal.noAnbiyam')} titleTypographyProps={{ variant: 'h3', component: 'h2' }} />
            {f.anbiyam && (
              <CardContent sx={{ pt: 0 }}>
                <Stack spacing={1.25}>
                  <Fact label={t('portal.meets')} value={[f.anbiyam.meeting_schedule, f.anbiyam.meeting_place].filter(Boolean).join(' · ') || null} />
                  {f.anbiyam.leaders.map((l) => <Fact key={`${l.position}-${l.name}`} label={l.position} value={l.name} />)}
                </Stack>
              </CardContent>
            )}
          </Card>
        </Grid>
      </Grid>

      <section aria-labelledby="pf-members">
        <Typography id="pf-members" variant="h2" sx={{ mb: 1.5 }}>{t('portal.members', { count: f.members.length })}</Typography>
        <Grid container spacing={2}>
          {f.members.map((m) => (
            <Grid key={m.id} size={{ xs: 12, sm: 6, lg: 4 }}>
              <MemberCard m={m} onEdit={canRequest ? () => setTarget({ kind: 'UPDATE_MEMBER', member: m }) : undefined} />
            </Grid>
          ))}
        </Grid>
      </section>

      {f.memberships.length > 0 && (
        <Card>
          <CardHeader title={t('portal.memberships')} titleTypographyProps={{ variant: 'h3', component: 'h2' }} />
          <CardContent sx={{ pt: 0 }}>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              {f.memberships.map((x, i) => <Chip key={i} label={`${x.organisation} · ${x.who}`} variant="outlined" />)}
            </Stack>
          </CardContent>
        </Card>
      )}
      <RequestDialog target={target} onClose={() => setTarget(null)} showDob={home?.features.show_member_dob !== false} />
    </Stack>
  );
}
