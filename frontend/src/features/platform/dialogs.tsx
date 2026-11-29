import CopyIcon from '@mui/icons-material/ContentCopyOutlined';
import OpenIcon from '@mui/icons-material/OpenInNewOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import Grid from '@mui/material/Grid2';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useErrorMessage, useFeedback } from '@/design-system';
import { formatDateTime } from '@/lib/format';
import { platformApi } from './client';
import {
  parishHost,
  supportLink,
  useAllDioceses,
  useRefreshPlatform,
  type AdminCreated,
  type Diocese,
  type Parish,
  type SupportStart,
} from './api';

const CODE_RE = /^[A-Za-z0-9]{2,20}$/;
const USER_RE = /^[A-Za-z0-9._-]{3,100}$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** A secret shown exactly once (temporary passwords). */
export function SecretDialog({ secret, title, username, onClose }: {
  secret: string | null; title: string; username?: string | null; onClose: () => void;
}) {
  const { t } = useTranslation();
  const { toast } = useFeedback();
  return (
    <Dialog open={Boolean(secret)} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Alert severity="warning" sx={{ mb: 2 }}>{t('platform.secret.once')}</Alert>
        {username && <Typography variant="body2" color="text.secondary">{t('common.username')}: <b>{username}</b></Typography>}
        <Stack direction="row" alignItems="center" spacing={1} sx={{ mt: 1, p: 1.5, bgcolor: 'action.hover', borderRadius: 1 }}>
          <Typography sx={{ fontFamily: 'monospace', fontSize: 18, flexGrow: 1, wordBreak: 'break-all' }} data-testid="secret">{secret}</Typography>
          <Tooltip title={t('platform.secret.copy')}>
            <IconButton aria-label={t('platform.secret.copy')} onClick={() => { void navigator.clipboard?.writeText(secret ?? ''); toast(t('platform.secret.copied')); }}>
              <CopyIcon />
            </IconButton>
          </Tooltip>
        </Stack>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>{t('platform.secret.change')}</Typography>
      </DialogContent>
      <DialogActions><Button variant="contained" onClick={onClose}>{t('platform.secret.done')}</Button></DialogActions>
    </Dialog>
  );
}

