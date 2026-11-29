import LockIcon from '@mui/icons-material/LockOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardActionArea from '@mui/material/CardActionArea';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import Grid from '@mui/material/Grid2';
import InputAdornment from '@mui/material/InputAdornment';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useTheme } from '@mui/material/styles';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { api } from '@/api/client';
import { useErrorMessage } from '@/design-system';
import type { Checkout, DonateConfig } from '@/api/types';
import { inr } from '@/features/finance/api';
import { pick } from '@/features/portal/api';
import { openRazorpay, testPay, verifyPayment, type CheckoutResult } from './checkout';

/**
 * Choose a purpose and an amount, then pay on the gateway's page. Used on the public donation page
 * (donors without a login) and in the member portal (``portal``: the family is known).
 */
export function DonateForm({ config, endpoint, thankYouBase, portal = false }: {
  config: DonateConfig; endpoint: string; thankYouBase: string; portal?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const navigate = useNavigate();
  const errorMessage = useErrorMessage();
  const [purposeId, setPurposeId] = useState(config.purposes[0]?.id ?? '');
  const purpose = config.purposes.find((p) => p.id === purposeId);
  const [amount, setAmount] = useState<string>(String(purpose?.suggested_amounts[1] ?? purpose?.suggested_amounts[0] ?? ''));
  const [donor, setDonor] = useState({ name: '', email: '', phone: '', message: '' });
  const [anonymous, setAnonymous] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testCheckout, setTestCheckout] = useState<Checkout | null>(null);

  const min = Number(config.min_amount);
  const max = Number(config.max_amount);
  const value = Number(amount);
  const amountOk = Number.isFinite(value) && value >= min && value <= max;
  const nameOk = portal || anonymous || donor.name.trim().length >= 2;
  const emailOk = !donor.email || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(donor.email);
  const valid = Boolean(purpose) && amountOk && nameOk && emailOk;

  const finish = async (co: Checkout, result: CheckoutResult | null) => {
    if (!result) { setBusy(false); return; } // donor closed the payment window
    try {
      const status = await verifyPayment(co, result);
      navigate(`${thankYouBase}/${co.donation_id}?token=${encodeURIComponent(co.token)}`, { state: { status } });
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const co = (await api.post<Checkout>(endpoint, {
        purpose_id: purposeId, amount: value.toFixed(2), is_anonymous: anonymous, message: donor.message.trim() || null,
        donor_name: anonymous || (portal && !donor.name.trim()) ? null : donor.name.trim(),
        donor_email: donor.email.trim() || null, donor_phone: donor.phone.trim() || null,
      })).data;
      if (co.gateway === 'TEST') { setTestCheckout(co); return; }
      await finish(co, await openRazorpay(co, theme.palette.primary.main));
    } catch (e) {
      setError(e instanceof Error && !isAxiosError(e) ? e.message : errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Stack spacing={3}>
      <section aria-labelledby="dn-purpose">
        <Typography id="dn-purpose" variant="h3" component="h2" sx={{ mb: 1.5 }}>{t('donate.purpose')}</Typography>
        <Grid container spacing={1.5} role="radiogroup" aria-labelledby="dn-purpose">
          {config.purposes.map((p) => {
            const selected = p.id === purposeId;
            return (
              <Grid key={p.id} size={{ xs: 12, sm: 6 }}>
                <Card sx={{ height: '100%', borderColor: selected ? 'primary.main' : undefined, borderWidth: selected ? 2 : 1 }}>
                  <CardActionArea role="radio" aria-checked={selected} sx={{ height: '100%', p: 1.5 }}
                    onClick={() => { setPurposeId(p.id); if (p.suggested_amounts.length) setAmount(String(p.suggested_amounts[Math.min(1, p.suggested_amounts.length - 1)])); }}>
                    <Typography fontWeight={600}>{pick(p.name, p.name_local, i18n.language)}</Typography>
                    {p.description && <Typography variant="body2" color="text.secondary">{p.description}</Typography>}
                  </CardActionArea>
                </Card>
              </Grid>
            );
          })}
        </Grid>
      </section>

      <section aria-labelledby="dn-amount">
        <Typography id="dn-amount" variant="h3" component="h2" sx={{ mb: 1.5 }}>{t('donate.amount')}</Typography>
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 1.5 }}>
          {(purpose?.suggested_amounts ?? []).map((a) => (
            <Chip key={a} label={inr(a).replace('.00', '')} color={value === a ? 'primary' : 'default'} onClick={() => setAmount(String(a))} />
          ))}
        </Stack>
        <TextField label={t('donate.otherAmount')} type="number" value={amount} onChange={(e) => setAmount(e.target.value)} sx={{ maxWidth: 260 }}
          slotProps={{ input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> }, htmlInput: { min, max, step: 1 } }}
          error={amount !== '' && !amountOk} helperText={t('donate.limits', { min: inr(min).replace('.00', ''), max: inr(max).replace('.00', '') })} />
      </section>

      <section aria-labelledby="dn-donor">
        <Typography id="dn-donor" variant="h3" component="h2" sx={{ mb: 1.5 }}>{portal ? t('donate.receiptDetails') : t('donate.yourDetails')}</Typography>
        <Grid container spacing={2}>
          {!anonymous && (
            <Grid size={{ xs: 12, sm: 6 }}>
              <TextField label={portal ? t('donate.nameOnReceipt') : t('donate.name')} required={!portal} value={donor.name}
                onChange={(e) => setDonor({ ...donor, name: e.target.value })} helperText={portal ? t('donate.portalNameHint') : undefined} />
            </Grid>
          )}
          <Grid size={{ xs: 12, sm: 6 }}>
            <TextField label={t('donate.email')} type="email" value={donor.email} error={!emailOk}
              onChange={(e) => setDonor({ ...donor, email: e.target.value })} helperText={t('donate.emailHint')} />
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            <TextField label={t('donate.phone')} value={donor.phone} onChange={(e) => setDonor({ ...donor, phone: e.target.value })} />
          </Grid>
          <Grid size={12}>
            <TextField label={t('donate.message')} value={donor.message} onChange={(e) => setDonor({ ...donor, message: e.target.value })} multiline minRows={2} />
          </Grid>
          {config.allow_anonymous && (
            <Grid size={12}>
              <FormControlLabel control={<Switch checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />}
                label={<><Typography variant="body2">{t('donate.anonymous')}</Typography><Typography variant="caption" color="text.secondary">{t('donate.anonymousHint')}</Typography></>} />
            </Grid>
          )}
        </Grid>
      </section>

      {error && <Alert severity="error">{error}</Alert>}
      <Box>
        <Button variant="contained" size="large" startIcon={<LockIcon />} disabled={!valid || busy} onClick={() => void submit()}>
          {amountOk ? t('donate.payAmount', { amount: inr(value).replace('.00', '') }) : t('donate.pay')}
        </Button>
        <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1 }}>
          {config.gateway === 'TEST' ? t('donate.testNotice') : t('donate.secureNotice')}
        </Typography>
      </Box>
      <TestCheckoutDialog co={testCheckout} onDone={(r) => { const co = testCheckout!; setTestCheckout(null); void finish(co, r); }} />
    </Stack>
  );
}

/** The test gateway's stand-in for Razorpay Checkout: nothing is charged. */
function TestCheckoutDialog({ co, onDone }: { co: Checkout | null; onDone: (r: CheckoutResult | null) => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  if (!co) return null;
  const pay = async (succeed: boolean) => {
    setBusy(true);
    try { onDone(await testPay(co, succeed)); } finally { setBusy(false); }
  };
  return (
    <Dialog open onClose={() => onDone(null)} maxWidth="xs" fullWidth>
      <DialogTitle>{t('donate.test.title')}</DialogTitle>
      <DialogContent>
        <Alert severity="warning" sx={{ mb: 2 }}>{t('donate.test.notice')}</Alert>
        <Typography variant="h2" component="p">{inr(co.amount_paise / 100)}</Typography>
        <Typography color="text.secondary">{co.description}</Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={() => onDone(null)} disabled={busy}>{t('common.cancel')}</Button>
        <Button color="error" onClick={() => void pay(false)} disabled={busy}>{t('donate.test.fail')}</Button>
        <Button variant="contained" onClick={() => void pay(true)} disabled={busy}>{t('donate.test.pay')}</Button>
      </DialogActions>
    </Dialog>
  );
}
