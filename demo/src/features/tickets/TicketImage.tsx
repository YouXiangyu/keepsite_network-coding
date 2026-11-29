import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { MediaRef } from '../../data';
import { useMedia } from '../../MediaProvider';

export default function TicketImage({ media, fallback, title, retry = true }: { media?: MediaRef; fallback?: MediaRef; title: string; retry?: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [primaryDecodeFailure, setPrimaryDecodeFailure] = useState('');
  const [fallbackDecodeFailure, setFallbackDecodeFailure] = useState('');
  const primary = useMedia(media, visible);
  const primaryFailed = !!media && (primary.status === 'error' || !!primary.url && primaryDecodeFailure === primary.url);
  const useFallback = primaryFailed && !!fallback && fallback.sha256 !== media?.sha256;
  const original = useMedia(useFallback ? fallback : undefined, visible);
  const selected = useFallback ? fallback : media;
  const image = useFallback ? original : primary;
  const decodeFailed = !!image.url && (useFallback ? fallbackDecodeFailure : primaryDecodeFailure) === image.url;
  const failed = image.status === 'error' || decodeFailed;
  const retryImage = () => {
    if (useFallback && failed) { setFallbackDecodeFailure(''); original.retry(); }
    else { setPrimaryDecodeFailure(''); primary.retry(); }
  };
  const retryPoster = () => { setPrimaryDecodeFailure(''); primary.retry(); };
  useEffect(() => {
    if (!container.current) return;
    const observer = new IntersectionObserver(entries => setVisible(entries.some(entry => entry.isIntersecting)), { rootMargin: '200px' });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  const message = !selected ? '正在读取封面设置…' : decodeFailed ? '图片无法解码' : image.message;
  return <div className="ticket-media" data-media-status={failed ? 'error' : image.status} style={{ '--media-ratio': selected ? `${selected.width} / ${selected.height}` : '3 / 4' } as CSSProperties}><div ref={container} className="ticket-image">{selected && image.url && !decodeFailed
    ? <img key={image.url} src={image.url} alt={title || '电影票原图'} onError={() => (useFallback ? setFallbackDecodeFailure : setPrimaryDecodeFailure)(image.url!)} />
    : <div className="image-unavailable" role="status"><p>{!selected ? message : failed ? message : '正在准备图片…'}</p>{retry && failed && <button className="secondary-button" onClick={retryImage}>重试图片</button>}</div>}</div>
    <p className="media-availability" role="status">{message}</p>
    {useFallback && <p role="status">海报不可用，已回退原票：{primary.status === 'error' ? primary.message : '图片无法解码'}{retry && <button className="text-button" onClick={retryPoster}>重试海报</button>}</p>}</div>;
}
