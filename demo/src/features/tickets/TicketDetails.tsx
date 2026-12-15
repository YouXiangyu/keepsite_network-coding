import { ArrowClockwise, CalendarBlank, CaretDown, MapPin, Armchair, ProjectorScreen, PencilSimple, Trash, ImageSquare } from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';
import { fieldNames, type FieldName, type Ticket } from '../../data';
import { DraftPrompt } from '../../app/DraftGuard';
import Link from '../../app/Link';
import { editPath } from '../../app/routes';
import { fieldLabels } from './TicketEditor';
import TicketImage from './TicketImage';
import { useTicketCover } from './coverPreference';
import ProcessingStatus, { useTicketProcessing, type ProcessingProps } from './ProcessingStatus';
import TicketNote, { type NoteDraft } from './TicketNote';
import PosterAttribution from './PosterAttribution';
import { processingLabels, sourceLabels } from './processing';

const facts = [
  ['showtime', CalendarBlank], ['cinema', MapPin], ['hall', ProjectorScreen], ['seat', Armchair],
] as const;

function fieldValue(ticket: Ticket, key: FieldName) {
  const value = ticket.fields[key];
  return (key === 'showtime' ? value.replace('T', ' ') : value) || '未填写';
}

type DetailProps = ProcessingProps & { source: string; onDelete: () => void; pinned: boolean; onPin?: () => void };

export default function TicketDetails({ ticket, ...props }: Omit<DetailProps, 'ticket'> & { ticket?: Ticket }) {
  const [draft, setDraft] = useState<NoteDraft>();
  if (!ticket) return <div className="empty-state">
    <h1>电影票或页面不存在</h1>
    <p>记录可能已被删除，请返回票夹查看。</p>
    {draft && draft.text !== draft.original && <>
      <DraftPrompt changed busy={false} uncertain={false} />
      <p role="alert">这张票已被删除，无法保存。请在离开前复制备注草稿。</p>
      <label className="note-field">备注草稿<textarea readOnly value={draft.text} onFocus={event => event.target.select()} /></label>
    </>}
  </div>;
  return <DetailContent {...props} ticket={ticket} note={
    <TicketNote ticket={ticket} draft={draft} setDraft={setDraft} busy={props.busy} runMutation={props.runMutation} />
  } />;
}

function DetailContent({ source, onDelete, note, pinned, onPin, ...processing }: DetailProps & { note: ReactNode }) {
  const { ticket, busy } = processing;
  const { original, poster } = ticket.media;
  const cover = useTicketCover(ticket);
  const showingPoster = poster && cover === poster;
  const status = ticket.processing.status;
  const task = useTicketProcessing(processing);
  const refreshTitle = !task.enabled ? processing.capabilities?.processingUnavailableReason || '原票云存和识别服务就绪后可刷新'
    : task.active ? '正在处理电影票' : '重新识别票面并匹配电影海报';
  return <div className="detail-layout">
    <div>
      <TicketImage media={cover} fallback={showingPoster ? original : undefined} title={ticket.fields.title} />
      {showingPoster && <>
        <PosterAttribution source={poster.source} />
        <details className="original-photo">
          <summary>查看原票照片</summary>
          <TicketImage media={original} title="原票照片" />
        </details>
      </>}
    </div>
    <section className="detail-information">
      <div className="ticket-kicker">
        <span className="eyebrow">Movie ticket</span>
        <span className="ticket-stripes" aria-hidden="true" />
      </div>
      <div className="detail-heading">
        <h1>{ticket.fields.title || '待补充片名'}</h1>
        {onPin && <button type="button" className="icon-button pin-poster" onClick={onPin} aria-pressed={pinned}
          title={pinned ? '取消票夹背景' : '设为票夹背景'} aria-label={pinned ? '取消票夹背景' : '设为票夹背景'}>
          <ImageSquare size={22} weight={pinned ? 'fill' : 'regular'} />
        </button>}
        <button type="button" className="icon-button reprocess" title={refreshTitle} aria-label={task.label}
          disabled={task.disabled} aria-busy={task.active} onClick={task.start}>
          <ArrowClockwise size={22} weight="bold" aria-hidden="true" />
        </button>
      </div>
      {task.active && <p className="processing-summary" role="status">原票已保存，{processingLabels[status]}。可先离开，结果会自动更新。</p>}
      {status === 'no_match' && <p className="processing-summary">原票已保留，可修改片名后重试匹配海报。</p>}
      {ticket.processing.error && <p className="processing-error" role={status === 'failed' ? 'alert' : 'status'}>{ticket.processing.error}</p>}
      {task.notice && <p className={task.failed ? 'form-error' : 'processing-notice'} role={task.failed ? 'alert' : 'status'}>{task.notice}</p>}
      {task.uncertain && <button className="secondary-button" disabled={busy} onClick={task.reconcile}>核对处理请求</button>}
      <dl className="ticket-facts">
        {facts.map(([key, Icon]) => <div key={key}>
          <dt><Icon size={18} aria-hidden="true" />{fieldLabels[key]}</dt>
          <dd>{fieldValue(ticket, key)}</dd>
        </div>)}
      </dl>
      {note}
      <div className="action-row">
        <Link to={editPath(ticket.id, source)} className="primary-button" disabled={busy}><PencilSimple size={18} />编辑电影票</Link>
        <button className="secondary-button delete-ticket" disabled={busy} onClick={onDelete}><Trash size={18} />删除电影票</button>
      </div>
      <details className="ticket-more">
        <summary>更多详细信息<CaretDown size={18} aria-hidden="true" /></summary>
        <ProcessingStatus ticket={ticket} capabilities={processing.capabilities} enabled={task.enabled} />
        <section className="field-sources">
          <h2>字段来源</h2>
          <dl>{fieldNames.map(key => <div key={key}>
            <dt>{fieldLabels[key]}</dt>
            <dd>{fieldValue(ticket, key)} · {sourceLabels[ticket.fieldSources[key]]}</dd>
          </div>)}</dl>
        </section>
        <section className="storage-summary">
          <h2>保存状态</h2>
          <p>{original.cloudStatus === 'saved' ? '原票已保存到云端' : '原票已保存到当前服务器，尚未云存'}</p>
          <p>{poster ? poster.cloudStatus === 'saved' ? '海报已保存到云端' : '海报尚未云存' : '暂无海报，正在显示原票'}</p>
          <h2>本机保存说明</h2>
          <p>本机可用情况以图片下方的校验与缓存状态为准。</p>
        </section>
      </details>
    </section>
  </div>;
}
