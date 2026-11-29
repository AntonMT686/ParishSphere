import EventIcon from '@mui/icons-material/EventOutlined';
import PhoneIcon from '@mui/icons-material/PhoneOutlined';
import MailIcon from '@mui/icons-material/MailOutline';
import PlaceIcon from '@mui/icons-material/PlaceOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CardHeader from '@mui/material/CardHeader';
import Grid from '@mui/material/Grid2';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { formatDate } from '@/lib/format';
import { pick, usePortalHome } from './api';
import { NoticeTile } from './NoticeTile';

export function PortalHomePage() {
  const { t, i18n } = useTranslation();
  const { data: h, isLoading, error } = usePortalHome();
  if (isLoading) return <LinearProgress />;
  if (error || !h) return <Alert severity="warning">{t('portal.unavailable')}</Alert>;
  const welcome = pick(h.welcome, h.welcome_local, i18n.language);
  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h1" component="h1">{t('portal.hello', { name: h.family.name })}</Typography>
        <Typography color="text.secondary">
          {h.anbiyam ? t('portal.memberOf', { anbiyam: h.anbiyam }) : t('portal.noAnbiyam')}
        </Typography>
      </Box>
      {welcome && <Alert severity="info" icon={false} sx={{ whiteSpace: 'pre-line' }}>{welcome}</Alert>}
      {h.open_requests > 0 && (
        <Alert severity="info" action={<Button color="inherit" size="small" component={RouterLink} to="/portal/requests">{t('portal.view')}</Button>}>
          {t('portal.openRequests', { count: h.open_requests })}
        </Alert>
      )}

      <section aria-labelledby="ph-notices">
        <Stack direction="row" alignItems="center" sx={{ mb: 1.5 }}>
          <Typography id="ph-notices" variant="h2" sx={{ flexGrow: 1 }}>{t('portal.latestNotices')}</Typography>
          <Button component={RouterLink} to="/portal/notices">{t('dashboard.viewAll')}</Button>
        </Stack>
        {h.notices.length === 0 ? (
          <Typography color="text.secondary">{t('portal.noNotices')}</Typography>
        ) : (
          <Grid container spacing={2}>
            {h.notices.map((n) => <Grid key={n.id} size={{ xs: 12, sm: 6 }}><NoticeTile n={n} /></Grid>)}
          </Grid>
        )}
      </section>

      <Grid container spacing={2}>
        <Grid size={{ xs: 12, md: 7 }}>
          <Card sx={{ height: '100%' }}>
            <CardHeader avatar={<EventIcon color="primary" />} title={t('portal.upcomingEvents')} titleTypographyProps={{ variant: 'h3', component: 'h2' }} />
            <CardContent sx={{ pt: 0 }}>
              {h.events.length === 0 && <Typography color="text.secondary">{t('dashboard.noEvents')}</Typography>}
              <Stack component="ul" spacing={1.5} sx={{ listStyle: 'none', p: 0, m: 0 }} aria-label={t('portal.upcomingEvents')}>
                {h.events.map((e) => (
                  <Stack component="li" key={e.id} direction="row" spacing={2} alignItems="center">
                    <Box sx={{ width: 52, textAlign: 'center', borderRadius: 2, bgcolor: 'action.hover', py: 0.5, flexShrink: 0 }}>
                      <Typography variant="caption" component="div" color="text.secondary">{new Date(`${e.date}T00:00`).toLocaleDateString(i18n.language, { month: 'short' })}</Typography>
                      <Typography variant="h3" component="div">{Number(e.date.slice(8))}</Typography>
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography fontWeight={600}>{e.title}</Typography>
                      <Typography variant="body2" color="text.secondary">{[formatDate(e.date), e.organisation].filter(Boolean).join(' · ')}</Typography>
                    </Box>
                  </Stack>
                ))}
              </Stack>
            </CardContent>
          </Card>
        </Grid>
        <Grid size={{ xs: 12, md: 5 }}>
          <Card sx={{ height: '100%' }}>
            <CardHeader title={t('portal.contact')} subheader={h.contact.parish} titleTypographyProps={{ variant: 'h3', component: 'h2' }} />
            <CardContent sx={{ pt: 0 }}>
              <Stack spacing={1.25}>
                {h.contact.address && <Stack direction="row" spacing={1}><PlaceIcon fontSize="small" color="action" /><Typography variant="body2">{h.contact.address}</Typography></Stack>}
                {h.contact.phone && (
                  <Stack direction="row" spacing={1}><PhoneIcon fontSize="small" color="action" />
                    <Typography variant="body2" component="a" href={`tel:${h.contact.phone.replace(/\s/g, '')}`} sx={{ color: 'inherit' }}>{h.contact.phone}</Typography>
                  </Stack>
                )}
                {h.contact.email && (
                  <Stack direction="row" spacing={1}><MailIcon fontSize="small" color="action" />
                    <Typography variant="body2" component="a" href={`mailto:${h.contact.email}`} sx={{ color: 'inherit' }}>{h.contact.email}</Typography>
                  </Stack>
                )}
                {h.contact.clergy.map((c) => (
                  <Box key={`${c.position}-${c.name}`}>
                    <Typography variant="caption" color="text.secondary">{t(`priests.role.${c.position}`)}</Typography>
                    <Typography variant="body2" fontWeight={600}>{c.name}</Typography>
                  </Box>
                ))}
              </Stack>
            </CardContent>
          </Card>
        </Grid>
      </Grid>
    </Stack>
  );
}
