import SupportIcon from '@mui/icons-material/SupportAgentOutlined';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '@/auth/authStore';
import { formatDateTime } from '@/lib/format';

/** Shown on every screen while a platform super admin works inside the parish. */
export function SupportBanner() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  if (!user?.support_ends_at) return null;
  return (
    <Alert severity="warning" icon={<SupportIcon />} square role="status"
      action={<Button color="inherit" size="small" sx={{ whiteSpace: 'nowrap' }} onClick={() => void logout()}>{t('support.end')}</Button>}
      sx={{ borderBottom: 1, borderColor: 'warning.light', py: 0.25 }}>
      {t('support.banner', { name: user.full_name, time: formatDateTime(user.support_ends_at) })}
    </Alert>
  );
}
