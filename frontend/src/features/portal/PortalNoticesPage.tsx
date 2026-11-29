import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import Grid from '@mui/material/Grid2';
import LinearProgress from '@mui/material/LinearProgress';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { CATEGORIES } from '@/features/notices/api';
import { formatDate } from '@/lib/format';
import { pick, usePortalNotice, usePortalNotices } from './api';
import { NoticeTile } from './NoticeTile';

export function PortalNoticesPage() {
  const { t } = useTranslation();
  const { data = [], isLoading } = usePortalNotices();
  const [cat, setCat] = useState('');
  const shown = cat ? data.filter((n) => n.category === cat) : data;
  return (
    <Stack spacing={2}>
      <Typography variant="h1" component="h1">{t('portal.nav.notices')}</Typography>
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap role="group" aria-label={t('notices.categoryLabel')}>
        <Chip label={t('common.all')} color={cat ? 'default' : 'primary'} onClick={() => setCat('')} />
        {CATEGORIES.filter((c) => data.some((n) => n.category === c)).map((c) => (
          <Chip key={c} label={t(`notices.category.${c}`)} color={cat === c ? 'primary' : 'default'} onClick={() => setCat(c)} />
        ))}
      </Stack>
      {isLoading && <LinearProgress />}
      {!isLoading && shown.length === 0 && <Typography color="text.secondary">{t('portal.noNotices')}</Typography>}
      <Grid container spacing={2}>
        {shown.map((n) => <Grid key={n.id} size={{ xs: 12, md: 6 }}><NoticeTile n={n} /></Grid>)}
      </Grid>
    </Stack>
  );
}

export function PortalNoticePage() {
  const { t, i18n } = useTranslation();
  const { noticeId = '' } = useParams();
  const { data: n, isLoading, error } = usePortalNotice(noticeId);
  const [lang, setLang] = useState<'en' | 'ta'>(i18n.language.startsWith('ta') ? 'ta' : 'en');
  if (isLoading) return <LinearProgress />;
  if (error || !n) return <Alert severity="warning">{t('notices.notFound')}</Alert>;
  const hasLocal = Boolean(n.title_local || n.body_local);
  return (
    <Stack spacing={2}>
      <Button component={RouterLink} to="/portal/notices" startIcon={<ArrowBackIcon />} sx={{ alignSelf: 'flex-start' }}>{t('portal.nav.notices')}</Button>
      <Card sx={{ borderColor: n.is_important ? 'error.main' : undefined, borderWidth: n.is_important ? 2 : 1 }}>
        <CardContent>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }} flexWrap="wrap" useFlexGap>
            <Chip size="small" label={t(`notices.category.${n.category}`)} />
            {n.is_important && <Chip size="small" color="error" label={t('notices.important')} />}
            {hasLocal && (
              <ToggleButtonGroup exclusive size="small" value={lang} onChange={(_e, v: 'en' | 'ta' | null) => v && setLang(v)} sx={{ ml: 'auto' }}>
                <ToggleButton value="en">English</ToggleButton>
                <ToggleButton value="ta">தமிழ்</ToggleButton>
              </ToggleButtonGroup>
            )}
          </Stack>
          <Typography variant="h1" component="h1" gutterBottom>{pick(n.title, n.title_local, lang)}</Typography>
          <Typography sx={{ whiteSpace: 'pre-line', fontSize: '1.05rem', lineHeight: 1.7 }}>{pick(n.body, n.body_local, lang)}</Typography>
          {n.publish_at && <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 2 }}>{t('portal.publishedOn', { date: formatDate(n.publish_at) })}</Typography>}
          {n.attachments.length > 0 && (
            <Stack spacing={0.5} sx={{ mt: 2 }}>
              {n.attachments.map((a) => (
                <Link key={a.id} href={a.url} target="_blank" rel="noopener" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                  <AttachFileIcon fontSize="small" />{a.filename}
                </Link>
              ))}
            </Stack>
          )}
        </CardContent>
      </Card>
    </Stack>
  );
}
