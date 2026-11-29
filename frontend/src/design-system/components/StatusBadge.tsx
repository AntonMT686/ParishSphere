import Chip, { type ChipProps } from '@mui/material/Chip';
import { alpha, useTheme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';

type Tone = ChipProps['color'];

const STATUS_TONE: Record<string, Tone> = {
  ACTIVE: 'success',
  APPROVED: 'success',
  PUBLISHED: 'success',
  COMPLETED: 'success',
  RELEASED: 'success',
  DONE: 'success',
  DRAFT: 'default',
  OPEN: 'default',
  SUBMITTED: 'info',
  IN_REVIEW: 'info',
  IN_PROGRESS: 'info',
  UNDER_REVIEW: 'info',
  TRIAL: 'info',
  PENDING: 'warning',
  PAID: 'success',
  PROCESSING: 'info',
  REWORK: 'warning',
  RETURNED: 'warning',
  OVERDUE: 'warning',
  PROVISIONING: 'warning',
  REJECTED: 'error',
  SUSPENDED: 'error',
  FAILED: 'error',
  REFUNDED: 'default',
  ENDED: 'default',
  EXPIRED: 'default',
  CREATED: 'default',
  CANCELLED: 'default',
  INACTIVE: 'default',
  DECEASED: 'default',
  ARCHIVED: 'default',
};

export function statusTone(status: string): Tone {
  return STATUS_TONE[status.toUpperCase()] ?? 'default';
}

export interface StatusBadgeProps {
  status: string;
  size?: ChipProps['size'];
}

/** Consistent, translated status chip used across every module: a soft tonal pill with a status dot. */
export function StatusBadge({ status, size = 'small' }: StatusBadgeProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const key = status.toUpperCase();
  const tone = statusTone(key);
  const dark = theme.palette.mode === 'dark';
  const base = tone && tone !== 'default' ? theme.palette[tone] : null;
  const fg = base ? (dark ? base.light : base.dark) : theme.palette.text.secondary;
  const bg = base ? alpha(base.main, dark ? 0.18 : 0.1) : alpha(theme.palette.text.secondary, dark ? 0.16 : 0.08);
  return (
    <Chip
      size={size}
      color={tone}
      variant="filled"
      label={t(`status.${key}`, { defaultValue: key.replace(/_/g, ' ') })}
      sx={{
        bgcolor: bg,
        color: fg,
        border: '1px solid',
        borderColor: alpha(base ? base.main : theme.palette.text.secondary, dark ? 0.3 : 0.18),
        '& .MuiChip-label': { display: 'inline-flex', alignItems: 'center', gap: 0.75 },
        '& .MuiChip-label::before': {
          content: '""', width: 6, height: 6, borderRadius: '50%', bgcolor: base ? base.main : theme.palette.text.secondary, flexShrink: 0,
        },
      }}
    />
  );
}
