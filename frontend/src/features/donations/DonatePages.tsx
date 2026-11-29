import CheckCircleIcon from '@mui/icons-material/CheckCircleOutline';
import ChurchIcon from '@mui/icons-material/ChurchOutlined';
import ErrorIcon from '@mui/icons-material/ErrorOutline';
import ReceiptIcon from '@mui/icons-material/ReceiptLongOutlined';
import HourglassIcon from '@mui/icons-material/HourglassEmptyOutlined';
import Alert from '@mui/material/Alert';
import AppBar from '@mui/material/AppBar';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Container from '@mui/material/Container';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import { alpha } from '@mui/material/styles';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Outlet, Link as RouterLink, useParams, useSearchParams } from 'react-router-dom';
import { api, downloadFile } from '@/api/client';
import { useTenantBranding } from '@/api/tenant';
import type { DonationStatus } from '@/api/types';
import { useFeedback } from '@/design-system';
import { inr } from '@/features/finance/api';
import { formatDateTime } from '@/lib/format';
import { usePublicDonateConfig } from './checkout';
import { DonateForm } from './DonateForm';

/** Branded page frame for donors without a login. */
export function DonateLayout() {
  const { t } = useTranslation();
  const { data: branding } = useTenantBranding();
  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', pb: 6 }}>
      <AppBar position="static" elevation={0} sx={{ bgcolor: 'primary.main', color: 'primary.contrastText' }}>
        <Toolbar sx={{ gap: 1.5 }}>
          <Avatar src={branding?.logo_url ?? undefined} alt="" sx={{ bgcolor: alpha('#fff', 0.18), color: 'inherit', width: 36, height: 36 }}><ChurchIcon fontSize="small" /></Avatar>
          <Typography variant="subtitle1" fontWeight={700} sx={{ flexGrow: 1 }} noWrap>{branding?.display_name ?? t('app.name')}</Typography>
          <Button color="inherit" component={RouterLink} to="/login">{t('auth.signIn')}</Button>
        </Toolbar>
      </AppBar>
      <Container maxWidth="md" sx={{ pt: 4 }} component="main"><Outlet /></Container>
    </Box>
  );
}

export function PublicDonatePage() {
  const { t } = useTranslation();
  const { data: cfg, isLoading } = usePublicDonateConfig();
  if (isLoading) return <LinearProgress />;
  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h1" component="h1">{t('donate.title')}</Typography>
        <Typography color="text.secondary">{t('donate.subtitle', { parish: cfg?.parish_name ?? '' })}</Typography>
      </Box>
      {!cfg?.available ? (
        <Alert severity="info">{t('donate.unavailable')}</Alert>
      ) : (
        <Card><CardContent><DonateForm config={cfg} endpoint="/public/donations" thankYouBase="/donate/thank-you" /></CardContent></Card>
      )}
      {cfg?.receipt_note && <Typography variant="caption" color="text.secondary">{cfg.receipt_note}</Typography>}
    </Stack>
  );
}

/** After checkout: the confirmed status (polled while the gateway finishes) and the receipt. */
export function DonationThankYouPage({ backTo }: { backTo?: string }) {
  const { t } = useTranslation();
  const { toastError } = useFeedback();
  const { donationId = '' } = useParams();
  const [search] = useSearchParams();
  const token = search.get('token') ?? '';
  const { data: d, isLoading, error } = useQuery({
    queryKey: ['donate', 'status', donationId],
    queryFn: async () => (await api.get<DonationStatus>(`/public/donations/${donationId}`, { params: { token } })).data,
    refetchInterval: (q) => (q.state.data && ['CREATED', 'PROCESSING'].includes(q.state.data.status) ? 3000 : false),
  });
  if (isLoading) return <LinearProgress />;
  if (error || !d) return <Alert severity="warning">{t('donate.notFound')}</Alert>;
  const paid = d.status === 'PAID';
  const waiting = d.status === 'CREATED' || d.status === 'PROCESSING';
  const receipt = () => downloadFile(`/public/donations/${d.id}/receipt.pdf`, { token }, `receipt-${d.code}.pdf`).catch(toastError);
  return (
    <Card sx={{ maxWidth: 560, mx: 'auto' }}>
      <CardContent sx={{ textAlign: 'center', py: 5 }}>
        {paid ? <CheckCircleIcon color="success" sx={{ fontSize: 64 }} /> : waiting ? <HourglassIcon color="warning" sx={{ fontSize: 64 }} /> : <ErrorIcon color="error" sx={{ fontSize: 64 }} />}
        <Typography variant="h1" component="h1" sx={{ mt: 1 }}>
          {paid ? (d.donor_name ? t('donate.thankYouName', { name: d.donor_name }) : t('donate.thankYou')) : waiting ? t('donate.processing') : t('donate.failed')}
        </Typography>
        <Typography color="text.secondary" sx={{ mt: 1 }}>
          {paid ? t('donate.received', { amount: inr(d.amount), purpose: d.purpose }) : waiting ? t('donate.processingHint') : (d.failure_reason ?? t('donate.failedHint'))}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
          {d.code}{d.paid_at ? ` · ${formatDateTime(d.paid_at)}` : ''}
        </Typography>
        <Stack direction="row" spacing={1} justifyContent="center" sx={{ mt: 3 }}>
          {paid && <Button variant="contained" startIcon={<ReceiptIcon />} onClick={() => void receipt()}>{t('donate.downloadReceipt')}</Button>}
          {backTo && <Button component={RouterLink} to={backTo}>{paid ? t('donate.done') : t('donate.tryAgain')}</Button>}
        </Stack>
      </CardContent>
    </Card>
  );
}

export function PublicThankYouPage() {
  return <DonationThankYouPage backTo="/donate" />;
}
