import DarkModeIcon from '@mui/icons-material/DarkModeOutlined';
import LightModeIcon from '@mui/icons-material/LightModeOutlined';
import MenuIcon from '@mui/icons-material/Menu';
import TranslateIcon from '@mui/icons-material/Translate';
import ChurchIcon from '@mui/icons-material/ChurchOutlined';
import GroupsIcon from '@mui/icons-material/GroupsOutlined';
import HubIcon from '@mui/icons-material/HubOutlined';
import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import ListSubheader from '@mui/material/ListSubheader';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Toolbar from '@mui/material/Toolbar';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { alpha, useTheme } from '@mui/material/styles';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet, Link as RouterLink, useLocation } from 'react-router-dom';
import { useTenantBranding } from '@/api/tenant';
import { useUiStore } from '@/app/uiStore';
import { useCan } from '@/auth/authStore';
import { IdleTimeoutDialog } from '@/auth/IdleTimeoutDialog';
import { NotificationsBell } from '@/features/notifications/NotificationsBell';
import { GlobalSearch } from '@/features/search/GlobalSearch';
import { SUPPORTED_LANGUAGES } from '@/i18n';
import { useOrgTypes, typePath } from '@/features/org/api';
import { useTaskSummary } from '@/features/workflow/api';
import { sidebar as sidebarTokens } from '@/design-system/tokens';
import { visibleNavigation, type NavItem } from './navigation';
import { SupportBanner } from './SupportBanner';
import { UserMenu } from './UserMenu';

export const SIDEBAR_WIDTH = 268;

function isActive(pathname: string, path: string): boolean {
  return path === '/' ? pathname === '/' : pathname === path || pathname.startsWith(`${path}/`);
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { data: branding } = useTenantBranding();
  const can = useCan();
  const { i18n } = useTranslation();
  const { data: orgTypes } = useOrgTypes();
  const { data: tasks } = useTaskSummary();
  const orgItems: NavItem[] = (orgTypes ?? []).map((ot) => ({
    key: ot.code,
    label: i18n.language === 'ta' && ot.name_local ? ot.name_local : ot.name_plural,
    path: typePath(ot.code),
    icon: ot.code === 'COUNCIL' ? <ChurchIcon /> : ot.code === 'COMMITTEE' ? <HubIcon /> : <GroupsIcon />,
    permission: 'org_unit.view',
  }));
  const theme = useTheme();
  const rail = sidebarTokens[theme.palette.mode];
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', background: rail.background, color: rail.text }}>
      <Box sx={{ px: 2.5, height: 68, display: 'flex', alignItems: 'center', gap: 1.5, borderBottom: `1px solid ${rail.divider}`, flexShrink: 0 }}>
        <Box sx={{ width: 38, height: 38, borderRadius: '10px', display: 'grid', placeItems: 'center', bgcolor: 'rgba(255,255,255,0.08)', border: `1px solid ${rail.divider}`, flexShrink: 0 }}>
          <Box component="img" src={branding?.logo_url ?? '/favicon.svg'} alt="" sx={{ width: 26, height: 26, objectFit: 'contain' }} />
        </Box>
        <Box sx={{ minWidth: 0 }}>
          <Typography fontWeight={700} noWrap sx={{ color: rail.selectedText, letterSpacing: '-0.01em' }}>
            {branding?.display_name ?? t('app.name')}
          </Typography>
          <Typography variant="caption" noWrap component="p" sx={{ color: rail.muted }}>
            {branding?.diocese_name ?? t('app.name')}
          </Typography>
        </Box>
      </Box>
      <Box component="nav" aria-label="Main"
        sx={{ overflowY: 'auto', flexGrow: 1, px: 1.5, pt: 1, pb: 3, '&::-webkit-scrollbar-thumb': { backgroundColor: 'rgba(255,255,255,0.14)' } }}>
        {visibleNavigation(can, { organisations: orgItems }).map((section) => (
          <List
            key={section.key}
            dense
            subheader={
              <ListSubheader
                disableSticky
                sx={{ bgcolor: 'transparent', color: rail.muted, lineHeight: '30px', fontSize: 10.5, letterSpacing: '0.1em', mt: 1, px: 1.5 }}
              >
                {t(`nav.${section.key}`).toUpperCase()}
              </ListSubheader>
            }
          >
            {section.items.map((item) => (
              <ListItemButton
                key={item.path}
                component={RouterLink}
                to={item.path}
                selected={isActive(pathname, item.path)}
                onClick={onNavigate}
                sx={{
                  mb: 0.25, py: 0.75, px: 1.5, color: rail.text, position: 'relative',
                  '& .MuiListItemIcon-root': { color: rail.muted, minWidth: 34, '& svg': { fontSize: 20 } },
                  '&:hover': { bgcolor: rail.hover, color: rail.selectedText },
                  '&:hover .MuiListItemIcon-root': { color: rail.selectedText },
                  '&.Mui-selected, &.Mui-selected:hover': { bgcolor: rail.selected, color: rail.selectedText },
                  '&.Mui-selected .MuiListItemIcon-root': { color: rail.accent },
                  '&.Mui-selected::before': {
                    content: '""', position: 'absolute', left: -12, top: 8, bottom: 8, width: 3, borderRadius: '0 3px 3px 0', bgcolor: rail.accent,
                  },
                  '&.Mui-focusVisible': { outline: `2px solid ${rail.accent}`, outlineOffset: -2 },
                }}
              >
                <ListItemIcon>{item.icon}</ListItemIcon>
                <ListItemText primary={item.label ?? t(`nav.${item.key}`)} primaryTypographyProps={{ fontSize: 14, fontWeight: isActive(pathname, item.path) ? 600 : 500, noWrap: true }} />
                {item.key === 'myApprovals' && Boolean(tasks?.pending) && (
                  <Chip size="small" color={tasks!.overdue ? 'error' : 'primary'} label={tasks!.pending}
                    aria-label={t('workflow.pendingCount', { count: tasks!.pending })} sx={{ height: 20, fontSize: 11, fontWeight: 700, borderRadius: '10px' }} />
                )}
              </ListItemButton>
            ))}
          </List>
        ))}
      </Box>
    </Box>
  );
}

