import PriorityHighIcon from '@mui/icons-material/PriorityHigh';
import Card from '@mui/material/Card';
import CardActionArea from '@mui/material/CardActionArea';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import type { PortalNotice } from '@/api/types';
import { CATEGORY_COLOR } from '@/features/notices/api';
import { formatDate } from '@/lib/format';
import { pick } from './api';

/** A notice as a friendly card; important notices are outlined in red. */
export function NoticeTile({ n }: { n: PortalNotice }) {
  const { t, i18n } = useTranslation();
  const title = pick(n.title, n.title_local, i18n.language);
  const body = pick(n.body, n.body_local, i18n.language);
  return (
    <Card component="article" aria-label={title} sx={{ height: '100%', borderColor: n.is_important ? 'error.main' : undefined, borderWidth: n.is_important ? 2 : 1 }}>
      <CardActionArea component={RouterLink} to={`/portal/notices/${n.id}`} sx={{ height: '100%', alignItems: 'flex-start', display: 'flex' }}>
        <CardContent sx={{ width: '100%' }}>
          <Stack direction="row" spacing={1} sx={{ mb: 1 }} flexWrap="wrap" useFlexGap>
            <Chip size="small" label={t(`notices.category.${n.category}`)} color={CATEGORY_COLOR[n.category] ?? "default"} />
            {n.is_important && <Chip size="small" variant="outlined" color="error" icon={<PriorityHighIcon />} label={t('notices.important')} />}
          </Stack>
          <Typography variant="h3" component="h3" gutterBottom>{title}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden', whiteSpace: 'pre-line' }}>
            {body}
          </Typography>
          {n.publish_at && <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 1 }}>{formatDate(n.publish_at)}</Typography>}
        </CardContent>
      </CardActionArea>
    </Card>
  );
}
