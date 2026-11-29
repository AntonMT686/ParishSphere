import Alert from '@mui/material/Alert';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '@/api/client';
import type { DonateConfig } from '@/api/types';
import { DonateForm } from './DonateForm';
import { DonationThankYouPage } from './DonatePages';

export function PortalDonatePage() {
  const { t } = useTranslation();
  const { data: cfg, isLoading } = useQuery({ queryKey: ['portal', 'donate-config'], queryFn: async () => (await api.get<DonateConfig>('/portal/donate/config')).data });
  if (isLoading) return <LinearProgress />;
  return (
    <Stack spacing={2}>
      <Typography variant="h1" component="h1">{t('donate.title')}</Typography>
      {!cfg?.available ? (
        <Alert severity="info">{t('donate.unavailable')}</Alert>
      ) : (
        <Card><CardContent><DonateForm config={cfg} endpoint="/portal/donate" thankYouBase="/portal/donate/thank-you" portal /></CardContent></Card>
      )}
    </Stack>
  );
}

export function PortalThankYouPage() {
  return <DonationThankYouPage backTo="/portal/donations" />;
}
