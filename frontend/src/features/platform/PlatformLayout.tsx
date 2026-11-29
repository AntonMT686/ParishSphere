import AdminIcon from '@mui/icons-material/AdminPanelSettingsOutlined';
import DarkModeIcon from '@mui/icons-material/DarkModeOutlined';
import LightModeIcon from '@mui/icons-material/LightModeOutlined';
import LogoutIcon from '@mui/icons-material/LogoutOutlined';
import Alert from '@mui/material/Alert';
import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Toolbar from '@mui/material/Toolbar';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { alpha, useTheme } from '@mui/material/styles';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, Outlet, Link as RouterLink, useLocation, useNavigate } from 'react-router-dom';
import { useUiStore } from '@/app/uiStore';
import { LoadingScreen } from '@/auth/guards';
import { useErrorMessage } from '@/design-system';
import { AuthCard } from '@/features/auth/AuthCard';
import { usePlatformAuth } from './client';

const TABS = [
  { key: 'overview', path: '/platform' },
  { key: 'parishes', path: '/platform/parishes' },
  { key: 'dioceses', path: '/platform/dioceses' },
  { key: 'support', path: '/platform/support' },
] as const;

function currentTab(pathname: string): string {
  const hit = [...TABS].reverse().find((t) => pathname === t.path || pathname.startsWith(`${t.path}/`));
  return hit?.path ?? '/platform';
}

/** Keeps the console token fresh while the tab is in use (the server stops renewing after 12 hours). */
function useTokenRenewal() {
  const { token, expiresAt, renew, logout } = usePlatformAuth();
  useEffect(() => {
    if (!token) return;
    const due = Math.max(expiresAt - Date.now() - 2 * 60_000, 5_000);
    const timer = window.setTimeout(() => {
      renew().catch(() => logout('expired'));
    }, due);
    return () => window.clearTimeout(timer);
  }, [token, expiresAt, renew, logout]);
}

/** The platform console: signed in with a platform (super admin) account, separate from any parish. */
export function PlatformLayout() {
  const { t } = useTranslation();
  const theme = useTheme();
  const { pathname } = useLocation();
  const qc = useQueryClient();
  const { token, user, loadMe, logout } = usePlatformAuth();
  const { mode, toggleMode } = useUiStore();
  const [failed, setFailed] = useState(false);
  useTokenRenewal();

  useEffect(() => {
    if (token && !user) loadMe().catch(() => setFailed(true));
  }, [token, user, loadMe]);

  if (!token || failed) return <Navigate to="/platform/login" replace state={{ from: pathname }} />;
  if (!user) return <LoadingScreen />;
  if (!user.is_super_admin) {
    return (
      <Box sx={{ p: 4, maxWidth: 560, mx: 'auto' }}>
        <Alert severity="warning" action={<Button onClick={() => logout()}>{t('common.signOut')}</Button>}>
          {t('platform.notSuperAdmin')}
        </Alert>
      </Box>
    );
  }

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }}>
      <AppBar position="sticky" elevation={0} color="inherit"
        sx={{ borderBottom: 1, borderColor: 'divider', bgcolor: alpha(theme.palette.background.paper, 0.92), backdropFilter: 'blur(8px)' }}>
        <Toolbar sx={{ gap: 1.5, flexWrap: 'wrap' }}>
          <AdminIcon color="primary" />
          <Typography fontWeight={700} sx={{ mr: 1 }}>{t('platform.title')}</Typography>
          <Chip size="small" color="warning" variant="outlined" label={t('platform.superAdmin')} sx={{ display: { xs: 'none', sm: 'inline-flex' } }} />
          <Box sx={{ flexGrow: 1 }} />
          <Typography variant="body2" color="text.secondary" sx={{ display: { xs: 'none', md: 'block' } }}>{user.full_name}</Typography>
          <Tooltip title={t('common.toggleTheme')}>
            <IconButton aria-label={t('common.toggleTheme')} onClick={toggleMode}>
              {mode === 'light' ? <DarkModeIcon /> : <LightModeIcon />}
            </IconButton>
          </Tooltip>
          <Tooltip title={t('common.signOut')}>
            <IconButton aria-label={t('common.signOut')} onClick={() => { logout(); qc.removeQueries({ queryKey: ['platform'] }); }}>
              <LogoutIcon />
            </IconButton>
          </Tooltip>
        </Toolbar>
        <Tabs value={currentTab(pathname)} variant="scrollable" allowScrollButtonsMobile sx={{ px: { xs: 1, md: 2 } }}>
          {TABS.map((tab) => (
            <Tab key={tab.key} value={tab.path} label={t(`platform.nav.${tab.key}`)} component={RouterLink} to={tab.path} />
          ))}
        </Tabs>
      </AppBar>
      <Box component="main" sx={{ p: { xs: 2, md: 3 }, maxWidth: 1400, mx: 'auto' }}>
        <Outlet />
      </Box>
    </Box>
  );
}

export function PlatformLoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const errorMessage = useErrorMessage();
  const { token, ended, login } = usePlatformAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const from = (location.state as { from?: string } | null)?.from;

  if (token && !busy) return <Navigate to={from?.startsWith('/platform') ? from : '/platform'} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email.trim(), password);
      navigate(from?.startsWith('/platform') ? from : '/platform', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2, bgcolor: 'background.default' }}>
      <Box sx={{ width: '100%', maxWidth: 420 }}>
        <AuthCard title={t('platform.title')} subtitle={t('platform.loginSubtitle')} icon={<AdminIcon />}>
          <Box component="form" noValidate onSubmit={(e) => void submit(e)}>
            <Stack spacing={2}>
              {ended === 'expired' && !error && <Alert severity="info">{t('platform.sessionEnded')}</Alert>}
              {error && <Alert severity="error">{error}</Alert>}
              <TextField label={t('common.email')} type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
              <TextField label={t('auth.password')} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              <Button type="submit" variant="contained" size="large" disabled={busy || !email || !password}>{t('auth.signIn')}</Button>
              <Typography variant="caption" color="text.secondary" textAlign="center">{t('platform.loginHint')}</Typography>
            </Stack>
          </Box>
        </AuthCard>
      </Box>
    </Box>
  );
}
