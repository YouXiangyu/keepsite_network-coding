import { ArrowLeft, ArrowUpRight, BookOpen, CaretRight, Devices, DownloadSimple, NotePencil, SignOut, Ticket as TicketIcon } from '@phosphor-icons/react';
import type { User } from '../../api';
import type { Ticket } from '../../data';
import Link from '../../app/Link';
import { detailPath } from '../../app/routes';
import TicketImage from './TicketImage';
import { useTicketCover } from './coverPreference';
import { HOME_MONTH_LIMIT, MONTH_PREVIEW_LIMIT, type MonthCollection, type ticketCollections } from './collections';

function CoverImage({ ticket }: { ticket: Ticket }) {
  const cover = useTicketCover(ticket);
  return <TicketImage retry={false} media={cover} fallback={cover === ticket.media.poster ? ticket.media.original : undefined}
    title={ticket.fields.title} />;
}

function MonthCards({ months, all = false }: { months: MonthCollection[]; all?: boolean }) {
  return <div className={all ? "month-grid" : "month-grid album-grid"}>{months.map(group => <Link key={group.month}
    to={'/months/' + group.month + (all ? '?origin=months' : '')} className="month-card">
    <div className="month-covers" aria-hidden="true">
      {group.tickets.slice(0, MONTH_PREVIEW_LIMIT).map(ticket =>
        <div className="month-photo" key={ticket.id}><CoverImage ticket={ticket} /></div>)}
      {all && <span className="month-numeral">{group.month.slice(-2)}</span>}
    </div>
    <span className="month-cover-error">封面暂不可用</span>
    <span className="month-cover-fallback">海报暂不可用，已改用原票</span>
    <div className="month-title">
      <div><h3>{group.label}</h3><p>{group.tickets.length} 张</p></div>
      {all && <ArrowUpRight size={20} />}
    </div>
  </Link>)}</div>;
}

function YearOverview({ year, groups }: { year: string; groups: MonthCollection[] }) {
  const total = groups.reduce((sum, group) => sum + group.tickets.length, 0);
  const high = Math.max(...groups.map(group => group.tickets.length));
  const byMonth = new Map(groups.map(group => [group.month, group]));
  return <div className="year-overview">
    <h2>{year}<small>{total} 场电影</small></h2>
    <div className="year-strip" role="group" aria-label={year + '年观影分布'}>
      {Array.from({ length: 12 }, (_, index) => {
        const month = String(index + 1).padStart(2, '0');
        const entry = byMonth.get(year + '-' + month);
        if (!entry) return <span key={month} className="empty-month"><i />{month}</span>;
        return <Link key={month} to={'/months/' + entry.month + '?origin=months'}>
          <span className="visually-hidden">{index + 1}月，共 {entry.tickets.length} 场</span>
          <span className="month-bar" aria-hidden="true">
            <b>{entry.tickets.length}</b>
            <i style={{ height: 8 + 48 * entry.tickets.length / high }} />{month}
          </span>
        </Link>;
      })}
    </div>
  </div>;
}

export function MonthsPage({ months }: { months: MonthCollection[] }) {
  const years = new Map<string, MonthCollection[]>();
  for (const group of months) {
    const year = group.month.slice(0, 4);
    const list = years.get(year);
    if (list) list.push(group);
    else years.set(year, [group]);
  }
  return <section className="months-page">
    <Link to="/mine" className="back-link"><ArrowLeft size={18} />返回我的</Link>
    <header className="page-heading">
      <div><h1>全部月份</h1></div>
      <p>{months.length} 个观影月份</p>
    </header>
    {months.length ? [...years].map(([year, groups]) =>
      <section key={year} className="year-group">
        <YearOverview year={year} groups={groups} />
        <MonthCards all months={groups} />
      </section>
    ) : <div className="empty-state">
      <TicketIcon size={46} weight="duotone" /><h2>还没有观影月份</h2><Link to="/tickets" className="text-link">查看票夹</Link>
    </div>}
  </section>;
}

export default function MinePage({ user, collection, logoutBusy, onLogout, onGuide }: {
  user: User; collection: ReturnType<typeof ticketCollections>; logoutBusy: boolean; onLogout: () => void; onGuide: () => void;
}) {
  const name = user.name.trim() || user.email.split('@')[0] || '当前账号';
  const notes = collection.tickets.filter(ticket => ticket.note);
  return <div className="mine-page">
    <header className="page-heading">
      <div><h1>我的</h1></div>
      <Link to="/tickets" className="secondary-button" onNavigate={onGuide}><BookOpen size={18} />新手教学</Link>
    </header>
    <div className="mine-account">
      <section className="profile-summary" aria-label="当前账号">
        <div className="profile-avatar" aria-hidden="true">{user.guestExpiresAt ? <TicketIcon size={32} weight="duotone" /> : Array.from(name)[0]}</div>
        <div>
          <h2>{name}</h2>{user.email && user.email !== name && <p>{user.email}</p>}
          <p className="profile-stats">{collection.tickets.length} 张电影票 · {collection.months.length} 个观影月份</p>
        </div>
      </section>
      <nav className="mine-settings" aria-label="设置">
        <Link to="/devices"><Devices size={21} /><span>账户与设备</span></Link>
        <Link to="/download/android?from=mine"><DownloadSimple size={21} /><span>下载 Android App</span></Link>
        <button type="button" disabled={logoutBusy} onClick={onLogout}>
          <SignOut size={20} /><span>{logoutBusy ? '正在退出…' : '退出登录'}</span>
        </button>
      </nav>
    </div>
    {collection.tickets.length ? <>
      <section className="mine-section" aria-labelledby="recent-title">
        <h2 id="recent-title" className="section-heading">
          <Link to="/tickets?sort=recent" className="section-link">最近添加<CaretRight size={18} /></Link>
        </h2>
        <ul className="recent-tickets" aria-label="最近添加的电影票">{collection.recent.map(ticket =>
          <li key={ticket.id}>
            <Link to={detailPath(ticket.id, '/mine')}>
              <CoverImage ticket={ticket} /><h3>{ticket.fields.title || '待补充片名'}</h3>
            </Link>
          </li>)}
        </ul>
      </section>
      {notes.length > 0 && <section className="mine-section" aria-labelledby="notes-title">
        <h2 id="notes-title" className="section-heading">
          <Link to="/tickets?filter=notes" className="section-link">观影随笔<CaretRight size={18} /></Link>
        </h2>
        <div className="note-shelf">{notes.slice(0, 3).map(ticket =>
          <Link key={ticket.id} to={detailPath(ticket.id, '/mine')}>
            <NotePencil size={20} /><p>{ticket.note}</p><small>《{ticket.fields.title || '待补充片名'}》</small>
          </Link>)}
        </div>
      </section>}
      <section className="mine-section" aria-labelledby="months-title">
        <h2 id="months-title" className="section-heading">
          <Link to="/months" className="section-link">
            按月回看{collection.months.length > HOME_MONTH_LIMIT && <CaretRight size={18} />}
          </Link>
        </h2>
        <MonthCards months={collection.months.slice(0, HOME_MONTH_LIMIT)} />
        {!!collection.undated.length && <p className="field-hint">{collection.undated.length} 张电影票日期不可用，可在<Link to="/tickets" className="text-link">票夹</Link>查看。</p>}
      </section>
    </> : <div className="empty-state">
      <TicketIcon size={48} weight="duotone" /><h2>还没有电影票</h2>
      <p>录入后，这里会显示最近添加和按月回看。</p>
      <Link to="/tickets/new" className="primary-button">录入第一张电影票</Link>
    </div>}
  </div>;
}
