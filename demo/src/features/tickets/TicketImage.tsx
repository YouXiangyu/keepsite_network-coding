import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { MediaRef } from '../../data';
import { useMedia } from '../../MediaProvider';
import PhotoViewer from './PhotoViewer';

export default function TicketImage({ media, fallback, title, retry = true }: { media?: MediaRef; fallback?: MediaRef; title: string; retry?: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const originalRef = fallback ?? media;
  const posterRef = fallback && fallback.sha256 !== media?.sha256 ? media : undefined;
  const poster = useMedia(posterRef, visible);
  const [decodedPoster, setDecodedPoster] = useState({ url: '', ok: false });
  const [originalShown, setOriginalShown] = useState('');
  const [originalDecodeFailure, setOriginalDecodeFailure] = useState('');
  const posterReady = !!posterRef && !!poster.url && decodedPoster.url === poster.url && decodedPoster.ok;
  const posterFailed = !!posterRef && (poster.status === 'error' || !!poster.url && decodedPoster.url === poster.url && !decodedPoster.ok);
  const keepOriginal = !!originalRef && originalShown === originalRef.sha256 && visible;
  const original = useMedia(originalRef, visible && (!posterRef || posterFailed || keepOriginal));
  const showingOriginal = !posterRef || posterFailed || keepOriginal && !posterReady;
  const image = showingOriginal ? original : poster;
  const imageUrl = showingOriginal ? original.url : posterReady ? poster.url : undefined;
  const failed = image.status === 'error' || showingOriginal && !!imageUrl && imageUrl === originalDecodeFailure;
  const ratio = showingOriginal ? originalRef : media;
  const swapping = keepOriginal && posterReady && !!original.url;
  useEffect(() => { if (!visible) setOriginalShown(''); }, [visible]);
  useEffect(() => {
    if (!posterReady) return;
    const timer = window.setTimeout(() => setOriginalShown(''), 230);
    return () => window.clearTimeout(timer);
  }, [posterReady]);

  useEffect(() => {
    if (!posterRef || !poster.url) return;
    const url = poster.url;
    const candidate = new Image();
    let active = true;
    candidate.src = url;
    void candidate.decode().then(
      () => { if (active) setDecodedPoster({ url, ok: true }); },
      () => { if (active) setDecodedPoster({ url, ok: false }); },
    );
    return () => { active = false; candidate.removeAttribute('src'); };
  }, [posterRef?.sha256, poster.url]);

  useEffect(() => {
    if (!container.current) return;
    const observer = new IntersectionObserver(entries => setVisible(entries.some(entry => entry.isIntersecting)), { rootMargin: '200px' });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  const message = !media ? '正在读取封面设置…' : failed && image.status !== 'error' ? '图片无法解码' : image.message;
  return <div className="ticket-media" data-media-status={failed ? 'error' : image.status}
    style={{ '--media-ratio': ratio ? `${ratio.width} / ${ratio.height}` : '3 / 4' } as CSSProperties}>
    <div ref={container} className="ticket-image" data-swap={swapping || undefined}
      style={swapping ? { '--previous-cover': `url("${original.url}")` } as CSSProperties : undefined}>{media && imageUrl && !failed
      ? <img key={imageUrl} src={imageUrl} alt={title || '电影票原图'}
          onLoad={() => { if (showingOriginal && originalRef) setOriginalShown(originalRef.sha256); }}
          onError={() => showingOriginal ? setOriginalDecodeFailure(imageUrl) : setDecodedPoster({ url: imageUrl, ok: false })} />
      : <div className="image-unavailable" role={retry ? "status" : undefined}><p>{!media || failed ? message : '正在准备图片…'}</p>
          {retry && failed && <button className="secondary-button" onClick={image.retry}>重试图片</button>}</div>}
      {retry && !!imageUrl && !failed && <PhotoViewer url={imageUrl} title={title} />}
      {posterRef && showingOriginal && imageUrl && !failed && !posterFailed &&
        <span className="cover-loading" role={retry ? "status" : undefined}>正在加载海报</span>}
    </div>
    <p className="media-availability" role={retry ? "status" : undefined}>{message}</p>
    {posterFailed && <p className="poster-fallback-note" role={retry ? "status" : undefined}>海报不可用，已回退原票：{poster.status === 'error' ? poster.message : '图片无法解码'}
      {retry && <button className="text-button" onClick={poster.retry}>重试海报</button>}</p>}
  </div>;
}
