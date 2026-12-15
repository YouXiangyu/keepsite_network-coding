import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Camera, Check } from '@phosphor-icons/react';
import { ApiError, assertSessionEpoch, errorMessage, getOperationStatus, getUploadStatus, mutate, sessionEpoch, uploadMedia, type SyncPosition } from '../../api';
import { emptyFields, fieldNames, NOTE_LIMIT, type AppData, type FieldName, type Ticket, type TicketFields } from '../../data';
import { NoteConflict, NoteField } from './TicketNote';
import type { RunMutation, RunReconciliation } from '../../app/useAccountWorkspace';
import { DraftPrompt } from '../../app/DraftGuard';
import Link from '../../app/Link';
import { useMedia } from '../../MediaProvider';
import { verifyMediaBlob } from '../../mediaCache';
import { sourceLabels } from './processing';

export const fieldLabels: Record<FieldName, string> = { title: '片名', cinema: '影院', hall: '影厅', seat: '座位', showtime: '放映时间' };
export type DraftCopy = { fields: TicketFields; file: File | null; note: string };
export default function TicketEditor({ tickets, copy, onCopy, busy, runMutation, runReconciliation, editId, onSaved, processingEnabled, processingUnavailableReason, cancelTo }: {
  copy?: DraftCopy; onCopy: (copy: DraftCopy) => void;
  tickets: Ticket[]; editId?: string; busy: boolean; runMutation: RunMutation; runReconciliation: RunReconciliation; onSaved: (id: string) => void; processingEnabled: boolean; processingUnavailableReason: string | null; cancelTo?: string;
}) {
  const [id] = useState(() => editId ?? crypto.randomUUID());
  const [editing, setEditing] = useState(!!editId);
  // A reconciled create still lives at /tickets/new. Follow its confirmed ID from then on.
  const item = editing ? tickets.find(ticket => ticket.id === id) : undefined;
  const [fields, setFields] = useState<TicketFields>(() => copy?.fields ?? item?.fields ?? emptyFields());
  const [note, setNote] = useState(() => copy?.note ?? item?.note ?? '');
  const [expectedNote, setExpectedNote] = useState(item?.note ?? '');
  const noteEdit = useRef<number | undefined>(copy?.note ? 0 : undefined);
  const baseline = useRef(item?.fields ?? emptyFields());
  const baselineSources = useRef<Ticket['fieldSources']>(item?.fieldSources ?? { title: 'empty', cinema: 'empty', hall: 'empty', seat: 'empty', showtime: 'empty' });
  const touched = useRef(new Map<FieldName, number>());
  const editSequence = useRef(0);
  const submissions = useRef(new Map<string, { operationId: string; file: File | null; fieldEdits: Partial<Record<FieldName, number>>; noteEdit?: number; submittedNote?: string; applied: boolean }>());
  const [deleted, setDeleted] = useState(!!editId && !item);
  const [preview, setPreview] = useState('');
  const [dragging, setDragging] = useState(false);
  const [persistedMedia, setPersistedMedia] = useState(item?.media.original);
  const originalImage = useMedia(persistedMedia, !preview);
  const displayPreview = preview || originalImage.url;
  const uploadIntent = useRef<{ file: File; uploadId: string; attempted: boolean } | null>(null);
  const [uploadStatus, setUploadStatus] = useState('');
  const [confirmed, setConfirmed] = useState('');
  const [updated, setUpdated] = useState<FieldName[]>([]);
  const [photoError, setPhotoError] = useState(false);
  const [error, updateError] = useState('');
  const [feedbackVersion, setFeedbackVersion] = useState(0);
  const feedback = useRef<HTMLParagraphElement>(null);
  const setError = (message: string) => {
    setConfirmed(''); setPhotoError(false); updateError(message);
    if (message) setFeedbackVersion(version => version + 1);
  };
  const [uncertain, setUncertain] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const file = useRef<File | null>(null);
  const uploaded = useRef<{ file: File; assetId: string } | null>(null);
  const objectUrl = useRef('');
  const alive = useRef(true);
  const operation = useRef<{ fingerprint: string; id: string } | null>(null);
  const page = useRef<HTMLElement>(null);
  const actions = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const root = page.current;
    const footer = actions.current;
    const workspace = root?.closest<HTMLElement>('.workspace');
    const navigation = root?.closest('.keepsite-shell')?.querySelector<HTMLElement>('.app-header nav');
    if (!root || !footer || !workspace || !navigation) return;
    const viewport = window.visualViewport;
    let frame = 0;
    let closed = false;
    const measure = () => {
      if (closed) return;
      const height = document.documentElement.clientHeight;
      const width = document.documentElement.clientWidth;
      const top = Math.max(0, viewport?.offsetTop ?? 0);
      const bottom = Math.min(height, top + (viewport?.height ?? height));
      const left = Math.max(0, viewport?.offsetLeft ?? 0);
      const right = Math.min(width, left + (viewport?.width ?? width));
      const navHeight = getComputedStyle(navigation).position === 'fixed' ? navigation.getBoundingClientRect().height : 0;
      const bottomInset = Math.max(navHeight, height - bottom);
      root.style.setProperty('--editor-viewport-top', `${top}px`);
      root.style.setProperty('--editor-viewport-left', `${left}px`);
      root.style.setProperty('--editor-viewport-right', `${Math.max(0, width - right)}px`);
      root.style.setProperty('--editor-bottom-inset', `${bottomInset}px`);
      const section = root.getBoundingClientRect();
      const contentLeft = Math.max(section.left, left);
      const contentRight = Math.min(section.right, right);
      root.style.setProperty('--editor-compact-right', `${Math.max(0, width - contentRight)}px`);
      // Probe both profiles without changing the field layout until the final decision.
      footer.dataset.layout = 'normal';
      const normalHeight = footer.getBoundingClientRect().height;
      footer.dataset.layout = 'compact';
      const side = footer.getBoundingClientRect();
      const inputs = [...root.querySelectorAll<HTMLInputElement>('.ticket-fields input')];
      const inputHeight = Math.max(...inputs.map(input => input.getBoundingClientRect().height));
      const fieldWidth = 16 * parseFloat(getComputedStyle(inputs[0]).fontSize);
      const availableHeight = Math.max(0, Math.min(bottom, height - navHeight) - top);
      const compact = availableHeight < normalHeight + inputHeight + 16 &&
        availableHeight >= Math.max(side.height, inputHeight + 8) && contentRight - contentLeft >= side.width + 12 + fieldWidth;
      footer.dataset.layout = compact ? 'compact' : 'normal';
      if (compact) {
        root.style.setProperty('--editor-inline-start', `${Math.max(0, contentLeft - section.left)}px`);
        root.style.setProperty('--editor-inline-end', `${Math.max(0, section.right - contentRight) + side.width + 12}px`);
        if (root.dataset.compactActions !== 'true') root.dataset.compactActions = 'true';
      } else {
        delete root.dataset.compactActions;
        root.style.removeProperty('--editor-inline-start'); root.style.removeProperty('--editor-inline-end');
      }
      root.style.setProperty('--editor-focus-gap', compact ? '4px' : '16px');
      const covered = compact ? bottomInset + 4 : normalHeight + bottomInset + 16;
      root.style.setProperty('--editor-covered-height', `${covered}px`);
      root.style.setProperty('--editor-bottom-space', `${Math.max(0, covered - parseFloat(getComputedStyle(workspace).paddingBottom))}px`);
    };
    const schedule = () => { if (!closed && !frame) frame = requestAnimationFrame(() => { frame = 0; measure(); }); };
    const observer = new ResizeObserver(schedule);
    observer.observe(footer); observer.observe(navigation);
    window.addEventListener('resize', schedule);
    viewport?.addEventListener('resize', schedule);
    viewport?.addEventListener('scroll', schedule);
    measure();
    return () => {
      closed = true; cancelAnimationFrame(frame); observer.disconnect();
      window.removeEventListener('resize', schedule);
      viewport?.removeEventListener('resize', schedule);
      viewport?.removeEventListener('scroll', schedule);
    };
  }, []);
  useLayoutEffect(() => {
    if (error) feedback.current?.scrollIntoView({ block: 'center', behavior: 'auto' });
  }, [error, feedbackVersion]);
  const currentFields = item?.fields ?? baseline.current;
  const currentSources = item?.fieldSources ?? baselineSources.current;
  const userChange = (key: FieldName) => touched.current.has(key) && (fields[key] !== currentFields[key] || currentSources[key] !== 'user');
  const noteChanged = (!editing || noteEdit.current !== undefined) && note.trim() !== (item?.note ?? '');
  const noteConflict = editing && !!item && noteChanged && expectedNote !== (item.note ?? '');
  const tooLong = Array.from(note).length > NOTE_LIMIT;
  const changed = !!preview || noteChanged || fieldNames.some(key => editing ? userChange(key) : fields[key] !== '');
  useEffect(() => {
    if (!item) { if (editing) { setDeleted(true); setError('这张电影票已被删除，当前草稿仍保留。不能保存到原记录，可以返回票夹另建。'); } return; }
    const added = fieldNames.filter(key => !touched.current.has(key) && fields[key] !== item.fields[key]);
    if (added.length) setUpdated(added);
    setFields(previous => {
      const next = { ...previous };
      for (const key of fieldNames) if (!touched.current.has(key)) next[key] = item.fields[key];
      return fieldNames.some(key => next[key] !== previous[key]) ? next : previous;
    });
    if (!file.current) setPersistedMedia(item.media.original);
    if (noteEdit.current === undefined) {
      setNote(item.note ?? '');
      setExpectedNote(item.note ?? '');
    }
  }, [item?.fields, item?.media.original.assetId, item?.note, editing]);
  const releasePreview = () => { if (objectUrl.current) URL.revokeObjectURL(objectUrl.current); objectUrl.current = ''; };
  useEffect(() => { alive.current = true; return () => { alive.current = false; releasePreview(); }; }, []);
  const select = (next?: File) => {
    if (!next || busy) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(next.type) || next.size > 12 * 1024 * 1024 || next.size === 0) {
      setError('请选择不超过 12 MiB 的 JPG、PNG 或 WebP 图片。'); setPhotoError(true); return;
    }
    releasePreview(); file.current = next; uploaded.current = null;
    uploadIntent.current = { file: next, uploadId: crypto.randomUUID(), attempted: false };
    setUploadStatus('原票尚未上传，当前仅为页面草稿。');
    objectUrl.current = URL.createObjectURL(next); setPreview(objectUrl.current); setError('');
  };
  const acceptFiles = (files: FileList) => {
    if (busy || !files.length) return;
    if (files.length > 1) {
      setError('请一次选择一张原票照片。');
      setPhotoError(true);
      return;
    }
    select(files[0]);
  };
  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      const files = event.clipboardData?.files;
      if (event.defaultPrevented || busy || !files?.length || document.querySelector('[role="dialog"]')) return;
      if ((event.target as Element)?.closest?.('input, textarea, [contenteditable]')) return;
      if (!Array.from(files).some(file => file.type.startsWith('image/'))) return;
      event.preventDefault();
      acceptFiles(files);
    };
    document.addEventListener('paste', paste);
    return () => document.removeEventListener('paste', paste);
  }, [busy]);
  useEffect(() => {
    if (!updated.length) return;
    const timer = setTimeout(() => setUpdated([]), 900);
    return () => clearTimeout(timer);
  }, [updated]);
  useEffect(() => {
    if (!copy) return;
    for (const key of fieldNames) if (copy.fields[key]) touched.current.set(key, ++editSequence.current);
    if (copy.file) select(copy.file);
    else setUploadStatus('已复制电影信息，请为新电影票选择原票照片。');
  }, []);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (deleted) return;
    if (!editing && !file.current) { setError('请先选择一张电影票照片。'); setPhotoError(true); return; }
    const changes = Object.fromEntries(fieldNames.filter(key => !editing ? fields[key] !== '' || touched.current.has(key) : userChange(key)).map(key => [key, fields[key]]));
    const selected = file.current;
    if (tooLong || noteConflict) return;
    if (editing && !selected && !noteChanged && Object.keys(changes).length === 0) { setError('尚未修改电影信息或原票。'); return; }
    const scope = sessionEpoch();
    void runMutation(async () => {
      let assetId: string | undefined;
      if (selected) {
        if (uploaded.current?.file !== selected) {
          const intent = uploadIntent.current;
          if (!intent || intent.file !== selected) throw new Error('上传草稿已改变，请重新选择图片。');
          let media;
          if (intent.attempted) {
            try {
              const status = await getUploadStatus(intent.uploadId);
              if (status.status === 'attached') throw new ApiError('图片已关联电影票，请先核对保存结果。', 409);
              media = status.asset ?? undefined;
            } catch (error) { if (!(error instanceof ApiError) || error.status !== 404) throw error; }
          }
          intent.attempted = true;
          setUploadStatus('正在上传或核对原票…');
          if (!media) media = await uploadMedia(selected, intent.uploadId);
          await verifyMediaBlob(selected, media, () => assertSessionEpoch(scope));
          assertSessionEpoch(scope);
          if (!alive.current) throw new DOMException('编辑页面已关闭。', 'AbortError');
          setUploadStatus('图片已上传，电影票引用尚待确认；这不代表电影票已保存。');
          uploaded.current = { file: selected, assetId: media.assetId };
        }
        assetId = uploaded.current!.assetId;
      }
      const payload = { ...(editing ? {} : { id }), fields: changes, ...(noteChanged ? { note: note.trim() } : {}),
        ...(editing && noteChanged ? { expectedNote } : {}),
        ...(assetId ? { originalAssetId: assetId } : {}) };
      const fingerprint = JSON.stringify({ editing, payload });
      if (operation.current?.fingerprint !== fingerprint) operation.current = { fingerprint, id: crypto.randomUUID() };
      assertSessionEpoch(scope);
      if (!submissions.current.has(operation.current.id)) submissions.current.set(operation.current.id, {
        operationId: operation.current.id, file: selected, applied: false,
        noteEdit: noteChanged ? noteEdit.current : undefined, submittedNote: payload.note,
        fieldEdits: Object.fromEntries(Object.keys(changes).map(key => [key, touched.current.get(key as FieldName)])),
      });
      return mutate(editing ? `/api/tickets/${encodeURIComponent(id)}` : '/api/tickets', editing ? 'PATCH' : 'POST', { ...payload, operationId: operation.current.id });
    }, {
      onStart: () => { setError(''); setConfirmed(''); },
      onError: failure => { if (alive.current) { if (uploadIntent.current?.attempted && !uploaded.current) setUploadStatus('原票上传结果尚未确认。再次保存会先核对上传，草稿仍保留。'); setError(errorMessage(failure)); setUncertain(!(failure instanceof ApiError) || failure.status === 0 || failure.status === 409 || failure.status >= 500); } },
      onCancel: () => { if (alive.current) { setError('保存请求已取消，结果尚未确认。请核对保存结果，草稿仍保留。'); setUncertain(true); } },
      onSuccess: next => {
        if (!alive.current) return;
        const current = next.tickets.find(ticket => ticket.id === id && ticket.deletedAt === null);
        if (!current) throw new Error('未返回已保存的电影票，请核对保存结果。');
        if (noteChanged && (current.note ?? '') !== note.trim()) {
          const submission = operation.current && submissions.current.get(operation.current.id);
          if (submission) submission.applied = true;
          reconcileDraft(next);
          return;
        }
        releasePreview(); onSaved(id);
      },
    });
  };
  const reconcile = () => void runReconciliation(async () => {
    let position: SyncPosition | undefined;
    const scope = sessionEpoch();
    // A durable receipt, rather than the current image or record version,
    // proves that a submission applied even if another device changed it later.
    for (const submission of submissions.current.values()) {

      const receipt = await getOperationStatus(submission.operationId);
      assertSessionEpoch(scope);
      submission.applied = receipt.applied;
      if (position && receipt.serverId !== position.serverId) throw new ApiError('核对期间同步服务已变更，请重新核对；草稿仍保留。');
      position = { serverId: receipt.serverId, committedCursor: receipt.committedCursor === null ? position?.committedCursor ?? null : Math.max(position?.committedCursor ?? 0, receipt.committedCursor) };
    }
    if (!position) throw new ApiError('没有需要核对的保存请求。');
    return position;
  }, {
    onStart: () => { setError(''); setConfirmed(''); },
    onError: failure => { if (alive.current) setError(errorMessage(failure)); },
    onSuccess: reconcileDraft,
  });
  function reconcileDraft(next: AppData) {
    if (!alive.current) return;
    const current = next.tickets.find(ticket => ticket.id === id);
    const confirmed = [...submissions.current.values()].filter(submission => submission.applied);
    if (current?.deletedAt != null || !current && (editing || confirmed.length > 0)) {
      setDeleted(true);
      setError('已保存的电影票已被删除。当前草稿保留，不能重新提交到已删除的记录。');
      return;
    }
    if (submissions.current.size > 0 && confirmed.length === 0) {
      setError('上次提交尚未确认，草稿仍保留。可以重试相同内容或稍后再次核对。');
      return;
    }
    if (current) {
      for (const submission of confirmed) {
        if (submission.submittedNote !== undefined) {
          if (submission.noteEdit === noteEdit.current && (current.note ?? '') === submission.submittedNote)
            noteEdit.current = undefined;
          else if (noteEdit.current !== undefined) setExpectedNote(submission.submittedNote);
        }
        for (const key of fieldNames) {
          const submittedSequence = submission.fieldEdits[key];
          if (submittedSequence !== undefined && (touched.current.get(key) ?? Infinity) <= submittedSequence) touched.current.delete(key);
        }
        if (submission.file && file.current === submission.file) {
          file.current = null;
          uploaded.current = null;
          releasePreview();
        }
      }
      const merged = { ...current.fields };
      for (const key of touched.current.keys()) merged[key] = fields[key];
      baseline.current = current.fields;
      baselineSources.current = current.fieldSources;
      setFields(merged);
      if (noteEdit.current === undefined) {
        setNote(current.note ?? '');
        setExpectedNote(current.note ?? '');
      }
      if (!file.current) { setPreview(''); setPersistedMedia(current.media.original); setUploadStatus(''); }
      setEditing(true);
      if (operation.current && submissions.current.get(operation.current.id)?.applied) operation.current = null;
    }
    setUncertain(false);
    if (current) setConfirmed('已核对保存结果，草稿中尚未提交的修改仍保留。再次保存会更新同一条记录。');
    else setError('尚未找到保存记录，草稿保留，可以重试。');
  }
  const feedbackBox = error && <p ref={feedback} className="form-error" role="alert">{error}</p>;
  return <section ref={page} className="ticket-editor-page"><DraftPrompt changed={changed} busy={busy} uncertain={!deleted && uncertain} />
    <span className="eyebrow">{editing ? 'Edit ticket' : 'New ticket'}</span>
    <h1>{editing ? '编辑电影票' : '录入电影票'}</h1>
    <p className="page-intro">{editing ? '修改票面信息或更换照片，手动填写的内容会优先保留。'
      : processingEnabled ? '选择原票，保存后自动识别。以下信息均为选填。' : '请选择原票照片，以下信息均为选填。'}</p>
    <form className="ticket-editor" onSubmit={submit}><fieldset disabled={busy}>
      <div className="original-fields">
        <button type="button" className="upload-card" data-dragging={dragging || undefined} onClick={() => fileInput.current?.click()}
          onDragOver={event => {
            event.preventDefault();
            if (busy || !event.dataTransfer.types.includes('Files')) return;
            event.dataTransfer.dropEffect = 'copy';
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={event => { event.preventDefault(); setDragging(false); acceptFiles(event.dataTransfer.files); }}>
        {displayPreview ? <img src={displayPreview} alt="原票预览" /> : <span>
          <Camera size={42} weight="duotone" /><strong>{dragging ? '松开以使用这张照片' : '选择电影票照片'}</strong>
          <small className="drag-hint">也可以拖入或粘贴一张照片</small>
          <small>JPG / PNG / WebP · 最大 12 MiB</small>
        </span>}
      </button>{photoError && feedbackBox}<input ref={fileInput} type="file" className="visually-hidden" accept="image/jpeg,image/png,image/webp" aria-label="选择原票照片" onChange={event => { select(event.target.files?.[0]); event.target.value = ''; }} />
        <p className="field-hint">{displayPreview ? '点击图片可以重新选择。' : ''}提交确认前仅为当前页面草稿，清除浏览器数据后无法恢复。</p>
        {uploadStatus && <p className="field-hint" role="status">{uploadStatus}</p>}
        {!preview && persistedMedia && <p className="field-hint" role="status">{originalImage.message}</p>}
        <NoteField value={note} onChange={value => { noteEdit.current = ++editSequence.current; setNote(value); }} />
        {noteConflict && <NoteConflict saved={item.note ?? ''}
          reload={() => { noteEdit.current = undefined; setNote(item.note ?? ''); setExpectedNote(item.note ?? ''); setError(''); }}
          keep={() => { setExpectedNote(item.note ?? ''); setError(''); }} />}
        <p className="status-note">{processingEnabled ? '手动填写的字段优先保留，也可暂时留空。' : processingUnavailableReason || '处理配置尚未就绪，当前可以手动填写或留空。'}</p></div>
      <div className="ticket-fields">{fieldNames.map(key => <label key={key} data-field={key} className={updated.includes(key) ? 'field-updated' : undefined}>{fieldLabels[key]}
        <input type={key === 'showtime' ? 'datetime-local' : 'text'} maxLength={key === 'title' ? 120 : 200} value={fields[key]} onChange={event => { touched.current.set(key, ++editSequence.current); setFields(previous => ({ ...previous, [key]: event.target.value })); }} />
        {(item || touched.current.has(key)) && <span className="field-source">{userChange(key) ? '手动修改，尚未保存' : sourceLabels[currentSources[key]]}</span>}
      </label>)}
        {!photoError && feedbackBox}
        {confirmed && <p className="auth-notice" role="status">{confirmed}</p>}
        {editing && !changed && !deleted && !uncertain && <span className="field-hint">尚未修改</span>}
        {deleted && <button type="button" className="secondary-button" onClick={() => onCopy({ fields, note, file: file.current })}>复制到新电影票</button>}
        {uncertain && !deleted && submissions.current.size > 0 && <button type="button" className="secondary-button" onClick={reconcile}>核对保存结果，保留草稿</button>}
      </div>
    </fieldset><footer ref={actions} className="ticket-editor-actions" aria-label="电影票操作">
      {busy && <span role="status" className="saving-stage">{uploadStatus.startsWith('正在上传') ? '上传原票中' : '正在确认保存'}</span>}
      <Link to={cancelTo ?? (editing ? `/tickets/${encodeURIComponent(id)}` : '/tickets')} className="secondary-button" disabled={busy}>取消</Link><button type="submit" className="primary-button" disabled={busy || deleted || tooLong || noteConflict}><Check size={20} />{busy ? '正在保存…' : '保存电影票'}</button></footer></form>
  </section>;
}
