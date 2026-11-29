import ReceiptIcon from '@mui/icons-material/ReceiptLongOutlined';
import VolunteerIcon from '@mui/icons-material/VolunteerActivismOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Grid from '@mui/material/Grid2';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { downloadFile } from '@/api/client';
import { useFeedback } from '@/design-system';
import { inr } from '@/features/finance/api';
import { formatDate } from '@/lib/format';
import { usePortalDonations, usePortalHome } from './api';

export function PortalDonationsPage() {
  const { t } = useTranslation();
  const { toastError } = useFeedback();
  const { data: home } = usePortalHome();
  const enabled = home?.features.show_donations !== false;
  const { data: d, isLoading } = usePortalDonations(enabled);
  if (!enabled) return <Alert severity="info">{t('portal.donationsOff')}</Alert>;
  if (isLoading || !d) return <LinearProgress />;
  const receipt = (id: string, code: string) =>
    downloadFile(`/portal/donations/${id}/receipt.pdf`, undefined, `receipt-${code}.pdf`).catch(toastError);
  return (
    <Stack spacing={3}>
      <Typography variant="h1" component="h1">{t('portal.nav.donations')}</Typography>
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, sm: 6 }}>
          <Card><CardContent>
            <Typography variant="caption" color="text.secondary">{t('portal.givenThisYear', { fy: d.fy_label })}</Typography>
            <Typography variant="h1" component="p" sx={{ fontVariantNumeric: 'tabular-nums' }}>{inr(d.total_fy)}</Typography>
          </CardContent></Card>
        </Grid>
        <Grid size={{ xs: 12, sm: 6 }}>
          <Card><CardContent>
            <Typography variant="caption" color="text.secondary">{t('portal.givenAll')}</Typography>
            <Typography variant="h1" component="p" sx={{ fontVariantNumeric: 'tabular-nums' }}>{inr(d.total_all)}</Typography>
          </CardContent></Card>
        </Grid>
      </Grid>
      <Button variant="contained" size="large" startIcon={<VolunteerIcon />} component={RouterLink} to="/portal/donate" sx={{ alignSelf: 'flex-start' }}>{t('portal.donateNow')}</Button>
      <Card>
        <CardContent>
          {d.items.length === 0 && <Typography color="text.secondary">{t('dashboard.noDonations')}</Typography>}
          <Stack component="ul" divider={<Box component="li" aria-hidden sx={{ borderTop: 1, borderColor: 'divider' }} />} spacing={1.5}
            sx={{ listStyle: 'none', p: 0, m: 0 }} aria-label={t('portal.nav.donations')}>
            {d.items.map((x) => (
              <Stack component="li" key={x.id} direction="row" spacing={2} alignItems="center">
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                  <Typography fontWeight={600}>{x.category ?? x.description}</Typography>
                  <Typography variant="body2" color="text.secondary">{formatDate(x.date)} · {x.code}</Typography>
                </Box>
                <Typography fontWeight={700} sx={{ fontVariantNumeric: 'tabular-nums' }}>{inr(x.amount)}</Typography>
                <Button size="small" startIcon={<ReceiptIcon />} onClick={() => void receipt(x.id, x.code)} aria-label={t('portal.receiptFor', { code: x.code })}>
                  {t('portal.receipt')}
                </Button>
              </Stack>
            ))}
          </Stack>
        </CardContent>
      </Card>
    </Stack>
  );
}
