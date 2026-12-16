import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, Clock } from '@phosphor-icons/react';
import AppHeader from './app/Cinema';
import { ApiError, errorMessage, mutate, signOut, type SignedInSession } from './api';
import { navigate, useLocationPath } from './navigation';
import { parseRoute, listContext, detailPath, type ListContext } from './app/routes';
import Link from './app/Link';
import { useAccountWorkspace } from './app/useAccountWorkspace';
import WebDialog from './WebDialog';
import { DraftGuard, requestLeave, type Request as LeaveRequest } from './app/DraftGuard';
import TicketEditor, { type DraftCopy } from './features/tickets/TicketEditor';
import TicketDetails from './features/tickets/TicketDetails';
import DevicesPage from './features/tickets/DevicesPage';
import { CoverContext, useCoverPreference } from './features/tickets/coverPreference';
import LibraryView from './features/tickets/LibraryView';
import LibraryGuide, { useLibraryGuide } from './features/tickets/LibraryGuide';
import type { GridAnchor } from './features/tickets/TicketGrid';
import MinePage, { MonthsPage } from './features/tickets/MinePage';
import { monthLabel, ticketCollections } from './features/tickets/collections';
import { MediaProvider } from './MediaProvider';
import { BackgroundPicker, PosterBackdrop, posterArt, useBackdropPreference } from './features/tickets/Backdrop';
import type { Ticket } from './data';
import './prototype.css';
import './library.css';
import './account.css';
import './ticket.css';

const mobileNavigation = window.matchMedia('(max-width: 760px)');
function subscribeToNavigationLayout(onChange: () => void) {
  mobileNavigation.addEventListener('change', onChange);
  return () => mobileNavigation.removeEventListener('change', onChange);
}

