import ChurchIcon from '@mui/icons-material/ChurchOutlined';
import DarkModeIcon from '@mui/icons-material/DarkModeOutlined';
import EditNoteIcon from '@mui/icons-material/EditNoteOutlined';
import FamilyIcon from '@mui/icons-material/FamilyRestroomOutlined';
import HomeIcon from '@mui/icons-material/HomeOutlined';
import LightModeIcon from '@mui/icons-material/LightModeOutlined';
import LogoutIcon from '@mui/icons-material/LogoutOutlined';
import CampaignIcon from '@mui/icons-material/CampaignOutlined';
import TranslateIcon from '@mui/icons-material/Translate';
import VolunteerIcon from '@mui/icons-material/VolunteerActivismOutlined';
import AppBar from '@mui/material/AppBar';
import Avatar from '@mui/material/Avatar';
import BottomNavigation from '@mui/material/BottomNavigation';
import BottomNavigationAction from '@mui/material/BottomNavigationAction';
import Box from '@mui/material/Box';
import Container from '@mui/material/Container';
import IconButton from '@mui/material/IconButton';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Toolbar from '@mui/material/Toolbar';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { alpha, useTheme } from '@mui/material/styles';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, Outlet, Link as RouterLink, useLocation } from 'react-router-dom';
import { useTenantBranding } from '@/api/tenant';
import { useUiStore } from '@/app/uiStore';
import { isStaffAccount, useAuthStore } from '@/auth/authStore';
import { IdleTimeoutDialog } from '@/auth/IdleTimeoutDialog';
import { NotificationsBell } from '@/features/notifications/NotificationsBell';
import { SUPPORTED_LANGUAGES } from '@/i18n';
import { usePortalHome } from './api';

const NAV = [
  { key: 'home', path: '/portal', icon: <HomeIcon /> },
  { key: 'family', path: '/portal/family', icon: <FamilyIcon /> },
  { key: 'notices', path: '/portal/notices', icon: <CampaignIcon /> },
  { key: 'donations', path: '/portal/donations', icon: <VolunteerIcon />, feature: 'show_donations' as const },
  { key: 'requests', path: '/portal/requests', icon: <EditNoteIcon />, feature: 'allow_requests' as const },
];

/**
 * The member portal: a simpler, warmer interface than the administration screens, for families signing
 * in with their Family ID. Tabs on wide screens, a bottom bar on phones. Staff accounts are sent back.
 */
export function PortalLayout() {
  const user = useAuthStore((s) => s.user);
  if (isStaffAccount(user)) return <Navigate to="/" replace />;
  return <PortalShell />;
}

function PortalShell() {
  const theme = useTheme();
  const { t, i18n } = useTranslation();
  const desktop = useMediaQuery(theme.breakpoints.up('md'));
  const location = useLocation();
  const logout = useAuthStore((s) => s.logout);
  const { mode, toggleMode } = useUiStore();
  const { data: branding } = useTenantBranding();
  const { data: home } = usePortalHome();
  const [langAnchor, setLangAnchor] = useState<HTMLElement | null>(null);

  const items = NAV.filter((n) => !n.feature || home?.features[n.feature] !== false);
  const current = [...items].reverse().find((n) => location.pathname === n.path || location.pathname.startsWith(`${n.path}/`))?.path ?? '/portal';
  const parish = branding?.display_name ?? t('app.name');

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', pb: desktop ? 4 : 10 }}>
      <AppBar position="sticky" elevation={0}
        sx={{ color: '#fff', background: `radial-gradient(900px 300px at 100% 0%, ${alpha(theme.palette.secondary.main, 0.22)} 0%, transparent 60%), linear-gradient(120deg, #121A3D 0%, ${theme.palette.primary.dark} 60%, ${theme.palette.primary.main} 100%)`, boxShadow: theme.shadows[2] }}>
        <Toolbar sx={{ gap: 1.5, minHeight: { xs: 60, sm: 68 } }}>
          <Avatar src={branding?.logo_url ?? undefined} alt="" variant="rounded" sx={{ bgcolor: alpha('#fff', 0.12), border: `1px solid ${alpha('#fff', 0.18)}`, color: 'inherit', width: 38, height: 38, borderRadius: '10px' }}>
            <ChurchIcon fontSize="small" />
          </Avatar>
          <Box sx={{ minWidth: 0, flexGrow: 1 }}>
            <Typography variant="subtitle1" fontWeight={700} noWrap>{parish}</Typography>
            {home && (
              <Typography variant="caption" noWrap component="div" sx={{ opacity: 0.85 }}>
                {t('portal.familyLine', { name: home.family.name, code: home.family_code })}
              </Typography>
            )}
          </Box>
          <Tooltip title={t('common.language')}>
            <IconButton color="inherit" aria-label={t('common.language')} onClick={(e) => setLangAnchor(e.currentTarget)}><TranslateIcon /></IconButton>
          </Tooltip>
          <Menu anchorEl={langAnchor} open={Boolean(langAnchor)} onClose={() => setLangAnchor(null)}>
            {SUPPORTED_LANGUAGES.map((l) => (
              <MenuItem key={l.code} selected={i18n.language === l.code} onClick={() => { void i18n.changeLanguage(l.code); setLangAnchor(null); }}>
                {l.label}
              </MenuItem>
            ))}
          </Menu>
          {desktop && (
            <Tooltip title={t('common.toggleTheme')}>
              <IconButton color="inherit" aria-label={t('common.toggleTheme')} onClick={toggleMode}>
                {mode === 'dark' ? <LightModeIcon /> : <DarkModeIcon />}
              </IconButton>
            </Tooltip>
          )}
          <Box sx={{ color: 'inherit', '& .MuiIconButton-root': { color: 'inherit' } }}><NotificationsBell /></Box>
          <Tooltip title={t('common.signOut')}>
            <IconButton color="inherit" aria-label={t('common.signOut')} onClick={() => void logout('logout')}><LogoutIcon /></IconButton>
          </Tooltip>
        </Toolbar>
        {desktop && (
          <Container maxWidth="lg">
            <Tabs value={current} textColor="inherit" TabIndicatorProps={{ sx: { bgcolor: 'secondary.light', height: 3 } }} aria-label={t('portal.nav.label')}
              sx={{ '& .MuiTab-root': { color: alpha('#fff', 0.72) }, '& .MuiTab-root.Mui-selected': { color: '#fff' } }}>
              {items.map((n) => (
                <Tab key={n.key} value={n.path} label={t(`portal.nav.${n.key}`)} icon={n.icon} iconPosition="start" component={RouterLink} to={n.path}
                  sx={{ minHeight: 48, '& svg': { fontSize: 20 } }} />
              ))}
            </Tabs>
          </Container>
        )}
      </AppBar>

      <Container maxWidth="lg" sx={{ pt: { xs: 2.5, md: 4 } }} component="main">
        <Outlet />
      </Container>

      {!desktop && (
        <Paper elevation={8} sx={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: (th) => th.zIndex.appBar, borderTop: 1, borderColor: 'divider', borderRadius: 0, pb: 'env(safe-area-inset-bottom)' }}>
          <BottomNavigation showLabels value={current} component="nav" aria-label={t('portal.nav.label')}>
            {items.map((n) => (
              <BottomNavigationAction key={n.key} value={n.path} label={t(`portal.nav.${n.key}`)} icon={n.icon} component={RouterLink} to={n.path}
                sx={{ minWidth: 0, px: 0.5 }} />
            ))}
          </BottomNavigation>
        </Paper>
      )}
      <IdleTimeoutDialog />
    </Box>
  );
}
