import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, ArrowClockwise, CaretDown, FilmSlate, Devices, Plus, SignOut, Trash, PencilSimple, MagnifyingGlass, UserCircle } from '@phosphor-icons/react';
import { Brand } from './AuthGate';
import { errorMessage, mutate, signOut, type SignedInSession } from './api';
import { navigate, useLocationPath } from './navigation';
import { parseRoute, listContext, listPath, detailPath, editPath, type ListContext } from './app/routes';
import Link from './app/Link';
import { useAccountWorkspace } from './app/useAccountWorkspace';
import WebDialog from './WebDialog';
import TicketEditor, { fieldLabels } from './features/tickets/TicketEditor';
import TicketImage from './features/tickets/TicketImage';
import { CoverContext, selectCover, useCoverPreference } from './features/tickets/coverPreference';
import TicketGrid from './features/tickets/TicketGrid';
import TicketCard from './features/tickets/TicketCard';
import MinePage, { MonthCards } from './features/tickets/MinePage';
import { monthLabel, orderedTickets, ticketCollections } from './features/tickets/collections';
import { fieldNames, type Ticket } from './data';
import { MediaProvider, CacheStatus } from './MediaProvider';
import ProcessingStatus from './features/tickets/ProcessingStatus';
import PosterAttribution from './features/tickets/PosterAttribution';
import DeviceStatus from './features/tickets/DeviceStatus';
import AccountMethods from './features/AccountMethods';
import { sourceLabels } from './features/tickets/processing';

const mobileNavigation = window.matchMedia('(max-width: 760px)');
function subscribeToNavigationLayout(onChange: () => void) {
  mobileNavigation.addEventListener('change', onChange);
  return () => mobileNavigation.removeEventListener('change', onChange);
}

