import { createContext, useContext, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { navigate, guardHistory } from '../navigation';
import WebDialog from '../WebDialog';

type Request = (proceed: () => void) => void;
export const DraftGuard = createContext<RefObject<Request | null> | null>(null);

export function requestLeave(guard: RefObject<Request | null> | null, proceed: () => void) {
  if (guard?.current) guard.current(proceed);
  else proceed();
}

/** Scoped to the active account. Authentication expiry and successful saves bypass this guard. */
export function DraftPrompt({ changed, uncertain, busy }: { changed: boolean; uncertain: boolean; busy: boolean }) {
  const guard = useContext(DraftGuard);
  const [open, setOpen] = useState(false);
  const pending = useRef<(() => void) | null>(null);
  const active = changed || uncertain || busy;
  useLayoutEffect(() => {
    if (!guard || !active) return;
    guard.current = proceed => {
      if (busy) return;
      pending.current = proceed;
      setOpen(true);
    };
    const unload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    // Same-document Back/Forward does not fire beforeunload. Restore the original
    // history entry if the user decides to keep editing, without remounting the form.
    const depth = Number(history.state?.keepsiteDepth ?? 0);
    const here = location.pathname + location.search;
    let leaving = false;
    const back = (event: PopStateEvent) => {
      const target = location.pathname + location.search;
      if (leaving || target === here) return false;
      const distance = depth - Number(event.state?.keepsiteDepth ?? 0);
      if (distance) history.go(distance);
      else history.replaceState({ keepsiteDepth: depth }, '', here);
      guard.current?.(() => {
        if (!distance) return navigate(target, true);
        leaving = true;
        history.go(-distance);
      });
      return true;
    };
    window.addEventListener('beforeunload', unload);
    const unguard = guardHistory(back);
    return () => {
      guard.current = null;
      window.removeEventListener('beforeunload', unload);
      unguard();
    };
  }, [guard, active, uncertain, busy]);
  return <WebDialog open={open} onOpenChange={setOpen} title={uncertain ? '保存结果尚未确认' : '放弃未保存的修改？'}>
    <p>{uncertain ? '上次提交可能已保存。请先核对结果，避免重复录入。' : '离开后，本次选择的照片和填写的内容将会丢失。'}</p>
    <div className="action-row">
      <button type="button" className="primary-button" onClick={() => setOpen(false)}>{uncertain ? '返回核对' : '继续编辑'}</button>
      <button type="button" disabled={busy} className="danger-button" onClick={() => {
        setOpen(false);
        pending.current?.();
        pending.current = null;
      }}>放弃修改</button>
    </div>
  </WebDialog>;
}