export function AdminLayout() {
  const theme = useTheme();
  const { t, i18n } = useTranslation();
  const desktop = useMediaQuery(theme.breakpoints.up('md'));
  const { mode, toggleMode, sidebarOpen, setSidebarOpen } = useUiStore();
  const [langAnchor, setLangAnchor] = useState<HTMLElement | null>(null);

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: 'background.default' }}>
      <Drawer
        variant={desktop ? 'permanent' : 'temporary'}
        open={desktop || sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        ModalProps={{ keepMounted: true }}
        sx={{
          width: desktop ? SIDEBAR_WIDTH : undefined,
          flexShrink: 0,
          '& .MuiDrawer-paper': { width: SIDEBAR_WIDTH, boxSizing: 'border-box', border: 0, bgcolor: '#0E1533' },
        }}
      >
        <Sidebar onNavigate={desktop ? undefined : () => setSidebarOpen(false)} />
      </Drawer>

      <Box sx={{ flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <AppBar
          position="sticky"
          elevation={0}
          color="inherit"
          sx={{ borderBottom: 1, borderColor: 'divider', bgcolor: alpha(theme.palette.background.paper, 0.86), backdropFilter: 'saturate(180%) blur(10px)' }}
        >
          <Toolbar sx={{ gap: 1, minHeight: { xs: 60, sm: 68 }, px: { xs: 1.5, sm: 3 } }}>
            {!desktop && (
              <IconButton edge="start" aria-label="Open navigation" onClick={() => setSidebarOpen(true)}>
                <MenuIcon />
              </IconButton>
            )}
            <GlobalSearch />
            <Box sx={{ flexGrow: 1 }} />
            <Tooltip title={t('common.language')}>
              <IconButton aria-label={t('common.language')} onClick={(e) => setLangAnchor(e.currentTarget)}>
                <TranslateIcon />
              </IconButton>
            </Tooltip>
            <Menu anchorEl={langAnchor} open={Boolean(langAnchor)} onClose={() => setLangAnchor(null)}>
              {SUPPORTED_LANGUAGES.map((l) => (
                <MenuItem
                  key={l.code}
                  selected={i18n.language === l.code}
                  onClick={() => {
                    void i18n.changeLanguage(l.code);
                    setLangAnchor(null);
                  }}
                >
                  {l.label}
                </MenuItem>
              ))}
            </Menu>
            <Tooltip title={t('common.toggleTheme')}>
              <IconButton aria-label={t('common.toggleTheme')} onClick={toggleMode}>
                {mode === 'light' ? <DarkModeIcon /> : <LightModeIcon />}
              </IconButton>
            </Tooltip>
            <NotificationsBell />
            <UserMenu />
          </Toolbar>
          <SupportBanner />
        </AppBar>
        <Box component="main" sx={{ px: { xs: 2, md: 3, lg: 4 }, py: { xs: 2.5, md: 3.5 }, flexGrow: 1, maxWidth: 1600, width: '100%', mx: 'auto' }}>
          <Outlet />
        </Box>
      </Box>
      <IdleTimeoutDialog />
    </Box>
  );
}
