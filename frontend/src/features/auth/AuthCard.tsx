import LockIcon from '@mui/icons-material/LockOutlined';
import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';

export function AuthCard({ title, subtitle, icon, children }: {
  title: string;
  subtitle?: ReactNode;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card sx={{ border: 0, boxShadow: (theme) => theme.shadows[4], borderRadius: '18px' }}>
      <CardContent sx={{ p: { xs: 3, sm: 5 }, '&:last-child': { pb: { xs: 3, sm: 5 } } }}>
        <Stack spacing={1} alignItems="center" sx={{ mb: 3.5 }}>
          <Box sx={{ background: (theme) => `linear-gradient(135deg, ${theme.palette.primary.main} 0%, ${theme.palette.primary.dark} 100%)`, color: 'primary.contrastText', borderRadius: '14px', p: 1.5, display: 'flex', mb: 1, boxShadow: (theme) => `0 8px 20px ${theme.palette.primary.main}40` }}>
            {icon ?? <LockIcon />}
          </Box>
          <Typography variant="h2" component="h1" textAlign="center">
            {title}
          </Typography>
          {subtitle && (
            <Typography color="text.secondary" textAlign="center">
              {subtitle}
            </Typography>
          )}
        </Stack>
        {children}
      </CardContent>
    </Card>
  );
}

