import { useLayoutEffect, useRef, type ReactNode } from 'react';

type CardAnchor = { path: string; id: string; index: number; top: number };
export type GridAnchor = CardAnchor | { path: string; shuffle: true; scroll: number };
export default function TicketGrid({ children, restore, listView }: { listView: boolean; children: ReactNode; restore?: CardAnchor }) {
  const initial = useRef(restore);
  const grid = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const anchor = initial.current, root = grid.current;
    if (!anchor || !root) return;
    const align = () => {
      const cards = Array.from(root.querySelectorAll<HTMLElement>('[data-ticket]'));
      const card = cards.find(c => c.dataset.ticket === anchor.id) ?? cards[Math.min(anchor.index, cards.length - 1)];
      if (!card) return;
      window.scrollBy(0, card.getBoundingClientRect().top - anchor.top);
      return card;
    };
    const observer = new ResizeObserver(() => align());
    observer.observe(root);
    const frame = requestAnimationFrame(() => align()?.querySelector('a')?.focus({ preventScroll: true }));
    const events = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    const stop = () => {
      cancelAnimationFrame(frame); observer.disconnect();
      for (const event of events) window.removeEventListener(event, stop);
    };
    for (const event of events) window.addEventListener(event, stop, { passive: true });
    const timer = window.setTimeout(stop, 1600);
    return () => { window.clearTimeout(timer); stop(); };
  }, []);
  useLayoutEffect(() => {
    if (listView || !grid.current) return;
    const cards = Array.from(grid.current.children) as HTMLElement[];
    const measure = () => {
      const rows = cards.map(card => {
        const content = card.firstElementChild;
        // Measure content rather than the card whose grid span we change.
        return content ? String(Math.ceil(content.getBoundingClientRect().height + 8)) : '';
      });
      cards.forEach((card, index) => {
        if (card.style.getPropertyValue('--ticket-rows') === rows[index]) return;
        if (rows[index]) card.style.setProperty('--ticket-rows', rows[index]);
        else card.style.removeProperty('--ticket-rows');
      });
    };
    let measureFrame = 0;
    const observer = new ResizeObserver(() => {
      if (!measureFrame) measureFrame = requestAnimationFrame(() => { measureFrame = 0; measure(); });
    });
    for (const card of cards) if (card.firstElementChild) observer.observe(card.firstElementChild);
    measure();
    return () => {
      observer.disconnect(); cancelAnimationFrame(measureFrame);
    };
  }, [children, listView]);
  return <div ref={grid} className="ticket-grid" data-list={listView || undefined}>{children}</div>;
}