export default function Prototype({ session }: { session: SignedInSession }) {
  const path = useLocationPath();
  const route = parseRoute(path);
  const { data, ready, busy, capabilities, storageError, syncError, runMutation, runReconciliation, rebuilding, connected, eventPort, retry } = useAccountWorkspace(session);
  const coverSetting = useCoverPreference();
  const coverPreference = coverSetting.preference;
  const collection = ticketCollections(data.tickets), tickets = collection.tickets;
  const item = 'id' in route ? tickets.find(ticket => ticket.id === route.id) : undefined;
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState('');
  const [confirmGuestLogout, setConfirmGuestLogout] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const listContexts = useRef(new Map<string, ListContext>());
  const source = 'from' in route ? route.from : '/tickets';
  const sourceRoute = parseRoute(source);
  const parentRoute = 'from' in route ? sourceRoute : route;
  const mobile = useSyncExternalStore(subscribeToNavigationLayout, () => mobileNavigation.matches);
  const devicesPage = route.type === 'devices';
  const mineActive = ['mine', 'months', 'month'].includes(parentRoute.type) || (mobile && devicesPage);
  const devicesActive = devicesPage && !mobile;
  const ticketsActive = !mineActive && !devicesPage && route.type !== 'new';
  const title = item?.fields.title || (route.type === 'devices' ? '账户与设备' : route.type === 'mine' ? '我的' : route.type === 'months' ? '全部月份' : route.type === 'month' ? monthLabel(route.month) : '电影');
  const deleteOperation = useRef({ id: '', operationId: '' });
  const alive = useRef(true);
  const heading = useRef<HTMLDivElement>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { setDeleting(false); setActionError(''); window.scrollTo(0, 0); heading.current?.focus({ preventScroll: true }); }, [path]);
  useEffect(() => { document.title = `${title} · keepsite`; }, [title]);
  const logout = async () => { setLogoutBusy(true); try { await signOut(window.location.origin); } catch (error) { if (alive.current) { setActionError(errorMessage(error)); setLogoutBusy(false); } } };
  const requestLogout = () => {
    if (session.user.guestExpiresAt) setConfirmGuestLogout(true);
    else void logout();
  };
  const remove = () => {
    if (!item) return;
    if (deleteOperation.current.id !== item.id) deleteOperation.current = { id: item.id, operationId: crypto.randomUUID() };
    void runMutation(() => mutate(`/api/tickets/${encodeURIComponent(item.id)}`, 'DELETE', { operationId: deleteOperation.current.operationId }), {
      onStart: () => setActionError(''), onError: error => setActionError(errorMessage(error)),
      onSuccess: () => { setDeleting(false); navigate(source); },
    });
  };
  const sourceName = sourceRoute.type === 'month' ? monthLabel(sourceRoute.month) : sourceRoute.type === 'mine' ? '我的' : sourceRoute.type === 'months' ? '全部月份' : '票夹';
  const back = <Link to={source} className="back-link"><ArrowLeft size={18} />返回{sourceName}</Link>;
  let content;
  if (route.type === 'tickets' || route.type === 'month') {
    const canonicalPath = route.type === 'month' ? `/months/${route.month}` : '/tickets';
    const queryStart = path.indexOf('?');
    const context = listContext(canonicalPath + (queryStart < 0 ? '' : path.slice(queryStart)))!;
    const query = new URLSearchParams(path.split('?')[1] ?? '');
    const initial = query.has('search') || query.has('sort') ? context : listContexts.current.get(context.path) ?? context;
    const monthTickets = route.type === 'month' ? collection.months.find(group => group.month === route.month)?.tickets ?? [] : tickets;
    content = <LibraryView key={path} tickets={monthTickets} month={route.type === 'month' ? route.month : undefined} initial={initial} remember={value => listContexts.current.set(value.path, value)} busy={busy} retry={retry} />;
  } else if (route.type === 'mine') content = <MinePage user={session.user} collection={collection} logoutBusy={logoutBusy} onLogout={requestLogout} />;
  else if (route.type === 'months') content = <section className="months-page"><Link to="/mine" className="back-link"><ArrowLeft size={18} />返回我的</Link><header className="page-heading"><h1>全部月份</h1><p>{collection.months.length} 个观影月份</p></header>{collection.months.length ? <MonthCards months={collection.months} /> : <div className="empty-state"><h2>还没有观影月份</h2><Link to="/tickets" className="text-link">查看票夹</Link></div>}</section>;
  else if (route.type === 'new' || route.type === 'edit') content = <>{back}<TicketEditor key={path.split('?')[0]} item={item} editId={route.type === 'edit' ? route.id : undefined} busy={busy} runMutation={runMutation} runReconciliation={runReconciliation} processingEnabled={!!capabilities?.processing} processingUnavailableReason={capabilities?.processingUnavailableReason ?? null} cancelTo={route.type === 'edit' ? detailPath(route.id, source) : '/tickets'} onSaved={id => navigate(detailPath(id, source))} /></>;
  else if (route.type === 'detail' && item) content = <>{back}<div className="detail-layout"><div><TicketImage media={selectCover(item, coverPreference)} fallback={coverPreference === 'poster' && item.media.poster ? item.media.original : undefined} title={item.fields.title} />{coverPreference === 'poster' && item.media.poster && <PosterAttribution source={item.media.poster.source} />}{coverPreference === 'poster' && item.media.poster && <details className="original-photo"><summary>查看原票照片</summary><TicketImage media={item.media.original} title="原票照片" /></details>}</div>
    <section className="detail-information"><span className="eyebrow">MOVIE TICKET</span><h1>{item.fields.title || '待补充片名'}</h1><dl className="ticket-facts">{fieldNames.map(key => <div key={key}><dt>{fieldLabels[key]}</dt><dd>{item.fields[key].replace('T', ' ') || '未填写'}<small>{sourceLabels[item.fieldSources[key]]}</small></dd></div>)}</dl>
    <div className="status-panel"><h2>保存状态</h2><p>{item.media.original.cloudStatus === 'saved' ? '原票已保存到云端' : '原票已保存到当前服务器，尚未云存'}</p><p>{item.media.poster ? item.media.poster.cloudStatus === 'saved' ? '海报已保存到云端' : '海报尚未云存' : '暂无海报，正在显示原票'}</p><p>本机可用情况以图片下方的校验与缓存状态为准。</p></div>
    <ProcessingStatus key={item.id} ticket={item} capabilities={capabilities} busy={busy} runMutation={runMutation} runReconciliation={runReconciliation} />
    <div className="action-row"><Link to={editPath(item.id, source)} className="primary-button" disabled={busy}><PencilSimple size={18} />编辑电影票</Link><button className="secondary-button" disabled={busy} onClick={() => setDeleting(true)}><Trash size={18} />删除电影票</button></div></section></div></>;
  else if (route.type === 'devices') content = <><header className="page-heading"><div><span className="eyebrow">ACCOUNT & DEVICES</span><h1>账户与设备</h1><p>区分云端保存、处理进度与这台设备上的可用情况。</p></div></header><div className="device-panels">
    <section className="status-panel cover-controls"><h2>封面显示</h2><p>同一账号的 Web 与 Android 共用此设置。</p><label>封面偏好 <select aria-label="封面偏好" value={coverSetting.preference ?? ''} disabled={coverSetting.saving || coverSetting.preference === null} onChange={event => void coverSetting.save(event.target.value === 'original' ? 'original' : 'poster')}><option value="" disabled>正在读取设置</option><option value="poster">展示电影海报</option><option value="original">仅展示原票照片</option></select></label>{coverSetting.error && <p role="alert">{coverSetting.error} <button className="text-button" onClick={() => void coverSetting.refresh()}>重试</button></p>}</section>
    <AccountMethods guest={Boolean(session.user.guestExpiresAt)} emailEnabled={session.providers.email} googleEnabled={session.providers.google} />
    <section className="status-panel"><h2>云端保存</h2><p>{capabilities?.cloudStorage ? '已配置私有云存储；请以每张电影票的保存状态为准。' : '当前服务器未配置云存储。当前保存不具备云端恢复保障。'}</p><p>上传完成并确认电影票记录后，才会更新保存状态。</p><p>自动识别：{capabilities?.processing ? '配置已就绪' : '配置未就绪'}</p>{!capabilities?.processing && capabilities?.processingUnavailableReason && <p>{capabilities.processingUnavailableReason}</p>}</section><section className="status-panel"><CacheStatus /></section><section className="status-panel device-peer-panel"><DeviceStatus /><p>{connected ? '状态提示已连接，变化通过增量同步更新。' : '状态连接恢复中，正在通过增量请求核对。'}</p></section><section className="status-panel tmdb-credits"><h2>关于海报数据</h2><a href="https://www.themoviedb.org/" target="_blank" rel="noopener noreferrer"><img src="/tmdb-logo.svg" alt="TMDB" width="190" height="82" /></a><p>This product uses the TMDB API but is not endorsed or certified by TMDB.</p></section></div></>;
  else content = <>{back}<div className="empty-state"><h1>电影票或页面不存在</h1><p>记录可能已被删除，请返回票夹查看。</p></div></>;
  return <CoverContext.Provider value={coverPreference}><MediaProvider accountId={session.user.id} ready={ready} tickets={data.tickets} eventPort={eventPort} deviceSync={!!capabilities?.deviceSync}><div className="keepsite-shell" data-authenticated="true" data-user-id={session.user.id}><a className="skip-link" href="#main-content">跳到主要内容</a>
    <header className="app-header"><Link to="/tickets" className="desktop-brand"><Brand /></Link>
      <nav aria-label="主导航">
        <Link to="/tickets" current={ticketsActive}><FilmSlate size={24} weight={ticketsActive ? 'fill' : 'regular'} />票夹</Link>
        <Link to="/tickets/new" className="mobile-upload" current={route.type === 'new'}><Plus size={26} /><span className="visually-hidden">录入电影票</span></Link>
        <Link to="/mine" current={mineActive}><UserCircle size={24} weight={mineActive ? 'fill' : 'regular'} />我的</Link>
        <Link to="/devices" className="desktop-devices" current={devicesActive}><Devices size={24} weight={devicesActive ? 'fill' : 'regular'} />账户与设备</Link>
      </nav>
      <div className="account-actions"><span>{session.user.email}</span><button className="icon-button" aria-label="退出登录" disabled={logoutBusy} onClick={requestLogout}><SignOut size={22} /></button></div></header>
    <main className="workspace" id="main-content" aria-busy={busy}><div ref={heading} tabIndex={-1} className="page-focus-anchor" />
      {session.user.guestExpiresAt && <p className="status-note">游客票夹将于 {new Date(session.user.guestExpiresAt).toLocaleString()} 到期。
        <Link to="/devices">绑定邮箱或 Google 保留电影票</Link>。绑定后请重新登录。</p>}
      {(storageError || syncError) && <div className="form-error" role="alert">{storageError || syncError}<button className="text-button" onClick={retry} disabled={busy}>重试</button></div>}
      {actionError && !deleting && <p className="form-error" role="alert">{actionError}</p>}
      {rebuilding && ready && <p className="status-note" role="status">正在重新校准票夹，当前页面和草稿仍保留。</p>}
      {coverSetting.preference === null && coverSetting.error && !devicesPage && <p className="form-error" role="alert">封面设置读取失败：{coverSetting.error} <button className="text-button" onClick={() => void coverSetting.refresh()}>重试封面设置</button></p>}
      {ready ? content : <p role="status">正在读取票夹…</p>}
    </main>
    <WebDialog title="退出游客票夹？" open={confirmGuestLogout} onOpenChange={value => { if (!logoutBusy) setConfirmGuestLogout(value); }}>
      <p>退出后无法找回未绑定的票夹。你可以取消退出，先在账户页绑定邮箱或 Google。</p>
      {actionError && <p className="form-error" role="alert">{actionError}</p>}
      <div className="action-row">
        <button className="secondary-button" disabled={logoutBusy} onClick={() => setConfirmGuestLogout(false)}>取消退出</button>
        <button className="danger-button" disabled={logoutBusy} onClick={() => void logout()}>确认退出游客票夹</button>
      </div>
    </WebDialog>
    <WebDialog title="删除这张电影票？" open={deleting} onOpenChange={value => { if (!busy) setDeleting(value); }}><p>删除后将撤销后续读取权限。云端对象按保留策略处理。</p>{actionError && <p className="form-error" role="alert">{actionError}</p>}<div className="action-row"><button className="danger-button" disabled={busy} onClick={remove}>{busy ? '正在删除…' : '确认删除'}</button><button className="secondary-button" disabled={busy} onClick={() => setDeleting(false)}>取消</button></div></WebDialog>
  </div></MediaProvider></CoverContext.Provider>;
}


