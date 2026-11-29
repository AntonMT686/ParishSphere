import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { alpha, useTheme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router-dom';
import { useTenantBranding } from '@/api/tenant';

/** Split-screen layout for sign-in pages: brand panel + form panel. */
export function AuthLayout() {
  const theme = useTheme();
  const { t } = useTranslation();
  const { data: branding } = useTenantBranding();
  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1.05fr 1fr' } }}>
      <Box
        sx={{
          display: { xs: 'none', md: 'flex' },
          flexDirection: 'column',
          justifyContent: 'space-between',
          p: { md: 6, lg: 8 },
          color: '#fff',
          position: 'relative',
          overflow: 'hidden',
          background: `radial-gradient(1200px 600px at 110% 110%, ${alpha(theme.palette.secondary.main, 0.35)} 0%, transparent 55%),
            radial-gradient(900px 500px at -10% -10%, ${alpha(theme.palette.primary.light, 0.35)} 0%, transparent 60%),
            linear-gradient(160deg, #10183A 0%, ${theme.palette.primary.dark} 55%, ${theme.palette.primary.main} 100%)`,
          '&::before': {
            content: '""',
            position: 'absolute',
            inset: 0,
            opacity: 0.07,
            backgroundImage:
              'linear-gradient(rgba(255,255,255,0.9) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.9) 1px, transparent 1px)',
            backgroundSize: '44px 44px',
            maskImage: 'radial-gradient(ellipse at 30% 40%, #000 20%, transparent 75%)',
          },
        }}
      >
        <Box sx={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Box sx={{ width: 44, height: 44, borderRadius: '12px', display: 'grid', placeItems: 'center', bgcolor: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.16)', backdropFilter: 'blur(6px)' }}>
            <Box component="img" src={branding?.logo_url ?? '/favicon.svg'} alt={branding?.logo_url ? branding.display_name : ''} sx={{ width: 30, height: 30, objectFit: 'contain' }} />
          </Box>
          <Typography fontWeight={700} sx={{ letterSpacing: '-0.01em', opacity: 0.95 }}>{branding?.display_name ?? t('app.name')}</Typography>
        </Box>
        <Box sx={{ position: 'relative', maxWidth: 520 }}>
          <Box sx={{ width: 48, height: 3, borderRadius: 2, bgcolor: 'secondary.main', mb: 3 }} />
          <Typography variant="h1" sx={{ color: 'inherit', fontSize: { md: '2.5rem', lg: '2.875rem' }, lineHeight: 1.1, letterSpacing: '-0.03em' }}>
            {t('app.name')}
          </Typography>
          <Typography sx={{ mt: 2, opacity: 0.82, fontSize: 18, lineHeight: 1.6 }}>{t('app.tagline')}</Typography>
          {branding?.diocese_name && (
            <Typography variant="body2" sx={{ mt: 4, opacity: 0.6 }}>{branding.diocese_name}</Typography>
          )}
        </Box>
      </Box>
      <Box sx={{ display: 'grid', placeItems: 'center', p: { xs: 2, sm: 4 }, bgcolor: 'background.default' }}>
        <Box sx={{ width: '100%', maxWidth: 440 }}>
          <Outlet />
        </Box>
      </Box>
    </Box>
  );
}
