import { useEffect, useRef, type ReactNode } from 'react';
import { ArrowClockwise, CaretDown, Check, FadersHorizontal, FilmSlate, ListBullets,
  MagnifyingGlass, NotePencil, Plus, SelectionAll, Shuffle, SquaresFour, Ticket as TicketIcon } from '@phosphor-icons/react';
import type { Ticket } from '../../data';
import type { ListContext, TicketFilter } from '../../app/routes';
import Link from '../../app/Link';
import { monthLabel } from './collections';

const filters = [
  { value: 'notes', label: '有备注', matches: (ticket: Ticket) => !!ticket.note },
  { value: 'incomplete', label: '待补全', matches: (ticket: Ticket) => Object.values(ticket.fields).some(v => !v.trim()) },
  { value: 'originals', label: '暂无海报', matches: (ticket: Ticket) => !ticket.media.poster },
] as const;

export function filterTickets(tickets: Ticket[], filter?: TicketFilter) {
  const rule = filters.find(option => option.value === filter);
  return rule ? tickets.filter(rule.matches) : tickets;
}

export function JournalHeader({ count, backgroundControl, guestNotice, onShuffle }: {
  count: string; backgroundControl: ReactNode; guestNotice: ReactNode; onShuffle?: () => void;
}) {
  return <header className="journal-heading">
    <div className="collection-title">
      <h1>电影</h1>
      <span className="collection-count" role="status">{count}</span>
    </div>
    <div className="journal-actions">
      {backgroundControl}
      <button type="button" className="shuffle" onClick={onShuffle} disabled={!onShuffle}>
        <Shuffle size={19} />随机回看
      </button>
      <Link to="/tickets/new" className="primary-button collection-upload">
        <Plus size={19} weight="bold" />录入电影票
      </Link>
    </div>
    {guestNotice}
  </header>;
}