export function CreateParishDialog({ open, onClose, onCreated }: {
  open: boolean; onClose: () => void; onCreated: (p: Parish) => void;
}) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const refresh = useRefreshPlatform();
  const { data: dioceses } = useAllDioceses();
  const empty = { diocese_code: '', code: '', name: '', subdomain: '', city: '', language: 'en', admin_username: 'admin', admin_full_name: '', admin_email: '' };
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const subdomain = f.subdomain || f.code.toLowerCase();
  const valid = Boolean(f.diocese_code) && CODE_RE.test(f.code) && f.name.trim().length >= 2 && /^[a-z0-9-]{2,63}$/.test(subdomain)
    && USER_RE.test(f.admin_username) && (!f.admin_email || EMAIL_RE.test(f.admin_email));

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const { data } = await platformApi.post<Parish>('/parishes', {
        diocese_code: f.diocese_code, code: f.code.toUpperCase(), name: f.name.trim(), subdomain, city: f.city.trim() || null,
        language: f.language, admin_username: f.admin_username.trim(), admin_full_name: f.admin_full_name.trim() || null,
        admin_email: f.admin_email.trim() || null,
      });
      void refresh();
      setF(empty);
      onCreated(data);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{t('platform.parish.new')}</DialogTitle>
      <DialogContent>
        <Grid container spacing={2} sx={{ pt: 1 }}>
          <Grid size={12}>
            <TextField select required label={t('platform.diocese')} value={f.diocese_code} onChange={set('diocese_code')}>
              {(dioceses ?? []).map((d) => <MenuItem key={d.id} value={d.code}>{d.name} ({d.code})</MenuItem>)}
            </TextField>
          </Grid>
          <Grid size={{ xs: 12, sm: 8 }}>
            <TextField required label={t('platform.parish.name')} value={f.name} onChange={set('name')} placeholder="St. Paul's Church" />
          </Grid>
          <Grid size={{ xs: 12, sm: 4 }}>
            <TextField required label={t('platform.parish.code')} value={f.code} onChange={set('code')} placeholder="STPAUL"
              error={Boolean(f.code) && !CODE_RE.test(f.code)} helperText={t('platform.parish.codeHint')}
              slotProps={{ htmlInput: { style: { textTransform: 'uppercase' } } }} />
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            <TextField label={t('platform.parish.subdomain')} value={f.subdomain} onChange={set('subdomain')} placeholder={f.code.toLowerCase() || 'stpaul'}
              helperText={t('platform.parish.subdomainHint', { address: parishHost(subdomain || '…') })} />
          </Grid>
          <Grid size={{ xs: 12, sm: 3 }}>
            <TextField label={t('platform.parish.city')} value={f.city} onChange={set('city')} />
          </Grid>
          <Grid size={{ xs: 12, sm: 3 }}>
            <TextField select label={t('common.language')} value={f.language} onChange={set('language')}>
              <MenuItem value="en">English</MenuItem>
              <MenuItem value="ta">தமிழ்</MenuItem>
            </TextField>
          </Grid>
          <Grid size={12}><Divider textAlign="left"><Typography variant="caption" color="text.secondary">{t('platform.parish.firstAdmin')}</Typography></Divider></Grid>
          <Grid size={{ xs: 12, sm: 4 }}>
            <TextField required label={t('common.username')} value={f.admin_username} onChange={set('admin_username')} error={!USER_RE.test(f.admin_username)} />
          </Grid>
          <Grid size={{ xs: 12, sm: 8 }}>
            <TextField label={t('common.name')} value={f.admin_full_name} onChange={set('admin_full_name')} placeholder={t('platform.parish.adminNameDefault')} />
          </Grid>
          <Grid size={12}>
            <TextField label={t('common.email')} type="email" value={f.admin_email} onChange={set('admin_email')}
              error={Boolean(f.admin_email) && !EMAIL_RE.test(f.admin_email)} helperText={t('platform.parish.adminEmailHint')} />
          </Grid>
        </Grid>
        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
        {busy && <Alert severity="info" sx={{ mt: 2 }}>{t('platform.parish.provisioning')}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
        <Button variant="contained" onClick={() => void submit()} disabled={!valid || busy}>{t('platform.parish.create')}</Button>
      </DialogActions>
    </Dialog>
  );
}

export function CreateDioceseDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const refresh = useRefreshPlatform();
  const { toast } = useFeedback();
  const empty = { code: '', name: '', bishop_name: '', city: '', state: '' };
  const [f, setF] = useState(empty);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const valid = CODE_RE.test(f.code) && f.name.trim().length >= 2;
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await platformApi.post<Diocese>('/dioceses', {
        code: f.code.toUpperCase(), name: f.name.trim(), bishop_name: f.bishop_name.trim() || null, city: f.city.trim() || null, state: f.state.trim() || null,
      });
      void refresh();
      toast(t('platform.dioceseCreated'));
      setF(empty);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{t('platform.newDiocese')}</DialogTitle>
      <DialogContent>
        <Grid container spacing={2} sx={{ pt: 1 }}>
          <Grid size={{ xs: 12, sm: 4 }}>
            <TextField required label={t('platform.parish.code')} value={f.code} onChange={set('code')} placeholder="TCY"
              slotProps={{ htmlInput: { style: { textTransform: 'uppercase' } } }} />
          </Grid>
          <Grid size={{ xs: 12, sm: 8 }}><TextField required label={t('common.name')} value={f.name} onChange={set('name')} placeholder="Diocese of Trichy" /></Grid>
          <Grid size={12}><TextField label={t('platform.bishop')} value={f.bishop_name} onChange={set('bishop_name')} /></Grid>
          <Grid size={{ xs: 12, sm: 6 }}><TextField label={t('platform.parish.city')} value={f.city} onChange={set('city')} /></Grid>
          <Grid size={{ xs: 12, sm: 6 }}><TextField label={t('platform.state')} value={f.state} onChange={set('state')} /></Grid>
        </Grid>
        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="contained" onClick={() => void submit()} disabled={!valid || busy}>{t('common.create')}</Button>
      </DialogActions>
    </Dialog>
  );
}

