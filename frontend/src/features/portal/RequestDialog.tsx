import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Grid from '@mui/material/Grid2';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '@/api/client';
import type { PortalFamily, PortalMember, PortalRequest } from '@/api/types';
import { useFeedback } from '@/design-system';
import { portalKeys } from './api';

export type RequestTarget =
  | { kind: 'UPDATE_FAMILY'; family: PortalFamily }
  | { kind: 'UPDATE_MEMBER'; member: PortalMember }
  | { kind: 'ADD_MEMBER' }
  | { kind: 'OTHER' };

type Field = { key: string; type?: 'date' | 'email' | 'select'; options?: string[]; required?: boolean; full?: boolean };

const FAMILY_FIELDS: Field[] = [
  { key: 'address_line1', full: true }, { key: 'address_line2', full: true }, { key: 'city' }, { key: 'state' },
  { key: 'postal_code' }, { key: 'phone' }, { key: 'email', type: 'email', full: true },
];
const MARITAL = ['SINGLE', 'MARRIED', 'WIDOWED', 'SEPARATED', 'RELIGIOUS'];
const RELATIONSHIPS = ['SPOUSE', 'SON', 'DAUGHTER', 'FATHER', 'MOTHER', 'BROTHER', 'SISTER', 'GRANDSON', 'GRANDDAUGHTER',
  'SON_IN_LAW', 'DAUGHTER_IN_LAW', 'FATHER_IN_LAW', 'MOTHER_IN_LAW', 'GRANDFATHER', 'GRANDMOTHER', 'NEPHEW', 'NIECE', 'OTHER_RELATIVE', 'OTHER'];

function memberFields(showDob: boolean): Field[] {
  return [
    { key: 'first_name', required: true }, { key: 'last_name' }, { key: 'name_local', full: true },
    ...(showDob ? [{ key: 'date_of_birth', type: 'date' as const }] : []),
    { key: 'marital_status', type: 'select', options: MARITAL }, { key: 'phone' }, { key: 'email', type: 'email' },
    { key: 'occupation' }, { key: 'education' },
  ];
}
const NEW_MEMBER: Field[] = [
  { key: 'first_name', required: true }, { key: 'last_name' },
  { key: 'gender', type: 'select', options: ['M', 'F'], required: true },
  { key: 'relationship_to_head', type: 'select', options: RELATIONSHIPS, required: true },
  { key: 'date_of_birth', type: 'date' },
];

function initial(target: RequestTarget, fields: Field[]): Record<string, string> {
  const src: Record<string, unknown> =
    target.kind === 'UPDATE_FAMILY' ? target.family : target.kind === 'UPDATE_MEMBER' ? target.member : { relationship_to_head: 'SON' };
  return Object.fromEntries(fields.map((f) => [f.key, src[f.key] == null ? '' : String(src[f.key])]));
}

/**
 * A family asks the parish office to correct its records. Only the changed fields are sent, and
 * nothing changes until the Parish Secretary approves the request.
 */
export function RequestDialog({ target, onClose, showDob = true }: { target: RequestTarget | null; onClose: () => void; showDob?: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { toast, toastError } = useFeedback();
  const fields = !target ? [] : target.kind === 'UPDATE_FAMILY' ? FAMILY_FIELDS : target.kind === 'UPDATE_MEMBER' ? memberFields(showDob) : target.kind === 'ADD_MEMBER' ? NEW_MEMBER : [];
  const [values, setValues] = useState<Record<string, string>>({});
  const [start, setStart] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  useEffect(() => {
    if (!target) return;
    const v = initial(target, fields);
    setValues(v);
    setStart(target.kind === 'ADD_MEMBER' ? {} : v);
    setNote('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  const changes = Object.fromEntries(
    Object.entries(values).filter(([k, v]) => v !== (start[k] ?? '') && !(v === '' && start[k] === undefined)).map(([k, v]) => [k, v === '' ? null : v]),
  );
  const submit = useMutation({
    mutationFn: async () => (await api.post<PortalRequest>('/portal/requests', {
      kind: target!.kind,
      member_id: target!.kind === 'UPDATE_MEMBER' ? target!.member.id : null,
      changes: target!.kind === 'ADD_MEMBER' ? Object.fromEntries(Object.entries(values).filter(([, v]) => v !== '')) : changes,
      note: note.trim() || null,
    })).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: portalKeys.all });
      toast(t('portal.requestSent'));
      onClose();
    },
    onError: toastError,
  });
  if (!target) return null;
  const missing = fields.some((f) => f.required && !values[f.key]);
  const nothing = (target.kind === 'UPDATE_FAMILY' || target.kind === 'UPDATE_MEMBER') && Object.keys(changes).length === 0;
  const valid = !missing && !nothing && (target.kind !== 'OTHER' || note.trim().length >= 5);
  const title = target.kind === 'UPDATE_MEMBER' ? t('portal.correctMember', { name: target.member.name }) : t(`portal.kind.${target.kind}`);
  const label = (f: Field) => t(`portal.field.${f.key}`);
  const optionLabel = (f: Field, o: string) => (f.key === 'gender' ? t(`people.gender.${o}`) : f.key === 'relationship_to_head' ? t(`people.rel.${o}`) : t(`people.marital.${o}`, o));
  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Alert severity="info" sx={{ mb: 2 }}>{t('portal.requestHint')}</Alert>
        <Grid container spacing={2}>
          {fields.map((f) => (
            <Grid key={f.key} size={{ xs: 12, sm: f.full ? 12 : 6 }}>
              {f.type === 'select' ? (
                <TextField select label={label(f)} required={f.required} value={values[f.key] ?? ''} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}>
                  {!f.required && <MenuItem value="">—</MenuItem>}
                  {f.options!.map((o) => <MenuItem key={o} value={o}>{optionLabel(f, o)}</MenuItem>)}
                </TextField>
              ) : (
                <TextField label={label(f)} type={f.type ?? 'text'} required={f.required} value={values[f.key] ?? ''}
                  onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                  slotProps={f.type === 'date' ? { inputLabel: { shrink: true }, htmlInput: { max: new Date().toISOString().slice(0, 10) } } : undefined} />
              )}
            </Grid>
          ))}
          <Grid size={12}>
            <TextField label={target.kind === 'OTHER' ? t('portal.whatToCorrect') : t('portal.noteForOffice')} value={note} onChange={(e) => setNote(e.target.value)}
              multiline minRows={target.kind === 'OTHER' ? 4 : 2} required={target.kind === 'OTHER'} />
          </Grid>
        </Grid>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="contained" disabled={!valid || submit.isPending} onClick={() => submit.mutate()}>{t('portal.sendRequest')}</Button>
      </DialogActions>
    </Dialog>
  );
}
