import type { Capabilities, SignedInSession } from '../../api';
import { CacheStatus } from '../../MediaProvider';
import AccountMethods from '../AccountMethods';
import DeviceStatus from './DeviceStatus';
import type { useCoverPreference } from './coverPreference';

interface DevicesProps {
  providers: SignedInSession['providers'];
  guest: boolean;
  coverSetting: ReturnType<typeof useCoverPreference>;
  capabilities?: Capabilities;
  lastSync?: Date;
  connected: boolean;
}

function CoverControls({ setting }: { setting: DevicesProps['coverSetting'] }) {
  const { preference, saving, error, retryValue, save, refresh } = setting;
  return <section className="status-panel cover-controls">
    <div>
      <h2>封面显示</h2>
      <p>同一账号的 Web 与 Android 共用此设置。</p>
      <p className="field-hint" role="status">{saving ? '正在保存偏好…' : !preference ? '等待获取封面设置' : '另一台设备将在下次同步设置后切换。'}</p>
      {(error || retryValue) && <p role="alert">{error || '上次修改未确认'}
        <button className="text-button" onClick={() => void (retryValue ? save(retryValue) : refresh())}>重试</button>
      </p>}
    </div>
    <fieldset className="cover-options" disabled={saving || !preference}>
      <legend className="visually-hidden">封面偏好</legend>
      {(['poster', 'original'] as const).map(value => <label key={value}>
        <input type="radio" name="cover" value={value} checked={preference === value} onChange={() => void save(value)} />
        <span className={value} aria-hidden="true" />{value === 'poster' ? '电影海报' : '原票照片'}
      </label>)}
    </fieldset>
  </section>;
}

export default function DevicesPage({ providers, guest, coverSetting, capabilities, lastSync, connected }: DevicesProps) {
  const methods = <AccountMethods guest={guest} emailEnabled={providers.email} googleEnabled={providers.google} />;
  return <>
    <header className="page-heading">
      <div>
        <h1>账户与设备</h1>
      </div>
    </header>
    <div className="device-panels">
      {guest && methods}
      <CoverControls setting={coverSetting} />
      {!guest && methods}
      <section className="status-panel">
        <h2>云端保存</h2>
        <p>{capabilities?.cloudStorage ? '已配置私有云存储；请以每张电影票的保存状态为准。' : '当前服务器未配置云存储。当前保存不具备云端恢复保障。'}</p>
        <p>上传完成并确认电影票记录后，才会更新保存状态。</p>
        <p>自动识别：{capabilities?.processing ? '配置已就绪' : '配置未就绪'}</p>
        {!capabilities?.processing && capabilities?.processingUnavailableReason && <p>{capabilities.processingUnavailableReason}</p>}
      </section>
      <section className="status-panel"><CacheStatus /></section>
      <section className="status-panel device-peer-panel">
        {lastSync && <p>上次同步 {lastSync.toLocaleTimeString('zh-CN')}</p>}
        <DeviceStatus />
        <p>{connected ? '状态提示已连接，变化通过增量同步更新。' : '状态连接恢复中，正在通过增量请求核对。'}</p>
      </section>
      <section className="status-panel tmdb-credits">
        <h2>关于海报数据</h2>
        <a href="https://www.themoviedb.org/" target="_blank" rel="noopener noreferrer">
          <img src="/tmdb-logo.svg" alt="TMDB" width="190" height="82" />
        </a>
        <p>This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
      </section>
    </div>
  </>;
}
