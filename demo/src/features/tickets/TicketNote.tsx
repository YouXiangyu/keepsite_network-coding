import { useEffect, useRef, useState } from 'react';
import { NotePencil, Plus } from '@phosphor-icons/react';
import { errorMessage, mutate } from '../../api';
import { NOTE_LIMIT, type Ticket } from '../../data';
import { DraftPrompt } from '../../app/DraftGuard';
import type { RunMutation } from '../../app/useAccountWorkspace';

export function NoteField({ value, onChange, focus }: {
  value: string; onChange: (value: string) => void; focus?: boolean;
}) {
  const length = Array.from(value).length;
  return <label className="note-field">
    <span>备注<small aria-hidden="true">{length} / {NOTE_LIMIT}</small></span>
    <textarea rows={3} value={value} autoFocus={focus} maxLength={NOTE_LIMIT * 2} aria-label="备注"
      placeholder="记下看完这场电影的感受…" aria-invalid={length > NOTE_LIMIT}
      onChange={event => onChange(event.target.value)} />
    {length > NOTE_LIMIT && <span role="alert" className="form-error">备注最多 {NOTE_LIMIT} 字。</span>}
  </label>;
}

export interface NoteDraft { text: string; original: string }

export function NoteConflict({ saved, keep, reload }: { saved: string; keep: () => void; reload: () => void }) {
  return <div role="alert" className="form-error">
    另一台设备已修改备注。最新内容为「{saved || '已清空'}」。
    <div>
      <button type="button" className="text-button" onClick={reload}>使用最新备注</button>
      <button type="button" className="text-button" onClick={keep}>保留我的草稿</button>
    </div>
  </div>;
}

export default function TicketNote({ ticket, runMutation, busy, draft, setDraft }: {
  ticket: Ticket; runMutation: RunMutation; busy: boolean;
  draft?: NoteDraft; setDraft: (draft?: NoteDraft) => void;
}) {
  const saved = ticket.note ?? '';
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const operation = useRef<{ id: string; text: string; original: string } | undefined>(undefined);
  const alive = useRef(true);
  const opener = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!draft && restoreFocus.current && !busy) {
      restoreFocus.current = false;
      opener.current?.focus({ preventScroll: true });
    }
  }, [draft, busy]);
  const close = () => {
    restoreFocus.current = true;
    setDraft(undefined);
    setError('');
    operation.current = undefined;
  };
  if (!draft) return <section className="ticket-note" aria-label="观影备注">
    <button type="button" className="note-entry" ref={opener} disabled={busy}
      onClick={() => setDraft({ text: saved, original: saved })}>
      <NotePencil size={19} />{saved ? '编辑备注' : '添加备注'}{!saved && <Plus size={16} />}
    </button>
    {saved && <p>{saved}</p>}
  </section>;

  const text = draft.text.trim();
  const conflict = saved !== draft.original && saved !== text;
  const save = () => {
    if (busy || conflict || Array.from(draft.text).length > NOTE_LIMIT) return;
    if (text === saved) { close(); return; }
    if (operation.current?.text !== text || operation.current.original !== draft.original) {
      operation.current = { id: crypto.randomUUID(), text, original: draft.original };
    }
    const operationId = operation.current.id;
    void runMutation(() => mutate('/api/tickets/' + encodeURIComponent(ticket.id), 'PATCH', {
      operationId, note: text, expectedNote: draft.original,
    }), {
      onStart: () => { setSaving(true); setError(''); },
      onSuccess: next => {
        if (!alive.current) return;
        setSaving(false);
        const current = next.tickets.find(item => item.id === ticket.id && item.deletedAt === null);
        if (!current) return;
        if ((current.note ?? '') === text) { close(); return; }
        // The receipt confirms our write, but a later edit already superseded it.
        operation.current = undefined;
        setDraft({ ...draft, original: text });
      },
      onError: reason => { if (alive.current) { setSaving(false); setError(errorMessage(reason)); } },
      onCancel: () => { if (alive.current) { setSaving(false); setError('保存中断，备注仍在。请核对后重试。'); } },
    });
  };
  return <section className="ticket-note">
    <DraftPrompt changed={text !== saved} busy={saving} uncertain={false} />
    <fieldset disabled={busy}>
      <NoteField value={draft.text} onChange={value => setDraft({ ...draft, text: value })} focus />
      {conflict && <NoteConflict saved={saved}
        reload={() => { setDraft({ text: saved, original: saved }); setError(''); }}
        keep={() => { setDraft({ ...draft, original: saved }); setError(''); }} />}
      {error && !conflict && <p role="alert" className="form-error">{error}</p>}
      <div className="action-row">
        <button className="secondary-button" onClick={close}>取消</button>
        <button className="primary-button" disabled={conflict || Array.from(draft.text).length > NOTE_LIMIT}
          onClick={save}>{saving ? '正在保存…' : '保存备注'}</button>
      </div>
    </fieldset>
  </section>;
}
