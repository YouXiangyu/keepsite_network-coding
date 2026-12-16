import { CaretRight, Check, NotePencil, Trash } from '@phosphor-icons/react';
import type { Ticket } from '../../data';
import Link from '../../app/Link';
import TicketImage from './TicketImage';
import { useTicketCover } from './coverPreference';
import { processingLabels } from './processing';

interface TicketCardProps {
  ticket: Ticket;
  to: string;
  onOpen?: () => void;
  fresh?: boolean;
  searching?: boolean;
  listView: boolean;
  selected?: boolean;
  onToggle: (id: string, range: boolean) => void;
  onDelete: (ticket: Ticket) => void;
  busy: boolean;
}

export default function TicketCard({ ticket, to, onOpen, fresh, searching, listView, selected, onToggle, onDelete, busy }: TicketCardProps) {
  const cover = useTicketCover(ticket);
  const { title, cinema, showtime, hall, seat } = ticket.fields;
  const { original, poster } = ticket.media;
  const { status } = ticket.processing;
  const name = title || '待补充片名';
  return <article className="ticket-card" data-ticket={ticket.id} data-fresh={fresh || undefined}
    data-searching={searching || undefined} data-selected={selected}>
    <Link to={to} onNavigate={onOpen} inert={selected !== undefined}>
      <TicketImage retry={false} media={cover} fallback={cover === poster ? original : undefined} title={title} />
      <div className="ticket-card-copy">
        <h2>{name}</h2>
        {ticket.note && <span className="has-note" title="已写备注"><NotePencil size={16} /><span className="visually-hidden">有备注</span></span>}
        <p className="ticket-cinema">{cinema || '影院未填写'}</p>
        <p className="ticket-date">{showtime
          ? <time dateTime={showtime}>{showtime.slice(0, 10).replace(/-/g, '.')}{listView && '  ' + showtime.slice(11, 16)}</time>
          : '日期待补充 · 按录入月份归档'}</p>
        {listView && (hall || seat) && <p className="ticket-seat">{[hall, seat].filter(Boolean).join(' · ')}</p>}
        {!['not_started', 'ready'].includes(status) && <span className="status-pill" data-state={status}>{processingLabels[status]}</span>}
        {original.cloudStatus !== 'saved' && <p className="ticket-cloud-warning">原票尚未云存</p>}
        {poster && poster.cloudStatus !== 'saved' && <p className="ticket-cloud-warning">海报尚未云存</p>}
      </div>
      {listView && <CaretRight size={18} aria-hidden="true" />}
    </Link>
    {selected === undefined ? (
      <button type="button" className="quick-delete" disabled={busy} aria-label={'快速删除《' + name + '》'}
        title="快速删除" onClick={() => onDelete(ticket)}><Trash size={18} /></button>
    ) : (
      <button type="button" className="select-ticket" aria-pressed={selected} disabled={busy}
        aria-label={'选择《' + name + '》' + (showtime ? ' ' + showtime.replace('T', ' ') : '')}
        onClick={event => onToggle(ticket.id, event.shiftKey)}>
        <span>{selected && <Check size={17} weight="bold" />}</span>
      </button>
    )}
  </article>;
}
