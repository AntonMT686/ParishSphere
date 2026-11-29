import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Skeleton from '@mui/material/Skeleton';
import Typography from '@mui/material/Typography';
import { alpha, useTheme } from '@mui/material/styles';
import type { ReactNode } from 'react';

export interface StatCardProps {
  label: string;
  value: ReactNode;
  icon?: ReactNode;
  hint?: ReactNode;
  tone?: 'primary' | 'secondary' | 'success' | 'warning' | 'error' | 'info';
  loading?: boolean;
  onClick?: () => void;
}

export function StatCard({ label, value, icon, hint, tone = 'primary', loading, onClick }: StatCardProps) {
  const theme = useTheme();
  const color = theme.palette[tone].main;
  const body = (
    <CardContent sx={{ display: 'flex', gap: 2, alignItems: 'flex-start', height: '100%' }}>
      <Box sx={{ minWidth: 0, flexGrow: 1 }}>
        <Typography variant="body2" color="text.secondary" noWrap sx={{ fontWeight: 500 }}>
          {label}
        </Typography>
        <Typography variant="h2" component="p" sx={{ mt: 0.5, fontSize: '1.75rem', lineHeight: 1.2, fontVariantNumeric: 'tabular-nums' }}>
          {loading ? <Skeleton width={64} /> : value}
        </Typography>
        {hint && (
          <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
            {hint}
          </Typography>
        )}
      </Box>
      {icon && (
        <Box
          sx={{
            width: 44,
            height: 44,
            borderRadius: '12px',
            display: 'grid',
            placeItems: 'center',
            color,
            background: `linear-gradient(135deg, ${alpha(color, 0.16)} 0%, ${alpha(color, 0.06)} 100%)`,
            border: `1px solid ${alpha(color, 0.18)}`,
            flexShrink: 0,
            '& svg': { fontSize: 22 },
          }}
        >
          {icon}
        </Box>
      )}
    </CardContent>
  );
  return (
    <Card
      onClick={onClick}
      sx={{
        height: '100%',
        position: 'relative',
        overflow: 'hidden',
        '&::before': {
          content: '""', position: 'absolute', insetInline: 0, top: 0, height: 3,
          background: `linear-gradient(90deg, ${color} 0%, ${alpha(color, 0.35)} 100%)`, opacity: 0.85,
        },
        ...(onClick && {
          cursor: 'pointer',
          '&:hover': { borderColor: alpha(color, 0.45), boxShadow: theme.shadows[3], transform: 'translateY(-1px)' },
        }),
      }}
    >
      {body}
    </Card>
  );
}
