import { createContext, useContext, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { navigate, guardHistory } from '../navigation';
import WebDialog from '../WebDialog';

export type Request = (proceed: () => void, logout?: boolean) => void;
export const DraftGuard = createContext<RefObject<Request | null> | null>(null);

export function requestLeave(guard: RefObject<Request | null> | null, proceed: () => void, logout = false) {
  if (guard?.current) guard.current(proceed, logout);
  else proceed();
}

/** Scoped to the active account. Authentication expiry and successful saves bypass this guard. */
export function DraftPrompt({ changed, uncertain, busy }: { changed: boolean; uncertain: boolean; busy: boolean }) {
  const guard = useContext(DraftGuard);
  const [open, setOpen] = useState(false);
  const pending = useRef<(() => void) | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const active = changed || uncertain || busy;
  useLayoutEffect(() => {
    if (!guard || !active) return;
    guard.current = (proceed, logout = false) => {
      if (busy && !logout) return;
      setSigningOut(logout);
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
  return <WebDialog open={open} onOpenChange={setOpen} title={signingOut && busy ? '保存尚未完成，仍要退出？' : uncertain ? '保存结果尚未确认' : '放弃未保存的修改？'}>
    <p>{signingOut && busy ? '本次提交可能已发送。退出后请重新登录核对，未提交的草稿将丢失。' : uncertain ? '上次提交可能已保存。请先核对结果，避免重复录入。' : '离开后，本次选择的照片和填写的内容将会丢失。'}</p>
    <div className="action-row">
      <button type="button" className="primary-button" onClick={() => setOpen(false)}>{uncertain ? '返回核对' : '继续编辑'}</button>
      <button type="button" disabled={busy && !signingOut} className="danger-button" onClick={() => {
        setOpen(false);
        pending.current?.();
        pending.current = null;
      }}>放弃修改</button>
    </div>
  </WebDialog>;
}