export function AddAdminDialog({ parish, open, onClose, onCreated }: {
  parish: Parish; open: boolean; onClose: () => void; onCreated: (r: AdminCreated) => void;
}) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const refresh = useRefreshPlatform();
  const empty = { username: '', full_name: '', email: '' };
  const [f, setF] = useState(empty);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const valid = USER_RE.test(f.username) && f.full_name.trim().length >= 2 && (!f.email || EMAIL_RE.test(f.email));
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const { data } = await platformApi.post<AdminCreated>(`/parishes/${parish.id}/admins`, {
        username: f.username.trim(), full_name: f.full_name.trim(), email: f.email.trim() || null,
      });
      void refresh();
      setF(empty);
      onCreated(data);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{t('platform.admins.add')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField required label={t('common.username')} value={f.username} onChange={set('username')} />
          <TextField required label={t('common.name')} value={f.full_name} onChange={set('full_name')} />
          <TextField label={t('common.email')} type="email" value={f.email} onChange={set('email')} helperText={t('platform.parish.adminEmailHint')} />
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="contained" onClick={() => void submit()} disabled={!valid || busy}>{t('common.add')}</Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * Ask for a reason and a duration, then hand over a one-time link that signs the super admin into the
 * parish. The link is a normal anchor (opened by the click itself, so pop-up blockers allow it).
 */
export function SupportDialog({ parish, open, onClose }: { parish: Parish; open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const refresh = useRefreshPlatform();
  const [reason, setReason] = useState('');
  const [minutes, setMinutes] = useState(60);
  const [start, setStart] = useState<SupportStart | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const close = () => { setStart(null); setReason(''); setError(null); onClose(); };
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const { data } = await platformApi.post<SupportStart>(`/parishes/${parish.id}/support`, { reason: reason.trim(), minutes });
      setStart(data);
      void refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onClose={close} maxWidth="sm" fullWidth>
      <DialogTitle>{t('platform.support.openTitle', { parish: parish.name })}</DialogTitle>
      <DialogContent>
        {!start ? (
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Alert severity="info">{t('platform.support.explain')}</Alert>
            <TextField required autoFocus label={t('platform.support.reason')} value={reason} onChange={(e) => setReason(e.target.value)}
              placeholder={t('platform.support.reasonPlaceholder')} multiline minRows={2} helperText={t('platform.support.reasonHint')} />
            <TextField select label={t('platform.support.duration')} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} sx={{ maxWidth: 240 }}>
              {[15, 30, 60, 120].map((m) => <MenuItem key={m} value={m}>{t('platform.support.minutes', { count: m })}</MenuItem>)}
            </TextField>
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        ) : (
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Alert severity="success">{t('platform.support.ready', { time: formatDateTime(start.grant.expires_at) })}</Alert>
            <Typography variant="body2" color="text.secondary">{t('platform.support.linkHint')}</Typography>
            <Box>
              <Button variant="contained" size="large" endIcon={<OpenIcon />} component="a" href={supportLink(start, parish)}
                target="_blank" rel="noopener noreferrer" onClick={() => window.setTimeout(close, 300)}>
                {t('platform.support.open', { parish: parish.name })}
              </Button>
            </Box>
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={close}>{start ? t('common.close') : t('common.cancel')}</Button>
        {!start && (
          <Button variant="contained" color="warning" onClick={() => void submit()} disabled={reason.trim().length < 5 || busy}>
            {t('platform.support.start')}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
