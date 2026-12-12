import { useRef, useState, type PointerEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { MagnifyingGlassPlus, X } from '@phosphor-icons/react';

type Point = { x: number; y: number };
const normal = { scale: 1, x: 0, y: 0 };

export default function PhotoViewer({ url, title }: { url: string; title: string }) {
  const [view, setView] = useState(normal);
  const stage = useRef<HTMLDivElement>(null);
  const points = useRef(new Map<number, Point>());
  const tap = useRef(0);
  const update = (scale: number, x: number, y: number) => {
    scale = Math.min(6, Math.max(1, scale));
    const photo = stage.current?.querySelector('img');
    if (!photo?.naturalWidth || !photo.naturalHeight) return;
    const fit = Math.min(photo.clientWidth / photo.naturalWidth, photo.clientHeight / photo.naturalHeight);
    const clamp = (v: number, pixels: number, side: number) => {
      const limit = Math.max(0, (scale * pixels * fit - side) / 2);
      return Math.max(-limit, Math.min(limit, v));
    };
    setView({ scale, x: clamp(x, photo.naturalWidth, photo.clientWidth), y: clamp(y, photo.naturalHeight, photo.clientHeight) });
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const before = points.current.get(event.pointerId);
    if (!before) return;
    const next = { x: event.clientX, y: event.clientY };
    if (Math.hypot(next.x - before.x, next.y - before.y) > 3) tap.current = 0;
    points.current.set(event.pointerId, next);
    const other = [...points.current].find(([key]) => key !== event.pointerId)?.[1];
    if (!other) return update(view.scale, view.x + next.x - before.x, view.y + next.y - before.y);
    const distance = (p: Point) => Math.max(1, Math.hypot(other.x - p.x, other.y - p.y));
    update(view.scale * distance(next) / distance(before), view.x, view.y);
  };
  return <Dialog.Root onOpenChange={() => { points.current.clear(); setView(normal); tap.current = 0; }}>
    <Dialog.Trigger className="zoom-trigger" aria-label="放大查看图片"><MagnifyingGlassPlus size={22} /></Dialog.Trigger>
    <Dialog.Portal><Dialog.Overlay className="dialog-overlay" />
      <Dialog.Content className="photo-viewer" aria-describedby={undefined}>
        <header><Dialog.Title>{title || '原票照片'}</Dialog.Title>
          <Dialog.Close className="icon-button" aria-label="关闭大图"><X size={24} /></Dialog.Close>
        </header>
        <div className="photo-stage" ref={stage} onDoubleClick={() => setView(normal)}
          onPointerDown={event => {
            event.currentTarget.setPointerCapture(event.pointerId);
            if (!points.current.size && event.pointerType === 'touch') {
              if (event.timeStamp - tap.current < 300) setView(normal);
              tap.current = event.timeStamp;
            }
            points.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
          }} onPointerMove={move} onLostPointerCapture={event => points.current.delete(event.pointerId)}>
          <img src={url} alt={title || '原票照片'} draggable={false}
            style={{ transform: 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')' }} />
        </div>
        <footer>
          <button type="button" aria-label="缩小" disabled={view.scale <= 1} onClick={() => update(view.scale - 0.5, view.x, view.y)}>−</button>
          <button type="button" onClick={() => setView(normal)}>{Math.round(view.scale * 100)}% · 复位</button>
          <button type="button" aria-label="放大" disabled={view.scale >= 6} onClick={() => update(view.scale + 0.5, view.x, view.y)}>＋</button>
        </footer>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
