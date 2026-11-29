import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CardHeader from '@mui/material/CardHeader';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '@/api/client';
import type { PortalSettings } from '@/api/types';
import { useFeedback } from '@/design-system';

const SWITCHES = ['enabled', 'show_member_dob', 'show_member_contacts', 'show_sacraments', 'show_donations', 'allow_requests'] as const;

/** Parish settings → what families see and may do in the member portal. */
export function PortalSettingsCard({ editable }: { editable: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { toast, toastError } = useFeedback();
  const { data } = useQuery({ queryKey: ['portal-settings'], queryFn: async () => (await api.get<PortalSettings>('/portal-settings')).data });
  const [form, setForm] = useState<PortalSettings | null>(null);
  useEffect(() => { if (data) setForm(data); }, [data]);
  const save = useMutation({
    mutationFn: async (s: PortalSettings) => (await api.put<PortalSettings>('/portal-settings', s)).data,
    onSuccess: (s) => { qc.setQueryData(['portal-settings'], s); toast(t('common.saved')); },
    onError: toastError,
  });
  if (!form) return null;
  const dirty = JSON.stringify(form) !== JSON.stringify(data);
  return (
    <Card sx={{ mt: 2 }}>
      <CardHeader title={t('portal.settings.title')} subheader={t('portal.settings.subtitle')} />
      <CardContent sx={{ pt: 0 }}>
        <Stack spacing={0.5}>
          {SWITCHES.map((k) => (
            <FormControlLabel key={k} disabled={!editable || (k !== 'enabled' && !form.enabled)}
              control={<Switch checked={Boolean(form[k])} onChange={(e) => setForm({ ...form, [k]: e.target.checked })} />}
              label={<><Typography variant="body2">{t(`portal.settings.${k}`)}</Typography>
                {k === 'show_sacraments' && <Typography variant="caption" color="text.secondary">{t('portal.settings.sacramentsHint')}</Typography>}</>} />
          ))}
        </Stack>
        <Stack spacing={2} sx={{ mt: 2 }}>
          <TextField label={t('portal.settings.welcome')} value={form.welcome_message ?? ''} disabled={!editable} multiline minRows={2}
            onChange={(e) => setForm({ ...form, welcome_message: e.target.value || null })} />
          <TextField label={t('portal.settings.welcomeLocal')} value={form.welcome_message_local ?? ''} disabled={!editable} multiline minRows={2}
            onChange={(e) => setForm({ ...form, welcome_message_local: e.target.value || null })} />
        </Stack>
        {editable && (
          <Button variant="contained" sx={{ mt: 2 }} disabled={!dirty || save.isPending} onClick={() => save.mutate(form)}>{t('portal.settings.save')}</Button>
        )}
      </CardContent>
    </Card>
  );
}