export default function Prototype({ session }: { session: SignedInSession }) {
  const path = useLocationPath();
  const route = parseRoute(path);
  const guard = useRef<LeaveRequest | null>(null);
  const [copy, setCopy] = useState<DraftCopy & { key: string }>();
  useEffect(() => { if (route.type !== 'new') setCopy(undefined); }, [route.type]);
  const { data, ready, busy, capabilities, storageError, syncError, runMutation, runReconciliation, rebuilding, connected, eventPort, retry, feedback, refreshing, lastSync } = useAccountWorkspace(session);
  const coverSetting = useCoverPreference();
  const guide = useLibraryGuide(session.user.id);
  const coverPreference = coverSetting.preference;
  const collection = ticketCollections(data.tickets), tickets = collection.tickets;
  const item = 'id' in route ? tickets.find(ticket => ticket.id === route.id) : undefined;
  const background = useBackdropPreference(session.user.id, tickets);
  const artwork = route.type === 'tickets' && coverPreference !== null ? posterArt(background.pinned)
    : route.type === 'detail' && background.follow && coverPreference === 'poster' ? posterArt(item) : undefined;
  const [deleting, setDeleting] = useState<{ targets: Ticket[]; operationId: string; onDeleted?: () => void }>();
  const versions = deleting && new Map(tickets.map(ticket => [ticket.id, ticket.version]));
  const deletionChanged = deleting && versions && deleting.targets.some(ticket => versions.get(ticket.id) !== ticket.version);
  const [actionError, setActionError] = useState('');
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [confirmGuestLogout, setConfirmGuestLogout] = useState(false);
  const guestExpiry = session.user.guestExpiresAt;
  const [listView, setListView] = useState(false);
  const anchor = useRef<GridAnchor | undefined>(undefined);
  const [receipt, setReceipt] = useState('');
  useEffect(() => {
    if (!receipt) return;
    const timer = window.setTimeout(() => setReceipt(''), 3000);
    return () => window.clearTimeout(timer);
  }, [receipt]);
  const listContexts = useRef(new Map<string, ListContext>());
  const source = 'from' in route ? route.from : '/tickets';
  const sourceRoute = parseRoute(source);
  const parentRoute = 'from' in route ? sourceRoute : route;
  const mobile = useSyncExternalStore(subscribeToNavigationLayout, () => mobileNavigation.matches);
  const devicesPage = route.type === 'devices';
  const monthActive = parentRoute.type === 'months' || parentRoute.type === 'month';
  const active = devicesPage ? (mobile ? 'mine' : 'devices') : monthActive ? (mobile ? 'mine' : 'months')
    : parentRoute.type === 'mine' ? 'mine' : route.type === 'new' ? 'new' : 'tickets';
  const title = item?.fields.title || (route.type === 'devices' ? '账户与设备' : route.type === 'mine' ? '我的' : route.type === 'months' ? '全部月份' : route.type === 'month' ? monthLabel(route.month) : '电影');
  const alive = useRef(true);
  const heading = useRef<HTMLDivElement>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useLayoutEffect(() => { setDeleting(undefined); setActionError('');
    if (anchor.current?.path === path) return;
    window.scrollTo(0, 0); heading.current?.focus({ preventScroll: true }); }, [path]);
  useEffect(() => { document.title = `${title} · keepsite`; }, [title]);
  const logout = async () => {
    setLogoutBusy(true);
    setActionError('');
    try { await signOut(window.location.origin); }
    catch (error) {
      if (alive.current) { setActionError(errorMessage(error)); setLogoutBusy(false); }
    }
  };
  const requestLogout = () => requestLeave(guard, () => {
    if (guestExpiry) {
      setActionError('');
      setConfirmGuestLogout(true);
    } else void logout();
  }, true);
  const askDelete = (targets: Ticket[], onDeleted?: () => void) => {
    if (!targets.length || busy) return;
    setActionError('');
    setDeleting({ targets, operationId: crypto.randomUUID(), onDeleted });
  };
  const cancelDelete = () => {
    if (!busy) { setDeleting(undefined); setActionError(''); }
  };
  const remove = () => {
    if (!deleting || busy || deletionChanged) return;
    const { targets, operationId, onDeleted } = deleting;
    const single = targets.length === 1 ? targets[0] : null;
    void runMutation(() => single
      ? mutate('/api/tickets/' + encodeURIComponent(single.id), 'DELETE', { operationId, expectedVersion: single.version })
      : mutate('/api/tickets/batch-delete', 'POST', {
        operationId, ticketIds: targets.map(t => t.id), expectedVersions: Object.fromEntries(targets.map(t => [t.id, t.version])),
      }), {
      onStart: () => setActionError(''),
      onError: error => {
        setActionError(errorMessage(error));
        if (error instanceof ApiError && error.status === 412) void retry();
      },
      onCancel: () => setActionError('删除结果待确认，请刷新票夹核对。'),
      onSuccess: () => {
        setDeleting(undefined);
        setReceipt(single ? '已删除《' + (single.fields.title || '电影票') + '》' : '已删除 ' + targets.length + ' 张电影票');
        if (window.location.pathname + window.location.search !== path) return;
        onDeleted?.();
        if (route.type === 'detail') navigate(source);
      },
    });
  };
  const sourceName = sourceRoute.type === 'month' ? monthLabel(sourceRoute.month) : sourceRoute.type === 'mine' ? '我的' : sourceRoute.type === 'months' ? '全部月份' : '票夹';
  const back = <Link to={source} className="back-link"><ArrowLeft size={18} />返回{sourceName}</Link>;
  const guestNotice = guestExpiry && <aside className="guest-reminder" aria-label="游客票夹有效期">
    <span><Clock size={16} aria-hidden="true" /><span className="expiry-label">游客票夹将于</span><span className="guest-short">游客</span>
      <time dateTime={new Date(guestExpiry).toISOString()}>{new Date(guestExpiry).toLocaleString('zh-CN', {
        month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
      })} 到期</time>
    </span>
    {!devicesPage && <Link to="/devices">
      <span className="guest-long">{session.providers.google ? '绑定邮箱或 Google 保留电影票' : '绑定邮箱保留电影票'}</span>
      <span className="guest-short">绑定以保留</span>
    </Link>}
  </aside>;
  let content;
  if (route.type === 'tickets' || route.type === 'month') {
    const canonicalPath = route.type === 'month' ? `/months/${route.month}` : '/tickets';
    const queryStart = path.indexOf('?');
    const context = listContext(canonicalPath + (queryStart < 0 ? '' : path.slice(queryStart)))!;
    const query = new URLSearchParams(path.split('?')[1] ?? '');
    const initial = query.has('search') || query.has('sort') || query.has('filter') || query.has('day') ? context : { ...listContexts.current.get(context.path) ?? context, allMonths: context.allMonths };
    const monthTickets = route.type === 'month' ? collection.months.find(group => group.month === route.month)?.tickets ?? [] : tickets;
    content = <LibraryView key={path} listView={listView} setListView={setListView} anchor={anchor} refreshing={refreshing}
      onDelete={askDelete} guestNotice={guestNotice}
      backgroundControl={<BackgroundPicker tickets={tickets} preference={background} />}
      guide={route.type === 'tickets' && <LibraryGuide guide={guide} setting={coverSetting} guest={!!guestExpiry} />}
      tickets={monthTickets} month={route.type === 'month' ? route.month : undefined} initial={initial}
      remember={value => listContexts.current.set(value.path, value)} busy={busy} retry={retry} />;
  } else if (route.type === 'mine') content = <MinePage user={session.user} collection={collection} logoutBusy={logoutBusy}
    onLogout={requestLogout} onGuide={() => guide.setStep(0)} />;
  else if (route.type === 'months') content = <MonthsPage months={collection.months} />;
  else if (route.type === 'new' || route.type === 'edit') content = <>{back}
    <TicketEditor key={route.type === 'new' && copy ? copy.key : path.split('?')[0]}
      copy={route.type === 'new' ? copy : undefined}
      onCopy={draft => { setCopy({ ...draft, key: crypto.randomUUID() }); navigate('/tickets/new', true); }}
      tickets={tickets} editId={route.type === 'edit' ? route.id : undefined} busy={busy}
      runMutation={runMutation} runReconciliation={runReconciliation}
      processingEnabled={!!capabilities?.processing} processingUnavailableReason={capabilities?.processingUnavailableReason ?? null}
      cancelTo={route.type === 'edit' ? detailPath(route.id, source) : '/tickets'}
      onSaved={id => { setReceipt('电影票已保存'); navigate(detailPath(id, source)); }} />
  </>;
  else if (route.type === 'detail') content = <>{back}
    <TicketDetails key={route.id} ticket={item} source={source} onDelete={() => { if (item) requestLeave(guard, () => askDelete([item])); }}
      pinned={background.pinned?.id === route.id}
      onPin={posterArt(item) ? () => {
        const remove = background.pinned?.id === route.id;
        background.change({ ticketId: remove ? null : route.id });
        setReceipt(remove ? '已恢复纯色背景' : '已选择这张海报，返回票夹查看');
      } : undefined}
      capabilities={capabilities} busy={busy} runMutation={runMutation} runReconciliation={runReconciliation} />
  </>;
  else if (devicesPage) content = <DevicesPage providers={session.providers} guest={!!guestExpiry} coverSetting={coverSetting}
    capabilities={capabilities} lastSync={lastSync} connected={connected} />;
  else content = <>{back}<div className="empty-state"><h1>电影票或页面不存在</h1><p>记录可能已被删除，请返回票夹查看。</p></div></>;
  return <DraftGuard.Provider value={guard}><CoverContext.Provider value={coverPreference}><MediaProvider accountId={session.user.id} ready={ready} tickets={data.tickets} eventPort={eventPort} deviceSync={!!capabilities?.deviceSync}><div className="keepsite-shell" data-page={route.type} data-authenticated="true" data-user-id={session.user.id}><a className="skip-link" href="#main-content" onClick={event => {
      event.preventDefault();
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView();
    }}>跳到主要内容</a>
    <AppHeader session={session} active={active} logout={requestLogout} logoutBusy={logoutBusy} />
    {ready && artwork && <PosterBackdrop key={route.type + artwork.sha256} media={artwork} detail={route.type === 'detail'}
      clear={() => background.change({ ticketId: null })} />}
    <main className="workspace" data-page={route.type} id="main-content" aria-busy={busy}><div ref={heading} tabIndex={-1} className="page-focus-anchor" />
      {(route.type === 'devices' || route.type === 'mine') && guestNotice}
      {background.temporary && (route.type === 'tickets' || route.type === 'detail') &&
        <p role="status" className="field-hint">浏览器存储不可用，背景设置仅本次有效。</p>}
      {(storageError || syncError) && <div className="form-error" role="alert">{storageError || syncError}<button className="text-button" onClick={retry} disabled={busy}>重试</button></div>}
      {actionError && !deleting && !confirmGuestLogout && <p className="form-error" role="alert">{actionError}</p>}
      {rebuilding && ready && <p className="status-note" role="status">正在重新校准票夹，当前页面和草稿仍保留。</p>}
      {coverSetting.preference === null && coverSetting.error && !devicesPage && <p className="form-error" role="alert">封面设置读取失败：{coverSetting.error} <button className="text-button" onClick={() => void coverSetting.refresh()}>重试封面设置</button></p>}
      {coverSetting.retryValue && !devicesPage && (route.type !== 'tickets' || guide.step !== 1) &&
        <p className="form-error" role="alert">{coverSetting.error || '封面设置尚未保存。'}
          <button className="text-button" disabled={coverSetting.saving} onClick={() => {
            if (coverSetting.retryValue) void coverSetting.save(coverSetting.retryValue);
          }}>重试保存封面</button>
        </p>}
      {(receipt || feedback || refreshing || coverSetting.notice) && <p className="brief-feedback" role="status">
        {receipt ? receipt : refreshing ? '正在刷新票夹…' : feedback || coverSetting.notice}
      </p>}
      {ready ? content : <p role="status">正在读取票夹…</p>}
    </main>
    {deleting && <WebDialog title={deleting.targets.length === 1 ? '删除这张电影票？' : '删除选中的 ' + deleting.targets.length + ' 张电影票？'}
      open onOpenChange={value => { if (!value) cancelDelete(); }}>
      <ul className="delete-targets">{deleting.targets.map(({ id, fields }) =>
        <li key={id}>《{fields.title || '待补充片名'}》{fields.showtime.replace('T', ' ')} {fields.cinema}</li>)}</ul>
      <p>同一账号的其他设备也会移除所选电影票和备注。此操作无法撤销。</p>
      {deletionChanged && !busy && <p className="form-error" role="alert">电影票已更新或移除，请取消后重新核对。</p>}
      {actionError && <p className="form-error" role="alert">{actionError}</p>}
      <div className="action-row">
        <button className="secondary-button" disabled={busy} onClick={cancelDelete}>取消</button>
        <button className="danger-button" disabled={busy || deletionChanged} onClick={remove}>{busy ? '正在删除…' : '确认删除'}</button>
      </div>
    </WebDialog>}
    <WebDialog title="退出游客票夹？" open={confirmGuestLogout} onOpenChange={open => {
      if (!logoutBusy) { setConfirmGuestLogout(open); setActionError(''); }
    }}>
      <p>退出后无法找回未绑定的票夹。想保留电影票，请先在「账户与设备」绑定登录方式。</p>
      {actionError && <p className="form-error" role="alert">{actionError}</p>}
      <div className="action-row">
        <button className="secondary-button" disabled={logoutBusy} onClick={() => {
          setConfirmGuestLogout(false); setActionError('');
        }}>取消退出</button>
        <button className="danger-button" disabled={logoutBusy} onClick={() => void logout()}>
          {logoutBusy ? '正在退出…' : '确认退出游客票夹'}
        </button>
      </div>
    </WebDialog>
  </div></MediaProvider></CoverContext.Provider></DraftGuard.Provider>;
}
