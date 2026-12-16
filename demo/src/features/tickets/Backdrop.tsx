import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { CheckCircle, ImageSquare, MagnifyingGlass, Prohibit } from '@phosphor-icons/react';
import type { MediaRef, Ticket } from '../../data';
import { useMedia } from '../../MediaProvider';
import WebDialog from '../../WebDialog';
import { matchesTicketSearch } from './search';
import { paintAtmosphere, type Swatch } from './posterPalette';
import TicketImage from './TicketImage';
import './backdrop.css';

declare const __KEEPSITE_SAMPLE_COVERS__: string[];
const sampleCovers = new Set(__KEEPSITE_SAMPLE_COVERS__);

export function posterArt(ticket?: Ticket) {
  if (!ticket) return undefined;
  const { poster, original } = ticket.media;
  return poster ?? (sampleCovers.has(original.sha256) ? original : undefined);
}

interface Preference { ticketId: string | null; follow: boolean }
function readPreference(key: string): Preference {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) || 'null');
    if (value && typeof value === 'object' && 'ticketId' in value && 'follow' in value
      && (typeof value.ticketId === 'string' || value.ticketId === null) && typeof value.follow === 'boolean') {
      return { ticketId: value.ticketId, follow: value.follow };
    }
  } catch { /* The default is always neutral. */ }
  return { ticketId: null, follow: true };
}

export function useBackdropPreference(accountId: string, tickets: Ticket[]) {
  const key = 'keepsite.backdrop.v1.' + accountId;
  const [choice, setChoice] = useState(() => readPreference(key));
  const [temporary, setTemporary] = useState(false);
  // Another tab can publish its preference before its new ticket reaches our snapshot.
  // A missing or deleted cover renders as neutral without writing back stale state.
  const pinned = tickets.find(ticket => ticket.id === choice.ticketId && !!posterArt(ticket));
  const change = (patch: Partial<Preference>) => {
    const next = { ...choice, ...patch };
    setChoice(next);
    try { localStorage.setItem(key, JSON.stringify(next)); setTemporary(false); }
    catch { setTemporary(true); }
  };
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === key || event.key === null) {
        setChoice(readPreference(key));
        setTemporary(false);
      }
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key]);
  return { pinned, follow: choice.follow, change, temporary };
}
export type BackdropPreference = ReturnType<typeof useBackdropPreference>;

export function PosterBackdrop({ media, detail, clear }: { media: MediaRef; detail: boolean; clear: () => void }) {
  const { url, status, retry } = useMedia(media);
  const layer = useRef<HTMLCanvasElement>(null);
  const [painted, setPainted] = useState<{ url: string; colors: Swatch[] }>();
  useEffect(() => {
    if (!url || !layer.current) return;
    let current = true;
    const art = new Image();
    art.src = url;
    void art.decode().then(() => {
      if (!current || !layer.current) return;
      const colors = paintAtmosphere(layer.current, art);
      setPainted({ url, colors });
    }).catch(() => {
      // Missing/undecodable media must never block access to a ticket.
      if (current) setPainted({ url, colors: [] });
    });
    return () => { current = false; art.removeAttribute('src'); };
  }, [url]);

  const colors = painted?.url === url ? painted?.colors : undefined;
  const style: Record<string, string> = {};
  if (colors?.length) {
    for (let i = 0; i < 3; i++) {
      const swatch = colors[i % colors.length];
      style['--tone-' + i] = swatch.rgb;
      style['--spot-' + i] = swatch.x + '% ' + swatch.y + '%';
    }
    if (!detail) style['--cover'] = 'url("' + url + '")';
  }
  const failed = status === 'error' || colors?.length === 0;
  return <>
    <div aria-hidden="true" className="poster-backdrop" data-mode={detail ? 'detail' : 'library'}
      data-ready={!!colors?.length} style={style as CSSProperties}>
      <canvas ref={layer} width={72} height={88} />
    </div>
    {!detail && failed && <div className="backdrop-warning" role="status">
      背景海报暂不可用，已显示纯色。
      <button className="text-button" onClick={retry}>重试背景</button>
      <button className="text-button" onClick={clear}>取消背景</button>
    </div>}
  </>;
}

function Picker({ tickets, preference, close }: {
  tickets: Ticket[]; preference: BackdropPreference; close: () => void;
}) {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(18);
  const eligible = useMemo(() => tickets.filter(ticket => posterArt(ticket)
    && matchesTicketSearch(query, ticket.fields.title, ticket.fields.cinema)), [tickets, query]);
  const pick = (ticketId: string | null) => { preference.change({ ticketId }); close(); };
  const currentId = preference.pinned?.id;
  return <div className="backdrop-options">
    <p>为这个浏览器里的票夹选择一张海报。私人原票照片不会用作背景。</p>
    <label className="follow-color">
      <input type="checkbox" checked={preference.follow} onChange={() => preference.change({ follow: !preference.follow })} />
      详情页跟随海报配色
    </label>
    {preference.temporary && <p role="status">浏览器存储不可用，本次选择只在当前页面生效。</p>}
    <label className="backdrop-search">
      <MagnifyingGlass size={18} aria-hidden="true" />
      <input type="search" aria-label="搜索背景海报" value={query} placeholder="搜索片名或影院"
        onChange={event => { setQuery(event.target.value); setLimit(18); }} />
    </label>
    <div className="backdrop-grid">
      <button type="button" onClick={() => pick(null)} aria-pressed={!currentId}>
        <span className="neutral-swatch"><Prohibit size={25} /></span>
        <span>不使用背景</span>{!currentId && <CheckCircle weight="fill" />}
      </button>
      {eligible.slice(0, limit).map(ticket => {
        const title = ticket.fields.title || '待补充片名';
        return <button type="button" key={ticket.id} aria-label={'使用《' + title + '》'} title={title}
          aria-pressed={currentId === ticket.id} onClick={() => pick(ticket.id)}>
          <TicketImage media={posterArt(ticket)} retry={false} title={title} />
          <span>{title}</span>{currentId === ticket.id && <CheckCircle weight="fill" />}
        </button>;
      })}
    </div>
    {eligible.length === 0 && <p role="status">{query ? '没有匹配的海报。' : '有可用海报后，就可以在这里选择。'}</p>}
    {eligible.length > limit && <button className="text-button" onClick={() => setLimit(limit + 18)}>显示更多海报</button>}
  </div>;
}

export function BackgroundPicker({ tickets, preference }: { tickets: Ticket[]; preference: BackdropPreference }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); trigger.current?.focus({ preventScroll: true }); };
  return <>
    <button ref={trigger} className="icon-button backdrop-button" aria-label="票夹背景" aria-haspopup="dialog"
      title={preference.pinned ? '更换或取消背景 · ' + preference.pinned.fields.title : '选择票夹背景'}
      data-pinned={!!preference.pinned} onClick={() => setOpen(true)}>
      <ImageSquare size={21} /><span>背景</span>
    </button>
    <WebDialog title="票夹背景" open={open} onOpenChange={value => value ? setOpen(true) : close()}>
      {open && <Picker tickets={tickets} preference={preference} close={close} />}
    </WebDialog>
  </>;
}
