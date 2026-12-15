import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ArrowLeft, FilmSlate, MagnifyingGlass, Trash } from '@phosphor-icons/react';
import { JournalHeader, JournalTools, MonthHeader, filterTickets } from './JournalHeader';
import { navigate } from '../../navigation';
import { detailPath, listPath, type ListContext } from '../../app/routes';
import type { Ticket } from '../../data';
import Link from '../../app/Link';
import TicketGrid, { type GridAnchor } from './TicketGrid';
import TicketCard from './TicketCard';
import { orderedTickets } from './collections';
import { matchesTicketSearch } from './search';
import { useTicketSelection } from './useTicketSelection';

export default function LibraryView({ guestNotice, backgroundControl, guide, listView, setListView, tickets, month, initial, remember, busy, retry, refreshing, anchor, onDelete }: {
  guide: ReactNode; guestNotice: ReactNode; backgroundControl: ReactNode;
  onDelete: (tickets: Ticket[], onDeleted?: () => void) => void;
  listView: boolean; setListView: (value: boolean) => void;
  tickets: Ticket[]; month?: string; initial: ListContext; remember: (context: ListContext) => void; busy: boolean; retry: () => void; refreshing: boolean; anchor: RefObject<GridAnchor | undefined>;
}) {
  const [context, setContext] = useState(initial);
  useEffect(() => { remember(context); }, [context, remember]);
  // Keep arrivals out of the measured grid until we know whether to reveal them.
  // Inserting them for even one layout pass can move the browser's scroll anchor.
  const [known, setKnown] = useState(() => new Set(tickets.map(t => t.id)));
  const [pending, setPending] = useState<string[]>([]);
  const reveal = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const id = reveal.current;
    if (!id || pending.length) return;
    const frame = requestAnimationFrame(() => {
      const card = Array.from(document.querySelectorAll<HTMLElement>('.ticket-card')).find(el => el.dataset.ticket === id);
      card?.scrollIntoView({ block: 'center' });
      card?.querySelector<HTMLElement>('a:not([inert]), .select-ticket')?.focus({ preventScroll: true });
      reveal.current = undefined;
    });
    return () => cancelAnimationFrame(frame);
  }, [pending]);
  const [fresh, setFresh] = useState<string[]>([]);
  useLayoutEffect(() => {
    const added = tickets.filter(t => !known.has(t.id)).map(t => t.id);
    if (!added.length && tickets.length === known.size) return;
    const next = new Set(tickets.map(t => t.id));
    setKnown(next);
    const defer = window.scrollY > 120;
    setPending(ids => ids.filter(id => next.has(id)).concat(defer ? added : []));
    if (!defer && added.length) setFresh(added);
  }, [tickets, known]);
  useEffect(() => {
    if (!fresh.length) return;
    const timer = window.setTimeout(() => setFresh([]), 600);
    return () => window.clearTimeout(timer);
  }, [fresh]);
  const update = (change: Partial<Pick<ListContext, 'search' | 'sort' | 'filter' | 'day'>>) => {
    selection.end();
    setPending([]);
    const next = { ...context, ...change }; setContext(next); remember(next);
  };
  const candidates = tickets.filter(ticket =>
    (!context.day || ticket.fields.showtime.slice(8, 10) === context.day) &&
    matchesTicketSearch(context.search, ticket.fields.title, ticket.fields.cinema));
  const matching = orderedTickets(filterTickets(candidates, context.filter), context.sort);
  const hidden = new Set(pending);
  const shown = matching.filter(t => known.has(t.id) && !hidden.has(t.id));
  const selection = useTicketSelection(shown, onDelete, busy);
  const selectedCount = selection.chosen.length;
  const newCount = matching.length - shown.length;
  const activeSearch = !!context.search.trim() || !!context.filter || !!context.day;
  const count = activeSearch ? `找到 ${matching.length} 张 · 共 ${tickets.length} 张` : `${tickets.length} 张`;
  const restore = anchor.current?.path === listPath(context) ? anchor.current : undefined;
  useLayoutEffect(() => {
    if (restore && 'shuffle' in restore) {
      window.scrollTo(0, restore.scroll);
      document.querySelector<HTMLButtonElement>('.journal-heading .shuffle')?.focus({ preventScroll: true });
    }
  }, []);
  useEffect(() => { anchor.current = undefined; }, [anchor]);
  const openCard = (ticket: Ticket, index: number) => {
    const path = listPath(context);
    const top = document.querySelectorAll('.ticket-grid .ticket-card')[index]?.getBoundingClientRect().top ?? 0;
    anchor.current = { path, index, id: ticket.id, top };
    navigate(path, true);
  };
  return <>
    {month && <Link to={context.allMonths ? '/months' : '/mine'} className="back-link">
      <ArrowLeft size={18} />返回{context.allMonths ? '全部月份' : '我的'}
    </Link>}
    {month
      ? <MonthHeader month={month} tickets={tickets} context={context} changeDay={day => update({ day })} />
      : <JournalHeader count={count} backgroundControl={backgroundControl} guestNotice={guestNotice}
          onShuffle={shown.length && !selection.selecting ? () => {
            const index = Math.floor(Math.random() * shown.length);
            const path = listPath(context);
            anchor.current = { path, shuffle: true, scroll: window.scrollY };
            navigate(path, true);
            navigate(detailPath(shown[index].id, path));
          } : undefined} />}
    {guide}
    <JournalTools count={month ? count : undefined} context={context} update={update} candidates={candidates}
      selecting={selection.selecting} toggleSelection={selection.selecting ? selection.end : selection.begin}
      hasResults={shown.length > 0} busy={busy} retry={retry} refreshing={refreshing}
      listView={listView} setListView={setListView} />
    {selection.selecting && <div className="selection-bar" role="group" aria-label="批量操作">
      <span role="status">已选 {selectedCount} 张</span>
      <button type="button" className="text-button" disabled={busy} onClick={selection.toggleAll}>
        {selectedCount === shown.length ? '取消全选' : '全选'}
      </button>
      <small data-limit={selectedCount > 200 || undefined}>{selectedCount > 200 ? '每次最多删除 200 张，请缩小选择范围。' : '点选、拖动框选或按住 Shift 连选'}</small>
      <button type="button" className="danger-button" disabled={busy || !selectedCount || selectedCount > 200}
        onClick={() => onDelete(selection.chosen, selection.end)}><Trash size={18} />删除所选</button>
    </div>}
    {newCount > 0 && <button type="button" className="primary-button incoming" onClick={() => {
      setFresh(pending); setPending([]);
      reveal.current = matching.find(t => hidden.has(t.id))?.id;
    }}>新增 {newCount} 张 · 查看</button>}
    {matching.length ? <div className="grid-interaction" data-selecting={selection.selecting || undefined} {...selection.events}>
      <TicketGrid restore={restore && 'id' in restore ? restore : undefined} listView={listView}>
      {shown.map((ticket, index) => <TicketCard key={ticket.id} ticket={ticket} listView={listView} fresh={fresh.includes(ticket.id)}
        busy={busy} selected={selection.selected?.has(ticket.id)} onToggle={selection.toggle} onDelete={target => onDelete([target])}
        searching={activeSearch} to={detailPath(ticket.id, listPath(context))} onOpen={() => openCard(ticket, index)} />)}
      </TicketGrid>
      {selection.box && <div className="selection-box" aria-hidden="true" style={selection.box} />}
    </div> : tickets.length ? (
      <div className="empty-state" role="status">
        <MagnifyingGlass size={42} weight="duotone" aria-hidden="true" />
        <h2>没有找到匹配的电影票</h2>
        <p>{context.filter || context.day ? '当前条件下没有票根，清除筛选后可以查看全部记录。' : '试试其他片名或影院。'}</p>
        <button className="secondary-button" onClick={() => update({ search: '', filter: undefined, day: undefined })}>
          {context.filter || context.day ? '清除筛选' : '清除搜索'}
        </button>
      </div>
    ) : month ? (
      <div className="empty-state" role="status">
        <h2>这个月份没有电影票</h2>
        <Link to="/months" className="text-link">查看全部月份</Link>
      </div>
    ) : (
      <div className="empty-state">
        <FilmSlate size={48} weight="duotone" aria-hidden="true" />
        <h2>你的第一张电影票</h2>
        <p>录入一张原票照片，开始整理自己的观影记录。</p>
        <Link to="/tickets/new" className="primary-button">录入第一张电影票</Link>
      </div>
    )}
  </>;
}
