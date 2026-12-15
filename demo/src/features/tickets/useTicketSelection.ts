import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import type { Ticket } from '../../data';

type Gesture = { pointer: number; x: number; y: number; initial: Set<string> | null; timer?: number; dragging: boolean };
type Box = { left: number; top: number; width: number; height: number };
const LONG_PRESS = 550;

export function useTicketSelection(shown: Ticket[], requestDelete: (tickets: Ticket[]) => void, busy: boolean) {
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [box, setBox] = useState<Box>();
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const anchor = useRef<string | null>(null);
  const current = useRef(shown);
  const selecting = selected !== null;
  const chosen = selected ? shown.filter(ticket => selected.has(ticket.id)) : [];

  const resetGesture = () => {
    window.clearTimeout(gesture.current?.timer);
    gesture.current = null;
    setBox(undefined);
  };
  const cancelGesture = () => {
    const press = gesture.current;
    if (press?.dragging) setSelected(press.initial);
    if (press) suppressClick.current = true;
    resetGesture();
  };
  const end = () => {
    resetGesture();
    setSelected(null);
    anchor.current = null;
  };
  useEffect(() => {
    current.current = shown;
    if (selected && !shown.length) end();
    else if (selected && chosen.length < selected.size) setSelected(new Set(chosen.map(t => t.id)));
  }, [shown, selected]);
  useEffect(() => {
    const clear = () => cancelGesture();
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('[role="dialog"]')) end();
    };
    window.addEventListener('blur', clear);
    window.addEventListener('scroll', clear, { passive: true });
    if (selecting) window.addEventListener('keydown', escape);
    return () => {
      window.clearTimeout(gesture.current?.timer);
      window.removeEventListener('blur', clear);
      window.removeEventListener('scroll', clear);
      window.removeEventListener('keydown', escape);
    };
  }, [selecting]);

  const toggle = (id: string, range: boolean) => {
    if (!selected || busy) return;
    const next = new Set(selected);
    const start = shown.findIndex(ticket => ticket.id === anchor.current);
    const stop = shown.findIndex(ticket => ticket.id === id);
    if (range && start >= 0 && stop >= 0) {
      for (let i = Math.min(start, stop); i <= Math.max(start, stop); i++) next.add(shown[i].id);
    } else if (next.has(id)) next.delete(id);
    else next.add(id);
    anchor.current = id;
    setSelected(next);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    cancelGesture();
    suppressClick.current = false;
    if (busy || !event.isPrimary || event.button !== 0 || (event.target as Element).closest('.quick-delete')) return;
    // Native touch scrolling must never paint a rectangle across adjacent rows.
    if (selecting && event.pointerType !== 'mouse') return;
    const card = (event.target as Element).closest<HTMLElement>('[data-ticket]');
    const id = card?.dataset.ticket;
    if (!selecting && !id) return;
    const press: Gesture = { pointer: event.pointerId, x: event.clientX, y: event.clientY, initial: selected, dragging: false };
    gesture.current = press;
    if (!selecting) {
      (event.target as Element).setPointerCapture(event.pointerId);
      press.timer = window.setTimeout(() => {
        const ticket = current.current.find(t => t.id === id);
        if (!ticket || gesture.current !== press) return;
        suppressClick.current = true;
        resetGesture();
        requestDelete([ticket]);
      }, LONG_PRESS);
    }
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const press = gesture.current;
    if (!press || press.pointer !== event.pointerId) return;
    const dx = event.clientX - press.x, dy = event.clientY - press.y;
    if (!press.dragging && Math.hypot(dx, dy) < 8) return;
    if (!press.initial || busy) { cancelGesture(); return; }
    const root = event.currentTarget;
    if (!press.dragging) {
      press.dragging = true;
      suppressClick.current = true;
      root.setPointerCapture(event.pointerId);
    }
    const bounds = root.getBoundingClientRect();
    const x = Math.max(bounds.left, Math.min(bounds.right, event.clientX));
    const y = Math.max(bounds.top, Math.min(bounds.bottom, event.clientY));
    const left = Math.min(press.x, x), right = Math.max(press.x, x);
    const top = Math.min(press.y, y), bottom = Math.max(press.y, y);
    setBox({ left: left - bounds.left, top: top - bounds.top, width: right - left, height: bottom - top });
    const next = new Set(press.initial);
    for (const card of root.querySelectorAll<HTMLElement>('[data-ticket]')) {
      const rect = card.firstElementChild!.getBoundingClientRect();
      if (rect.left < right && rect.right > left && rect.top < bottom && rect.bottom > top) next.add(card.dataset.ticket!);
    }
    setSelected(next);
  };
  const onClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    if (!suppressClick.current || !event.detail) return;
    event.preventDefault();
    event.stopPropagation();
    suppressClick.current = false;
  };
  const onContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    if (selecting || suppressClick.current || gesture.current?.timer) event.preventDefault();
  };
  return {
    selecting, selected, chosen, box, toggle, end,
    begin: () => setSelected(new Set()),
    toggleAll: () => {
      anchor.current = null;
      setSelected(new Set(chosen.length === shown.length ? [] : shown.map(t => t.id)));
    },
    events: { onPointerDown, onPointerMove, onPointerUp: resetGesture, onPointerCancel: cancelGesture,
      onLostPointerCapture: cancelGesture,
      onClickCapture, onContextMenu, onDragStart: (event: MouseEvent) => event.preventDefault() },
  };
}
