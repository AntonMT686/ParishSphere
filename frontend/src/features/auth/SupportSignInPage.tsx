import SupportIcon from '@mui/icons-material/SupportAgentOutlined';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Stack from '@mui/material/Stack';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { api } from '@/api/client';
import type { TokenOut } from '@/api/types';
import { useAuthStore } from '@/auth/authStore';
import { useErrorMessage } from '@/design-system';
import { setStoredParishCode, subdomainFromHost } from '@/lib/tenant';
import { AuthCard } from './AuthCard';

/**
 * Landing page of a platform support link (`/support#code=…`). The one-time code is read from the URL
 * fragment (never sent to servers or logs), removed from the address bar, and exchanged for a session.
 */
export function SupportSignInPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const adopt = useAuthStore((s) => s.adopt);
  const errorMessage = useErrorMessage();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params = new URLSearchParams(window.location.hash.slice(1));
    const code = params.get('code');
    const parish = params.get('parish');
    window.history.replaceState(null, '', window.location.pathname);
    if (!code) {
      setError(t('support.noCode'));
      return;
    }
    if (parish && !subdomainFromHost(window.location.hostname)) {
      setStoredParishCode(parish);
      void qc.invalidateQueries({ queryKey: ['tenant'] });
    }
    api
      .post<TokenOut>('/auth/support/exchange', { code })
      .then(({ data }) => {
        adopt(data);
        navigate('/', { replace: true });
      })
      .catch((e: unknown) => setError(errorMessage(e)));
  }, [adopt, errorMessage, navigate, qc, t]);

  return (
    <AuthCard title={t('support.title')} subtitle={error ? undefined : t('support.signingIn')} icon={<SupportIcon />}>
      {error ? (
        <Stack spacing={2}>
          <Alert severity="error">{error}</Alert>
          <Button component={RouterLink} to="/login">{t('support.toLogin')}</Button>
        </Stack>
      ) : (
        <Stack alignItems="center"><CircularProgress aria-label={t('support.signingIn')} /></Stack>
      )}
    </AuthCard>
  );
}