export function MonthHeader({ month, tickets, context, changeDay }: {
  month: string; tickets: Ticket[]; context: ListContext; changeDay: (day?: string) => void;
}) {
  const number = Number(month.slice(5));
  const start = new Date(month + '-01T00:00:00Z');
  const offset = (start.getUTCDay() + 6) % 7;
  const last = new Date(start);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const days = Array.from({ length: last.getUTCDate() }, (_, i) => String(i + 1).padStart(2, '0'));
  const counts = new Map<string, number>();
  for (const t of tickets) {
    if (!t.fields.showtime.startsWith(month + '-')) continue;
    const day = t.fields.showtime.slice(8, 10);
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  return <header className="month-heading">
    <div className="month-caption">
      <h1>{monthLabel(month)}</h1>
      <p>{tickets.length} 场电影 · {counts.size} 个观影日</p>
      {context.day && <button className="quiet-button" onClick={() => changeDay()}>查看整月</button>}
    </div>
    <div className="screening-calendar" role="group" aria-label="观影日历">
      {Array.from('一二三四五六日').map(d => <span key={d}>{d}</span>)}
      {days.map((day, i) => {
        const count = counts.get(day) ?? 0;
        return <button type="button" key={day} disabled={!count && day !== context.day}
          style={i ? undefined : { gridColumnStart: offset + 1 }}
          aria-pressed={day === context.day} aria-label={number + '月' + Number(day) + '日 · ' + count + ' 场'}
          onClick={() => changeDay(day === context.day ? undefined : day)}>
          {Number(day)}{count > 0 && <i aria-hidden="true" />}
        </button>;
      })}
    </div>
  </header>;
}

interface ToolProps {
  count?: string;
  context: ListContext;
  update: (value: Partial<Pick<ListContext, 'search' | 'sort' | 'filter'>>) => void;
  candidates: Ticket[];
  selecting: boolean;
  toggleSelection: () => void;
  hasResults: boolean;
  busy: boolean;
  retry: () => void;
  refreshing: boolean;
  listView: boolean;
  setListView: (value: boolean) => void;
}

export function JournalTools({ count, context, candidates, update, selecting, toggleSelection, hasResults, busy,
  retry, refreshing, listView, setListView }: ToolProps) {
  const search = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDetailsElement>(null);
  const active = filters.find(f => f.value === context.filter);
  useEffect(() => {
    const shortcuts = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || document.querySelector('[role="dialog"]')) return;
      if (event.key === 'Escape' && menu.current?.open) {
        event.preventDefault();
        menu.current.open = false;
        menu.current.querySelector('summary')?.focus();
        return;
      }
      if ((event.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable]')) return;
      if (event.key === '/' || (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault(); search.current?.focus(); search.current?.select();
      }
    };
    const dismiss = (event: Event) => {
      if (menu.current?.open && !menu.current.contains(event.target as Node)) menu.current.open = false;
    };
    window.addEventListener('keydown', shortcuts);
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      window.removeEventListener('keydown', shortcuts);
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, []);
  const pick = (value?: TicketFilter) => {
    update({ filter: value });
    if (menu.current) {
      menu.current.open = false;
      menu.current.querySelector('summary')?.focus();
    }
  };
  return <div className="collection-tools">
    {count && <div className="collection-title"><h2>电影</h2>
      <span className="collection-count" role="status" data-searching={!!context.search.trim() || !!context.filter || !!context.day || undefined}>{count}</span>
    </div>}
    <label className="collection-search">
      <MagnifyingGlass size={19} />
      <span className="visually-hidden">搜索片名或影院</span>
      <input ref={search} type="search" value={context.search} onChange={event => update({ search: event.target.value })}
        placeholder="搜索片名、影院或拼音" aria-keyshortcuts="/ Control+k Meta+k" />
      {!context.search && <kbd aria-hidden="true">/</kbd>}
    </label>
    <div className="tool-strip">
      <label className="collection-sort">
        <span className="visually-hidden">电影票排序</span>
        <select value={context.sort} onChange={event => update({
          sort: event.target.value === 'showtime' ? 'showtime' : event.target.value === 'oldest' ? 'oldest' : 'recent',
        })}>
          <option value="recent">最近添加</option><option value="oldest">最早添加</option><option value="showtime">最近观影</option>
        </select>
        <CaretDown size={14} aria-hidden="true" />
      </label>
      <details className="filter-menu" ref={menu}>
        <summary title="筛选电影票" aria-label={active ? '筛选 · ' + active.label : '筛选电影票'} data-active={!!active}>
          <FadersHorizontal size={20} /><span>{active?.label ?? '筛选'}</span>
        </summary>
        <div className="filter-options">
          <button onClick={() => pick()} aria-pressed={!active}><TicketIcon />全部电影<small>{candidates.length}</small></button>
          {filters.map(({ value, label, matches }) => <button key={value} onClick={() => pick(value)} aria-pressed={value === context.filter}>
            {value === 'notes' ? <NotePencil /> : value === 'originals' ? <FilmSlate /> : <Check />}
            {label}<small>{candidates.filter(matches).length}</small>
          </button>)}
        </div>
      </details>
      <button className="icon-button refresh" aria-label="刷新票夹" title="刷新票夹" onClick={retry}
        aria-busy={refreshing} disabled={busy || refreshing}><ArrowClockwise size={19} /></button>
      <div className="view-switch" role="group" aria-label="票夹布局">
        <button className="icon-button" title="海报视图" aria-label="海报视图" aria-pressed={!listView}
          onClick={() => setListView(false)}><SquaresFour size={20} weight="fill" /></button>
        <button className="icon-button" title="列表视图" aria-label="列表视图" aria-pressed={listView}
          onClick={() => setListView(true)}><ListBullets size={21} weight="bold" /></button>
      </div>
      {hasResults && <button className="select-mode" aria-pressed={selecting} disabled={busy} onClick={toggleSelection}>
        <SelectionAll size={19} />{selecting ? '取消' : '选择'}
      </button>}
    </div>
  </div>;
}
