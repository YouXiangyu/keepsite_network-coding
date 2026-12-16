import { lazy, Suspense } from 'react';
import AuthGate from './AuthGate';
import { useLocationPath } from './navigation';
import { Brand } from './app/Cinema';

function unavailable() {
  return { default: () => <main className="auth-loading">
    <Brand /><p role="alert">页面暂时无法加载，请检查网络后重试。</p>
    <button className="primary-button" onClick={() => location.reload()}>重新加载</button>
  </main> };
}

const Prototype = lazy(() => import('./Prototype').catch(unavailable));
const AndroidDownload = lazy(() => import('./AndroidDownload').catch(unavailable));

export default function App() {
  const path = useLocationPath();
  const waiting = <main className="auth-loading"><Brand /><p role="status">正在打开页面…</p></main>;
  if (path.split('?')[0] === '/download/android') return <Suspense fallback={waiting}><AndroidDownload /></Suspense>;
  return <AuthGate>{session => <Suspense fallback={waiting}>
    <Prototype key={session.user.id} session={session} />
  </Suspense>}</AuthGate>;
}
