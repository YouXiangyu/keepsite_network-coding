import { useEffect, useState } from 'react';
import { ArrowLeft, DownloadSimple } from '@phosphor-icons/react';
import { QRCodeSVG } from 'qrcode.react';
import { Brand } from './app/Cinema';

import { latestAndroidRelease, type AndroidRelease } from './api';

export default function AndroidDownload() {
  const from = new URLSearchParams(location.search).get('from');
  const mine = from === 'mine';
  const [result, setResult] = useState<AndroidRelease | null>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    document.title = '下载 Android App · keepsite';
    const controller = new AbortController();
    latestAndroidRelease(controller.signal).then(value => {
      if (!controller.signal.aborted) setResult(value);
    }).catch(reason => {
      if (!controller.signal.aborted) setError(reason instanceof TypeError ? '无法连接 GitHub，请检查网络后重试。' : reason.message || '无法读取版本信息。');
    });
    return () => controller.abort();
  }, [attempt]);
  return <main className="android-download"><div className="download-card">
    <div className="download-brand"><a href="/about"><Brand /></a></div>
    <span className="eyebrow">ANDROID APP</span>
    <h1>下载 Android App</h1>
    <p className="download-intro">在手机上录入和查看电影票，与网页端使用同一账号同步。</p>
    {error ? <div className="download-release"><p className="form-error" role="alert">{error}</p><button className="secondary-button" onClick={() => { setError(''); setAttempt(value => value + 1); }}>重试</button></div>
      : result === undefined ? <p className="status-note" role="status">正在查询最新正式版…</p>
      : result === null ? <p className="status-note" role="status">暂时无法下载：尚无正式版本。</p>
      : <div className="download-release">
        <h2>最新正式版 {result.version}</h2>
        {result.size && <p>安装包 {(result.size / 1048576).toFixed(1)} MiB</p>}
        {result.url && <figure className="download-qr"><QRCodeSVG value="https://keepsite.space/download/android" size={128} marginSize={3} title="KeepSite 官方下载页" />
          <figcaption>手机扫码打开官方下载页</figcaption></figure>}
        {result.url ? <a className="primary-button wide" href={result.url}><DownloadSimple size={20} />下载最新版 APK</a> : <p className="status-note" role="status">暂时无法下载：此版本未提供 APK。</p>}
        <p className="field-hint">下载后在手机上打开 APK 完成安装；首次安装可能需要允许“安装未知应用”。</p>
        <details className="release-notes"><summary>版本说明</summary>
          <p>{result.notes.trim() || '此版本未提供版本说明。'}</p>
        </details>
      </div>}
    <a className="auth-text-button download-back" href={mine ? '/mine' : from === 'about' ? '/about' : '/login'}><ArrowLeft size={16} />返回{mine ? '我的' : from === 'about' ? '介绍页' : '登录页'}</a>
  </div></main>;
}