function LibraryView({ tickets, month, initial, remember, busy, retry }: {
  tickets: Ticket[]; month?: string; initial: ListContext; remember: (context: ListContext) => void; busy: boolean; retry: () => void;
}) {
  const [context, setContext] = useState(initial);
  useEffect(() => { remember(context); }, [context, remember]);
  const update = (change: Partial<Pick<ListContext, 'search' | 'sort'>>) => {
    const next = { ...context, ...change }; setContext(next); remember(next);
  };
  const matching = orderedTickets(tickets.filter(ticket => `${ticket.fields.title} ${ticket.fields.cinema}`.toLocaleLowerCase().includes(context.search.trim().toLocaleLowerCase())), context.sort);
  return <>{month && <Link to="/mine" className="back-link"><ArrowLeft size={18} />返回我的</Link>}<header className="page-heading collection-heading"><div className="collection-title"><div><span className="eyebrow">FILM JOURNAL</span><h1>{month ? monthLabel(month) : '电影'}</h1><p>留住每一次走进电影院的时刻。</p></div><span className="collection-count" aria-label={`${tickets.length} 张电影票`}>{tickets.length} 张</span></div><Link to="/tickets/new" className="primary-button collection-upload"><Plus size={20} />录入电影票</Link></header>
    <div className="collection-tools"><label className="collection-sort"><span className="visually-hidden">电影票排序</span><select value={context.sort} onChange={event => update({ sort: event.target.value === 'oldest' ? 'oldest' : 'recent' })}><option value="recent">最近添加</option><option value="oldest">最早添加</option></select><CaretDown size={15} aria-hidden="true" /></label><button className="icon-button" aria-label="刷新票夹" onClick={retry} disabled={busy}><ArrowClockwise size={19} /></button></div>
    <label className="collection-search"><MagnifyingGlass size={22} /><span className="visually-hidden">搜索片名或影院</span><input type="search" value={context.search} onChange={event => update({ search: event.target.value })} placeholder="搜索片名或影院" /></label>
    {matching.length ? <TicketGrid>{matching.map(ticket => <TicketCard key={ticket.id} ticket={ticket} to={detailPath(ticket.id, listPath(context))} onOpen={() => navigate(listPath(context), true)} />)}</TicketGrid> : tickets.length ? <div className="empty-state" role="status"><h2>没有找到匹配的电影票</h2><p>试试其他片名或影院。</p><button className="secondary-button" onClick={() => update({ search: '' })}>清除搜索</button></div> : month ? <div className="empty-state" role="status"><h2>这个月份没有电影票</h2><Link to="/months" className="text-link">查看全部月份</Link></div> : <div className="empty-state"><FilmSlate size={48} weight="light" /><h2>你的第一张电影票</h2><p>录入一张原票照片，开始整理自己的观影记录。</p><Link to="/tickets/new" className="primary-button">录入第一张电影票</Link></div>}</>;
}
