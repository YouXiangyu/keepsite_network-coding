import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { ArrowLeft, ArrowClockwise, CaretDown, FilmSlate, MagnifyingGlass, Plus } from '@phosphor-icons/react';
import { navigate } from '../../navigation';
import { detailPath, listPath, type ListContext } from '../../app/routes';
import type { Ticket } from '../../data';
import Link from '../../app/Link';
import TicketGrid, { type GridAnchor } from './TicketGrid';
import TicketCard from './TicketCard';
import { monthLabel, orderedTickets } from './collections';
import { matchesTicketSearch } from './search';

export default function LibraryView({ tickets, month, initial, remember, busy, retry, refreshing, anchor }: {
  tickets: Ticket[]; month?: string; initial: ListContext; remember: (context: ListContext) => void; busy: boolean; retry: () => void; refreshing: boolean; anchor: RefObject<GridAnchor | undefined>;
}) {
  const [context, setContext] = useState(initial);
  useEffect(() => { remember(context); }, [context, remember]);
  const known = useRef(new Set(tickets.map(t => t.id)));
  const [pending, setPending] = useState<string[]>([]);
  const reveal = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const id = reveal.current;
    if (!id || pending.length) return;
    const frame = requestAnimationFrame(() => {
      const card = Array.from(document.querySelectorAll<HTMLElement>('.ticket-card')).find(el => el.dataset.ticket === id);
      card?.scrollIntoView({ block: 'center' });
      card?.querySelector('a')?.focus({ preventScroll: true });
      reveal.current = undefined;
    });
    return () => cancelAnimationFrame(frame);
  }, [pending]);
  const [fresh, setFresh] = useState<string[]>([]);
  useLayoutEffect(() => {
    const scrolled = window.scrollY > 120;
    const added = tickets.filter(t => !known.current.has(t.id)).map(t => t.id);
    known.current = new Set(tickets.map(t => t.id));
    if (added.length && scrolled) {
      setPending(ids => [...ids.filter(id => known.current.has(id)), ...added]);
    } else if (added.length) setFresh(added);
  }, [tickets]);
  useEffect(() => {
    if (!fresh.length) return;
    const timer = window.setTimeout(() => setFresh([]), 600);
    return () => window.clearTimeout(timer);
  }, [fresh]);
  const update = (change: Partial<Pick<ListContext, 'search' | 'sort'>>) => {
    setPending([]);
    const next = { ...context, ...change }; setContext(next); remember(next);
  };
  const matching = orderedTickets(tickets.filter(ticket => matchesTicketSearch(context.search, ticket.fields.title, ticket.fields.cinema)), context.sort);
  const hidden = new Set(pending);
  const shown = matching.filter(t => !hidden.has(t.id));
  const newCount = matching.length - shown.length;
  const activeSearch = !!context.search.trim();
  const count = activeSearch ? `找到 ${matching.length} 张 · 共 ${tickets.length} 张` : `${tickets.length} 张`;
  const restore = anchor.current?.path === listPath(context) ? anchor.current : undefined;
  useEffect(() => { anchor.current = undefined; }, [anchor]);
  return <>
    {month && <Link to={context.allMonths ? '/months' : '/mine'} className="back-link">
      <ArrowLeft size={18} />返回{context.allMonths ? '全部月份' : '我的'}
    </Link>}<header className="page-heading collection-heading"><div className="collection-title"><div><span className="eyebrow">FILM JOURNAL</span><h1>{month ? monthLabel(month) : '电影'}</h1><p>留住每一次走进电影院的时刻。</p></div><span className="collection-count" role="status" aria-label={activeSearch ? count : `${tickets.length} 张电影票`}>{count}</span></div><Link to="/tickets/new" className="primary-button collection-upload"><Plus size={20} />录入电影票</Link></header>
    <div className="collection-tools"><label className="collection-sort"><span className="visually-hidden">电影票排序</span><select value={context.sort} onChange={event => update({ sort: event.target.value === 'showtime' ? 'showtime' : event.target.value === 'oldest' ? 'oldest' : 'recent' })}><option value="recent">最近添加</option><option value="oldest">最早添加</option><option value="showtime">最近观影</option></select><CaretDown size={15} aria-hidden="true" /></label><button className="icon-button" aria-label="刷新票夹" onClick={retry} aria-busy={refreshing} disabled={busy || refreshing}><ArrowClockwise size={19} /></button></div>
    <label className="collection-search"><MagnifyingGlass size={22} /><span className="visually-hidden">搜索片名或影院</span><input type="search" value={context.search} onChange={event => update({ search: event.target.value })} placeholder="搜索片名或影院，支持拼音和首字母" /></label>
    {newCount > 0 && <button type="button" className="primary-button incoming" onClick={() => {
      setFresh(pending); setPending([]);
      reveal.current = matching.find(t => hidden.has(t.id))?.id;
    }}>新增 {newCount} 张 · 查看</button>}
    {matching.length ? <TicketGrid restore={restore}>
      {shown.map((ticket, index) => <TicketCard key={ticket.id} ticket={ticket} fresh={fresh.includes(ticket.id)}
        searching={activeSearch} to={detailPath(ticket.id, listPath(context))} onOpen={() => {
          const path = listPath(context);
          const top = document.querySelectorAll('.ticket-grid .ticket-card')[index]?.getBoundingClientRect().top ?? 0;
          anchor.current = { path, index, id: ticket.id, top };
          navigate(path, true);
        }} />)}
    </TicketGrid> : tickets.length ? <div className="empty-state" role="status"><h2>没有找到匹配的电影票</h2><p>试试其他片名或影院。</p><button className="secondary-button" onClick={() => update({ search: '' })}>清除搜索</button></div> : month ? <div className="empty-state" role="status"><h2>这个月份没有电影票</h2><Link to="/months" className="text-link">查看全部月份</Link></div> : <div className="empty-state"><FilmSlate size={48} weight="light" /><h2>你的第一张电影票</h2><p>录入一张原票照片，开始整理自己的观影记录。</p><Link to="/tickets/new" className="primary-button">录入第一张电影票</Link></div>}</>;
}
