import { expect, test, type Page, type Route } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { sampleItem, media, pngHash, otherHash, otherPng, imageFixture, posterSource } from '../tests/web-fixtures.mjs';
const password = 'abcdefgh';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=', 'base64');
function monthlyTickets() {
  return Array.from({ length: 14 }, (_, index) => ({ ...sampleItem(`month-${index}`),
    fields: { ...sampleItem().fields, title: `观影记忆 ${index}`, cinema: `影院 ${index % 2}`, showtime: `2026-${String(index % 7 + 1).padStart(2, '0')}-15T19:30` },
    createdAt: Date.parse('2026-11-01T12:00:00Z') + index * 1000 }));
}
async function mockApi(page: Page, options: { user?: string; configured?: boolean; google?: boolean; sessionGate?: Promise<void>; snapshotGate?: Promise<void>; empty?: boolean; cloud?: boolean; processing?: boolean; deviceSync?: boolean; peerName?: string } = {}) {
  const server = {
    user: options.user ?? '', configured: options.configured ?? true, google: options.google ?? false,
    requests: [] as { path: string; method: string; body: any; headers: Record<string, string> }[],
    data: new Map<string, { tickets: ReturnType<typeof sampleItem>[] }>(), revision: 1,
    rejectVerification: false, unverifiedLogin: false, holdChanges: undefined as Promise<void> | undefined,
    csrfToken: undefined as string | undefined, logoutUrl: undefined as string | undefined,
    appliedOperations: new Set<string>(),
    mediaBytes: new Map<string, Buffer>([[pngHash, png], [otherHash, otherPng]]),
    uploads: new Map<string, { uploadId: string; status: string; asset: ReturnType<typeof media> }>(),
    processing: options.processing ?? false,
    accountMethods: { password: { linked: true, email: 'a@example.test' as string | null }, google: { linked: false, email: null as string | null } },
    peerMessages: [] as any[],
    coverPreferences: new Map<string, 'poster' | 'original'>(),
  };
  const currentData = (user = server.user) => {
    if (!server.data.has(user)) { const ticket = sampleItem(); ticket.fields.title = `${user.toUpperCase()} 的电影票`; ticket.media.original.cloudStatus = options.cloud === false ? 'not_configured' : 'saved'; server.data.set(user, { tickets: options.empty ? [] : [ticket] }); }
    return server.data.get(user)!;
  };
  const session = () => ({ authenticated: !!server.user, configured: server.configured, providers: { google: server.google, email: true },
    ...(server.user ? { user: { id: server.user, email: server.user === 'guest' ? '' : `${server.user}@example.test`, name: server.user, ...(server.user === 'guest' ? { guestExpiresAt: 1900000000000 } : {}) }, csrfToken: server.csrfToken ?? `csrf-${server.user}` } : {}) });
  const capabilities = () => ({ processing: server.processing, processingUnavailableReason: server.processing ? null : '处理配置未就绪，请配置服务端识别。', deviceSync: !!options.deviceSync, cloudStorage: options.cloud !== false });
  const histories = new Map<string, { cursor: number; previous: Map<string, string>; changes: any[] }>();
  const sockets = new Set<{ user: string; send: (value: string) => void }>();
  const views = new Map<string, any>(); let snapshotCount = 0;
  const history = (user = server.user) => { if (!histories.has(user)) histories.set(user, { cursor: 1, previous: new Map(currentData(user).tickets.map(ticket => [ticket.id, JSON.stringify(ticket)])), changes: [] }); return histories.get(user)!; };
  const hint = () => { for (const socket of sockets) if (socket.user === server.user) socket.send(JSON.stringify({ v: 1, type: 'sync.hint', serverId: 'web-server', userId: socket.user, cursor: history(socket.user).cursor })); };
  const commit = () => {
    const log = history();
    for (const ticket of currentData().tickets) {
      const raw = JSON.stringify(ticket); if (log.previous.get(ticket.id) === raw) continue;
      log.previous.set(ticket.id, raw); log.cursor++;
      log.changes.push(ticket.deletedAt !== null ? { cursor: log.cursor, type: 'delete', id: ticket.id, version: ticket.version, deletedAt: ticket.deletedAt } : { cursor: log.cursor, type: 'upsert', ticket: structuredClone(ticket) });
    }
    hint();
  };
  Object.defineProperty(server, 'revision', { get: () => history().cursor, set: () => commit() });
  const respond = (route: Route, value: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
  await page.routeWebSocket('**/api/sync/events', socket => {
    const entry = { user: server.user, send: (value: string) => socket.send(value) }; sockets.add(entry);
    let revision = 0, inventory = new Set<string>(), staged = [] as string[];
    socket.onMessage(raw => {
      const message = JSON.parse(String(raw)); server.peerMessages.push(message); let response: any;
      if (message.type === 'device.register') { revision = 0; inventory = new Set(); response = { type: 'device.registered', peerId: 'web-peer', enabled: true, reason: null, heartbeatMs: 15000, leaseMs: 45000, inventoryRevision: 0, limits: { maxInventory: 1024, maxBatchAssets: 32, maxControlBytes: 4096, maxSignalBytes: 65536, maxSdpBytes: 49152, maxIceBytes: 2048, maxActiveTransfers: 2 }, iceServers: [], turnEnabled: false }; }
      else if (message.type === 'device.list') response = { type: 'device.peers', peers: [{ peerId: 'web-peer', name: options.peerName ?? '测试浏览器页面' }] };
      else if (message.type === 'device.heartbeat') response = { type: 'device.alive', leaseMs: 45000, inventoryRevision: revision };
      else if (message.type === 'device.unregister') { inventory.clear(); response = { type: 'device.unregistered' }; }
      else if (message.type === 'cache.replace') { if (message.batchIndex === 0) staged = []; staged.push(...message.assetIds); const complete = message.batchIndex === message.batchCount - 1; if (complete) { inventory = new Set(staged); revision = message.revision; } response = { type: 'cache.ack', revision: message.revision, count: staged.length, complete, nextBatchIndex: complete ? null : message.batchIndex + 1 }; }
      else if (message.type === 'cache.patch') { for (const id of message.add) inventory.add(id); for (const id of message.remove) inventory.delete(id); revision = message.revision; response = { type: 'cache.ack', revision, count: inventory.size, complete: true, nextBatchIndex: null }; }
      else if (message.type === 'peer.find') response = { type: 'peer.sources', assetId: message.assetId, peers: [] };
      else response = { type: 'peer.error', code: 'unavailable', message: '测试无在线源' };
      socket.send(JSON.stringify({ v: 1, serverId: 'web-server', userId: entry.user, requestId: message.requestId, ...response }));
    });
    socket.send(JSON.stringify({ v: 1, type: 'sync.ready', serverId: 'web-server', userId: entry.user, cursor: history(entry.user).cursor }));
    socket.onClose(() => sockets.delete(entry));
  });
  await page.addInitScript(() => { (window as any).__legacyReads = 0; const open = indexedDB.open.bind(indexedDB); indexedDB.open = ((name: string, version?: number) => { if (name === 'keepsite-media-cache-v1') return open(name, version); (window as any).__legacyReads += 1; throw new Error('Legacy data must not be read'); }) as typeof indexedDB.open; });
  await page.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname, method = request.method();
    let body: any; try { body = request.postDataJSON(); } catch { body = request.postData(); }
    server.requests.push({ path, method, body, headers: request.headers() });
    if (path === '/api/auth/session') { await options.sessionGate; return respond(route, session()).catch(() => {}); }
    if (path === '/api/auth/guest') {
      server.user = 'guest'; server.accountMethods.password = { linked: false, email: null };
      if (!server.data.has(server.user)) {
        const examples = ['海边来信', '雨夜列车', '一张旧票', '春日放映', '散场之后', '光影之间'];
        server.data.set(server.user, { tickets: examples.map((title, i) => ({
          ...sampleItem('guest-' + i), createdAt: 100 - i, fields: { ...sampleItem().fields, title },
        })) });
      }
      return respond(route, session());
    }
    if (path === '/api/auth/login') { if (server.unverifiedLogin) return respond(route, { detail: '请先验证邮箱。', code: 'email_unverified' }, 403); server.user = body.email.startsWith('b') ? 'b' : 'a'; return respond(route, session()); }
    if (path === '/api/auth/register') return respond(route, { verificationRequired: true, email: body.email });
    if (path === '/api/auth/verify-email') return respond(route, server.rejectVerification ? { detail: '验证码不正确。' } : { verified: true }, server.rejectVerification ? 400 : 200);
    if (['/api/auth/resend-code', '/api/auth/forgot-password', '/api/auth/reset-password'].includes(path)) return respond(route, { ok: true });
    if (path === '/api/auth/logout') { server.user = ''; return respond(route, { ok: true, logoutUrl: server.logoutUrl }); }
    if (!server.user) return respond(route, { detail: '请登录。' }, 401);
    if (path === '/api/auth/account/methods') return respond(route, server.accountMethods);
    if (path === '/api/auth/account/password/register') return respond(route, { verificationRequired: true, email: body.email });
    if (path === '/api/auth/account/password/confirm' || path === '/api/auth/account/password/link') {
      if (body.password === 'WrongPassword123!') return respond(route, { code: 'identity_proof_failed', detail: '待绑定邮箱或密码不正确。' }, 403);
      if (body.email === 'used@example.test') return respond(route, { code: 'identity_in_use', detail: '此登录方式已属于其他票夹。' }, 409);
      if (path.endsWith('/confirm') && body.code !== '123456') return respond(route, { detail: '验证码不正确。' }, 400);
      if (server.user === 'guest') server.user = '';
      server.accountMethods.password = { linked: true, email: body.email };
      return respond(route, server.accountMethods);
    }
    if (path === '/api/auth/account/google/start') return respond(route, { browserUrl: new URL('/api/auth/account/google/launch?flow=test-flow', request.url()).href, expiresAt: Date.now() + 600000 });
    if (path === '/api/auth/account/google/launch') {
      if (server.user === 'guest') server.user = '';
      server.accountMethods.google = { linked: true, email: 'a@gmail.test' };
      return route.fulfill({ status: 302, headers: { Location: '/devices?account_link=success' } });
    }
    if (path === '/api/sync/snapshot') {
      await options.snapshotGate;
      const token = new URL(request.url()).searchParams.get('pageToken'); let view;
      if (token) view = views.get(token);
      else {
        const tickets = structuredClone(currentData().tickets.filter(ticket => ticket.deletedAt === null));
        view = { serverId: 'web-server', userId: server.user, snapshotId: 'view-' + ++snapshotCount, cursor: history().cursor, total: tickets.length, offset: 0, tickets, expiresAt: Date.now() + 600000, capabilities: capabilities() };
      }
      if (!view || view.userId !== server.user) return respond(route, { detail: { code: 'snapshot_expired', message: '快照已失效' } }, 410);
      const end = Math.min(view.offset + 100, view.total), nextPageToken = end < view.total ? view.snapshotId + '-' + end : null;
      if (nextPageToken) views.set(nextPageToken, { ...view, offset: end });
      return respond(route, { ...view, tickets: view.tickets.slice(view.offset, end), nextPageToken });
    }
    if (path === '/api/sync/changes') {
      const query = new URL(request.url()).searchParams, after = Number(query.get('after')), log = history();
      const changes = structuredClone(log.changes.filter(change => change.cursor > after).slice(0, 100));
      const nextCursor = changes.at(-1)?.cursor ?? after;
      const response = { serverId: 'web-server', userId: server.user, fromCursor: after, nextCursor, headCursor: log.cursor, hasMore: nextCursor < log.cursor, changes, capabilities: capabilities() };
      const held = server.holdChanges; server.holdChanges = undefined; if (held) await held;
      return respond(route, response).catch(() => {});
    }
    if (method !== 'GET' && request.headers()['x-csrf-token'] !== (server.csrfToken ?? `csrf-${server.user}`)) return respond(route, { detail: 'CSRF' }, 403);
    if (path === '/api/account/cover-preference') {
      if (method === 'PUT') {
        if (!['poster', 'original'].includes(body?.coverPreference)) return respond(route, { detail: 'invalid preference' }, 422);
        server.coverPreferences.set(server.user, body.coverPreference);
      }
      return respond(route, { coverPreference: server.coverPreferences.get(server.user) ?? 'poster' });
    }
    if (path.startsWith('/api/operations/')) { const operationId = path.split('/')[3]; const applied = server.appliedOperations.has(`${server.user}/${operationId}`); return respond(route, { serverId: 'web-server', operationId, applied, committedCursor: applied ? history().cursor : null }); }
    if (path.startsWith('/api/uploads/')) { const upload = server.uploads.get(`${server.user}/${path.split('/')[3]}`); return respond(route, upload ?? { detail: '未找到上传' }, upload ? 200 : 404); }
    if (path.endsWith('/download')) { const hash = path.split('/')[3]; const assets = currentData().tickets.flatMap(ticket => [ticket.media.original, ticket.media.poster]).filter(Boolean); const asset = assets.find(asset => asset!.assetId === hash) ?? media(); return respond(route, { ...asset, transport: 'server', expiresAt: Date.now() + 60000 }); }
    if (path.startsWith('/api/media/')) return route.fulfill({ contentType: 'image/png', body: server.mediaBytes.get(path.split('/').at(-1)!) ?? png });
    if (path === '/api/media') { const uploadId = /name="uploadId"\r\n\r\n([^\r]+)/.exec(body)?.[1] ?? ''; const asset = media(); server.uploads.set(`${server.user}/${uploadId}`, { uploadId, status: 'stored', asset }); return respond(route, { ...asset, uploadId }); }
    const data = currentData();
    if (server.appliedOperations.has(`${server.user}/${body?.operationId}`)) return respond(route, { serverId: 'web-server', operationId: body.operationId, committedCursor: history().cursor });
    if (path === '/api/tickets/batch-delete' && method === 'POST') {
      const targets = data.tickets.filter(item => item.deletedAt === null && body.ticketIds.includes(item.id));
      if (targets.length !== body.ticketIds.length) return respond(route, { detail: '电影票已变化' }, 404);
      for (const ticket of targets) { ticket.deletedAt = Date.now(); ticket.version++; }
    } else if (path.endsWith('/process') && method === 'POST') {
      if (!server.processing) return respond(route, { detail: '处理配置未就绪' }, 503);
      const ticket = data.tickets.find(item => item.id === decodeURIComponent(path.split('/')[3]));
      if (!ticket || ticket.deletedAt !== null) return respond(route, { detail: '票根不存在' }, 404);
      ticket.processing = { status: 'queued', error: null }; ticket.version++;
    } else if (path === '/api/tickets' && method === 'POST') { const ticket = sampleItem(body.id); if (body.note) Object.assign(ticket, { note: body.note }); ticket.fields = { title: '', cinema: '', hall: '', seat: '', showtime: '', ...body.fields }; ticket.media.original.cloudStatus = options.cloud === false ? 'not_configured' : 'saved'; if (server.processing && ticket.media.original.cloudStatus === 'saved') ticket.processing.status = 'queued'; data.tickets.push(ticket); }
    else if (path.startsWith('/api/tickets/')) { const ticket = data.tickets.find(item => item.id === decodeURIComponent(path.split('/')[3])); if (!ticket) return respond(route, { detail: '不存在' }, 404); if (method === 'PATCH') { if ('note' in body) Object.assign(ticket, { note: body.note }); Object.assign(ticket.fields, body.fields); for (const key of Object.keys(body.fields ?? {})) ticket.fieldSources[key] = 'user'; if (body.originalAssetId || 'title' in (body.fields ?? {}) || 'showtime' in (body.fields ?? {})) { ticket.inputVersion++; if (server.processing) ticket.processing = { status: 'queued', error: null }; } } else if (method === 'DELETE') ticket.deletedAt = Date.now(); else return respond(route, {}, 404); ticket.version++; }
    else return respond(route, { detail: 'Not found' }, 404);
    if (body.originalAssetId) for (const [key, upload] of server.uploads) if (key.startsWith(server.user + '/') && upload.asset.assetId === body.originalAssetId) upload.status = 'attached';
    server.appliedOperations.add(`${server.user}/${body.operationId}`);
    server.revision++; return respond(route, { serverId: 'web-server', operationId: body.operationId, committedCursor: history().cursor });
  });
  return Object.assign(server, { hint });
}
async function openDevices(page: Page) {
  const shortcut = page.locator('.app-header').getByRole('link', { name: '账户与设备', exact: true });
  if (await shortcut.isVisible()) await shortcut.click();
  else { await page.getByRole('navigation').getByRole('link', { name: '我的', exact: true }).click(); await page.locator('.mine-settings').getByRole('link', { name: '账户与设备' }).click(); }
}
async function login(page: Page, email = 'a@example.test') { await page.getByLabel('邮箱地址', { exact: true }).fill(email); await page.getByLabel('密码', { exact: true }).fill(password); await page.getByRole('button', { name: '登录', exact: true }).click(); }

test('first visit walks through examples, saves a real cover preference, skips and replays per account', async ({ page }) => {
  const api = await mockApi(page, { user: 'a', empty: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tickets');
  const guide = page.getByRole('region', { name: '新手教学' });
  await expect(guide).toContainText('1 / 4');
  await expect(guide.getByText(/试加示例|示例已添加/)).toHaveCount(0);
  await expect(guide.locator('img')).toHaveCount(2);
  await expect(page.locator('.ticket-card')).toHaveCount(0);
  await guide.getByText('下一步').click();
  await guide.getByRole('radio', { name: '原票照片' }).click();
  await expect(guide.getByRole('radio', { name: '原票照片' })).toBeChecked();
  expect(api.coverPreferences.get('a')).toBe('original');
  await guide.getByText('上一步').click();
  await expect(guide).toContainText('1 / 4');
  for (let i = 0; i < 3; i++) await guide.getByText('下一步').click();
  await expect(guide.getByText(/试删示例|恢复示例/)).toHaveCount(0);
  await expect(guide).toContainText('长按');
  await guide.getByText('完成教学').click();
  await page.reload();
  await expect(page.getByText('你的第一张电影票')).toBeVisible();
  await expect(guide).toHaveCount(0);
  await page.getByRole('link', { name: '我的', exact: true }).click();
  await page.getByRole('link', { name: '新手教学' }).click();
  await guide.getByText('跳过教学').click();
  await expect(guide).toHaveCount(0);
  expect(api.requests.filter(req => req.path.startsWith('/api/tickets') && req.method !== 'GET')).toHaveLength(0);
  api.user = 'b';
  await page.reload();
  await expect(guide).toBeVisible();
  await guide.getByText('下一步').click();
  await expect(guide.getByRole('radio', { name: '电影海报' })).toBeChecked();
});

test('ticket details keep notes outside the disclosure and refresh from the title', async ({ page }) => {
  const api = await mockApi(page, { user: 'a', processing: true });
  await page.goto('/tickets/item-1');
  const extra = page.locator('.ticket-more');
  await expect(extra).toBeVisible();
  for (const target of ['.processing-panel', '.field-sources', '.storage-summary']) {
    await expect(extra.locator(target)).toBeHidden();
  }
  await page.getByRole('button', { name: '添加备注' }).click();
  const note = page.getByRole('textbox', { name: '备注' });
  const text = '票根日记\n<em>只作文本</em> 🎬';
  await note.fill(text);
  await page.getByRole('link', { name: '返回票夹' }).click();
  await page.getByRole('button', { name: '继续编辑' }).click();
  await expect(note).toHaveValue(text);
  await page.getByRole('button', { name: '保存备注' }).click();
  await expect(page.locator('.ticket-note p')).toHaveText(text);
  await expect(page.locator('.ticket-note em')).toHaveCount(0);
  expect(api.requests.find(req => req.method === 'PATCH')!.body.note).toBe(text);
  await page.reload();
  await expect(page.locator('.ticket-note p')).toHaveText(text);
  await page.locator('.detail-heading').getByRole('button', { name: '开始识别' }).click();
  await expect(page.locator('.detail-heading').getByRole('button', { name: '处理中…' })).toBeDisabled();
  await expect(page.locator('.ticket-note p')).toHaveText(text);
  await extra.locator('summary').click();
  for (const target of ['.processing-panel', '.field-sources', '.storage-summary']) {
    await expect(extra.locator(target)).toBeVisible();
  }
  await page.getByRole('button', { name: '编辑备注' }).click();
  await note.fill('');
  await page.getByRole('button', { name: '保存备注' }).click();
  await expect(page.getByRole('button', { name: '添加备注' })).toBeVisible();
});

test('editor creates a note and preserves it on a field-only edit', async ({ page }) => {
  const api = await mockApi(page, { user: 'a', empty: true });
  await page.goto('/tickets/new');
  await page.getByLabel('选择原票照片').setInputFiles({ name: 'note.png', mimeType: 'image/png', buffer: png });
  await page.getByLabel('备注', { exact: true }).fill('第一次在海边看电影');
  await page.getByRole('button', { name: '保存电影票' }).click();
  await expect(page.locator('.ticket-note p')).toHaveText('第一次在海边看电影');
  await page.getByRole('link', { name: '编辑电影票' }).click();
  await expect(page.getByLabel('备注', { exact: true })).toHaveValue('第一次在海边看电影');
  await page.getByLabel('影厅').fill('2 号厅');
  await page.getByRole('button', { name: '保存电影票' }).click();
  await expect(page.locator('.ticket-note p')).toHaveText('第一次在海边看电影');
  expect(api.requests.find(req => req.method === 'PATCH')!.body).not.toHaveProperty('note');
});

test('selection keeps decoded posters and originals mounted without moving or reloading the grid', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  const poster = imageFixture(56, 180, 270);
  const first = sampleItem('poster-ticket');
  first.createdAt = 200;
  first.media.poster = { ...poster.asset, source: posterSource() };
  first.processing.status = 'ready';
  api.data.set('a', { tickets: [first, sampleItem('original-ticket')] });
  await servePoster(page, poster);
  await page.setViewportSize({ width: 1280, height: 1100 });
  await page.goto('/tickets');
  const grid = page.locator('.ticket-grid');
  const images = grid.locator('img');
  await expect(images).toHaveCount(2);
  await expect(page.getByRole('region', { name: '新手教学' })).toBeVisible();
  for (const view of ['海报视图', '列表视图']) {
    await page.getByRole('button', { name: view, exact: true }).click();
    await images.evaluateAll(nodes => Promise.all(nodes.map(node => (node as HTMLImageElement).decode())));
    const saved = await grid.evaluateHandle(root => {
      const observed = [...root.querySelectorAll('img')].map(img => ({ img, src: img.currentSrc, top: img.getBoundingClientRect().top }));
      const state = { observed, loads: 0, scroll: window.scrollY };
      for (const { img } of observed) img.addEventListener('load', () => state.loads++);
      return state;
    });
    const transfers = api.requests.filter(r => r.path.startsWith('/api/media/')).length;
    for (const action of ['选择', '勾选', '取消']) {
      if (action === '勾选') {
        // Click the visible checkmark without Playwright scrolling the entire tall card into view.
        const check = grid.locator('.select-ticket').first();
        const mark = (await check.locator('span').boundingBox())!;
        await page.mouse.click(mark.x + mark.width / 2, mark.y + mark.height / 2);
        await expect(check).toHaveAttribute('aria-pressed', 'true');
      } else await page.getByRole('button', { name: action, exact: true }).click();
      await expect(grid.getByRole('link')).toHaveCount(action === '取消' ? 2 : 0);
      await expect(images).toHaveCount(2);
      const result = await saved.evaluate(async state => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return {
          attached: state.observed.every(({ img, src }) => img.isConnected && img.complete && img.currentSrc === src),
          stationary: state.observed.every(({ img, top }) => Math.abs(img.getBoundingClientRect().top - top) < 1),
          loads: state.loads,
        };
      });
      const layout = await saved.evaluate(state => ({
        scroll: [state.scroll, window.scrollY],
        tops: state.observed.map(({ img, top }) => [top, img.getBoundingClientRect().top]),
      }));
      expect(result, JSON.stringify({ view, action, layout })).toEqual({ attached: true, stationary: true, loads: 0 });
    }
    await saved.dispose();
    expect(api.requests.filter(r => r.path.startsWith('/api/media/'))).toHaveLength(transfers);
  }
});

test('marquee and shift selections confirm exactly the displayed tickets, search clears the selection', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  api.data.set('a', { tickets: monthlyTickets().slice(0, 6) });
  await page.goto('/tickets');
  await page.getByRole('button', { name: '跳过教学' }).click();
  const choose = page.getByRole('button', { name: '选择', exact: true });
  await choose.click();
  const options = page.locator('.select-ticket');
  await options.nth(0).click();
  await options.nth(2).click({ modifiers: ['Shift'] });
  await expect(page.locator('[data-selected="true"]')).toHaveCount(3);
  await page.getByRole('searchbox').fill('影院 1');
  await expect(options).toHaveCount(0);
  await page.getByRole('searchbox').fill('');
  await choose.click();
  const first = (await options.nth(0).boundingBox())!;
  const second = (await options.nth(1).boundingBox())!;
  await page.mouse.move(first.x + 15, first.y + 18);
  await page.mouse.down();
  await page.mouse.move(second.x + 24, second.y + 40, { steps: 8 });
  await expect(page.locator('.selection-box')).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('[data-selected="true"]')).toHaveCount(2);
  const remove = page.getByRole('button', { name: '删除所选' });
  await remove.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('listitem')).toHaveCount(2);
  await dialog.getByText('取消', { exact: true }).click();
  expect(api.requests.some(req => req.path.includes('batch-delete'))).toBe(false);
  await remove.click();
  await dialog.getByText('确认删除').click();
  await expect(page.locator('.ticket-card')).toHaveCount(4);
  const deletion = api.requests.find(req => req.path.endsWith('/batch-delete'))!.body;
  expect(deletion.ticketIds).toEqual(['month-5', 'month-4']);
  expect(deletion.expectedVersions).toEqual({ 'month-5': 1, 'month-4': 1 });
  await expect(options).toHaveCount(0);
});

for (const batch of [false, true]) {
  test('a synced edit invalidates the open ' + (batch ? 'batch' : 'single') + ' delete confirmation', async ({ page }) => {
    const api = await mockApi(page, { user: 'a' });
    const tickets = monthlyTickets().slice(0, 2);
    api.data.set('a', { tickets });
    await page.goto('/tickets');
    await page.getByRole('button', { name: '跳过教学' }).click();
    if (batch) {
      await page.getByRole('button', { name: '选择', exact: true }).click();
      await page.locator('.select-ticket').first().click();
      await page.locator('.select-ticket').last().click();
      await page.getByRole('button', { name: '删除所选' }).click();
    } else {
      const first = page.locator('.ticket-card').first();
      await first.hover();
      await first.getByRole('button', { name: /快速删除/ }).click();
    }
    const dialog = page.getByRole('dialog');
    const confirm = dialog.getByRole('button', { name: '确认删除' });
    await expect(confirm).toBeEnabled();
    tickets[1].fields.title = '另一台设备修改后的片名';
    tickets[1].version++;
    api.revision++;
    await expect(confirm).toBeDisabled();
    await expect(dialog.getByRole('alert')).toContainText('重新核对');
    await dialog.getByRole('button', { name: '取消' }).click();
    expect(api.requests.some(req => req.method === 'DELETE' || req.path.endsWith('/batch-delete'))).toBe(false);
  });
}

test('long press and quick delete open a confirmation, never navigate or delete on cancel', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  await page.goto('/tickets');
  await page.getByRole('button', { name: '跳过教学' }).click();
  const card = page.locator('.ticket-card');
  await card.hover();
  await card.getByRole('button', { name: /快速删除/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('A 的电影票');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  const rect = (await card.boundingBox())!;
  await page.mouse.move(rect.x + 36, rect.y + 42);
  await page.mouse.down();
  await expect(dialog).toBeVisible();
  await page.mouse.up();
  await expect(page).toHaveURL(/\/tickets$/);
  expect(api.requests.some(req => req.method === 'DELETE')).toBe(false);
  await dialog.getByText('确认删除').click();
  await expect(card).toHaveCount(0);
  expect(api.requests.filter(req => req.method === 'DELETE')).toHaveLength(1);
  expect(api.requests.find(req => req.method === 'DELETE')!.body.expectedVersion).toBe(1);
});

test('a late save receipt cannot dismiss a note overwritten on another device', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  const ticket = { ...sampleItem(), note: '原备注' };
  api.data.set('a', { tickets: [ticket] });
  await page.goto('/tickets/item-1');
  for (const editor of [false, true]) {
    const draft = editor ? '编辑页修改' : '详情页修改';
    await page.getByRole(editor ? 'link' : 'button', { name: editor ? '编辑电影票' : '编辑备注' }).click();
    const note = page.getByRole('textbox', { name: '备注', exact: true });
    await note.fill(draft);
    let originalOperation = '';
    await page.route('**/api/tickets/item-1', async route => {
      const body = route.request().postDataJSON();
      originalOperation = body.operationId;
      const previous = ticket.note;
      ticket.note = body.note; ticket.version++; api.revision++;
      // Another device restores the previous text before we receive the acknowledgement.
      ticket.note = previous; ticket.version++; api.revision++;
      await route.fulfill({ json: { serverId: 'web-server', operationId: originalOperation, committedCursor: api.revision } });
    }, { times: 1 });
    const save = page.getByRole('button', { name: editor ? '保存电影票' : '保存备注' });
    await save.click();
    await expect(page.getByRole('button', { name: '保留我的草稿' })).toBeVisible();
    await expect(note).toHaveValue(draft);
    await page.getByRole('button', { name: '保留我的草稿' }).click();
    await save.click();
    await expect(page.locator('.ticket-note p')).toHaveText(draft);
    expect(api.requests.filter(r => r.method === 'PATCH').at(-1)!.body.operationId).not.toBe(originalOperation);
  }
  await page.getByRole('button', { name: '编辑备注' }).click();
  ticket.deletedAt = Date.now(); ticket.version++; api.revision++;
  await expect(page.getByRole('textbox', { name: '备注草稿' })).toHaveValue('编辑页修改');
});

test('conflicting and remotely deleted notes preserve the local draft', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  const ticket = { ...sampleItem(), note: '上次保存' };
  api.data.set('a', { tickets: [ticket] });
  await page.goto('/tickets/item-1');
  await page.getByRole('button', { name: '编辑备注' }).click();
  const note = page.getByRole('textbox', { name: '备注', exact: true });
  await note.fill('我的草稿');
  ticket.note = '另一台设备'; ticket.version++; api.revision++;
  await expect(page.getByRole('alert')).toContainText('另一台设备');
  await expect(page.getByRole('button', { name: '保存备注' })).toBeDisabled();
  await expect(note).toHaveValue('我的草稿');
  await page.getByRole('button', { name: '保留我的草稿' }).click();
  await page.getByRole('button', { name: '保存备注' }).click();
  await expect(page.locator('.ticket-note p')).toHaveText('我的草稿');
  expect(api.requests.find(request => request.method === 'PATCH')!.body.expectedNote).toBe('另一台设备');
  await page.getByRole('link', { name: '编辑电影票' }).click();
  await note.fill('编辑页草稿');
  ticket.note = '再次修改'; ticket.version++; api.revision++;
  await expect(page.getByRole('alert')).toContainText('再次修改');
  await expect(page.getByRole('button', { name: '保存电影票' })).toBeDisabled();
  await page.getByRole('button', { name: '使用最新备注' }).click();
  await expect(note).toHaveValue('再次修改');
  await page.getByRole('link', { name: '取消', exact: true }).click();
  await page.getByRole('button', { name: '编辑备注' }).click();
  await note.fill('原票删除后可复制');
  ticket.deletedAt = Date.now(); ticket.version++; api.revision++;
  await expect(page.getByRole('textbox', { name: '备注草稿' })).toHaveValue('原票删除后可复制');
  await expect(page.getByRole('button', { name: '保存备注' })).toHaveCount(0);
  await page.getByRole('link', { name: '返回票夹' }).click();
  await page.getByRole('button', { name: '继续编辑' }).click();
  await expect(page.getByRole('textbox', { name: '备注草稿' })).toHaveValue('原票删除后可复制');
});

test('guide preference retry remains accessible after skipping the walkthrough', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  let failed = false;
  await page.route('**/api/account/cover-preference', route => {
    if (route.request().method() === 'PUT' && !failed) {
      failed = true;
      return route.fulfill({ status: 503, json: { detail: '偏好未保存' } });
    }
    return route.fallback();
  });
  await page.goto('/tickets');
  await page.getByRole('button', { name: '下一步' }).click();
  await page.getByRole('radio', { name: '原票照片' }).click();
  await expect(page.getByRole('alert')).toContainText('偏好未保存');
  await page.getByRole('button', { name: '跳过教学' }).click();
  await page.getByRole('button', { name: '重试保存封面' }).click();
  await expect(page.getByText('封面偏好已保存')).toBeVisible();
  expect(api.coverPreferences.get('a')).toBe('original');
});

test('cancelling a drag restores the starting selection and long note errors disable save', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  api.data.set('a', { tickets: monthlyTickets().slice(0, 6) });
  await page.goto('/tickets');
  await page.getByRole('button', { name: '跳过教学' }).click();
  await page.getByRole('button', { name: '选择', exact: true }).click();
  const choices = page.locator('.select-ticket');
  await choices.nth(0).click();
  const box = (await choices.nth(1).boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 40, { steps: 4 });
  await expect(page.locator('[data-selected="true"]')).toHaveCount(2);
  await page.locator('.grid-interaction').dispatchEvent('pointercancel', { pointerType: 'mouse', pointerId: 1 });
  await page.mouse.up();
  await expect(page.locator('[data-selected="true"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: '录入电影票', exact: true }).click();
  const note = page.getByLabel('备注', { exact: true });
  await note.fill('长'.repeat(501));
  await expect(page.getByRole('alert')).toHaveText('备注最多 500 字。');
  await expect(page.getByRole('button', { name: '保存电影票' })).toBeDisabled();
  await note.fill('🎬'.repeat(500));
  await expect(page.getByRole('button', { name: '保存电影票' })).toBeEnabled();
});

test.describe('touch selection', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('touch scrolling cancels selection gestures and long press only asks for confirmation', async ({ page }) => {
    const api = await mockApi(page, { user: 'a' });
    api.data.set('a', { tickets: monthlyTickets() });
    await page.goto('/tickets');
    await page.getByRole('button', { name: '跳过教学' }).tap();
    await page.getByRole('button', { name: '选择', exact: true }).tap();
    const choices = page.locator('.select-ticket');
    await choices.first().tap();
    const touch = await page.context().newCDPSession(page);
    const point = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
      touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await point('touchStart', 260, 440);
    await point('touchMove', 240, 380);
    await point('touchMove', 235, 300);
    await point('touchEnd', 0, 0);
    await expect(page.locator('[data-selected="true"]')).toHaveCount(1);
    await page.getByRole('button', { name: '取消', exact: true }).tap();
    await page.evaluate(() => window.scrollTo(0, 0));
    const card = (await page.locator('.ticket-card').first().boundingBox())!;
    await point('touchStart', card.x + 28, card.y + 38);
    await expect(page.getByRole('dialog')).toContainText('删除这张电影票');
    await point('touchEnd', 0, 0);
    await page.getByRole('dialog').getByText('取消', { exact: true }).tap();
    await expect(page).toHaveURL(/\/tickets$/);
    expect(api.requests.some(request => request.method === 'DELETE')).toBe(false);
    await touch.detach();
  });
});

test('introduction and login stay separate and only the public introduction loads cinema artwork', async ({ page }) => {
  const api = await mockApi(page);
  const art: string[] = [];
  page.on('request', request => {
    if (/\/cinema\/.*\.webp/.test(request.url())) art.push(request.url());
  });
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
  await expect(page.locator('.introduction')).toHaveCount(0);
  expect(art).toHaveLength(0);
  await page.getByRole('link', { name: '产品介绍', exact: true }).click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(page.getByRole('heading', { name: /散场以后/ })).toBeVisible();
  await expect(page.locator('form, .keepsite-shell')).toHaveCount(0);
  await page.getByRole('button', { name: '写下感受' }).click();
  await expect(page.getByText('记下当时不想忘的事。')).toBeVisible();
  await page.getByRole('button', { name: '按月回看' }).click();
  await expect(page.locator('.intro-albums img')).toHaveCount(4);
  await page.getByRole('button', { name: '切换到傍晚插画' }).click();
  await expect(page.locator('.intro-art')).toHaveAttribute('data-evening', 'true');
  expect(api.requests.every(request => request.path === '/api/auth/session')).toBe(true);
  await page.getByRole('link', { name: '登录', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('button', { name: '以游客身份体验' })).toBeVisible();
  await page.goto('/');
  await expect(page.locator('.introduction')).toBeVisible();
  expect(art.length).toBeGreaterThan(0);
  api.user = 'a';
  await page.goto('/');
  await expect(page).toHaveURL(/\/tickets$/);
  await expect(page.locator('.journal-heading')).toBeVisible();
  await page.goto('/about');
  await expect(page.getByRole('link', { name: '打开我的票夹' })).toBeVisible();
  await expect(page.locator('.keepsite-shell')).toHaveCount(0);
});

test('ticket k stays readable on public pages and follows the library theme on its home link', async ({ page }) => {
  await mockApi(page);
  await page.addInitScript(() => localStorage.setItem('keepsite.appearance', 'dusk'));
  await page.goto('/about');
  await expect(page.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveAttribute('href', '/brand/ticket-k.svg');
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/brand/apple-touch-icon.png');
  // A missing public asset may return the SPA shell with HTTP 200. Verify actual image data.
  await page.evaluate(async () => {
    const icons = document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="apple-touch-icon"]');
    const urls = [...Array.from(icons, link => link.href), '/brand/keepsite.svg', '/brand/keepsite-light.svg'];
    await Promise.all(urls.map(src => {
      const image = new Image();
      image.src = src;
      return image.decode();
    }));
  });
  await expect(page.locator('.intro-nav .brand')).toHaveCSS('background-image', /\/brand\/keepsite\.svg/);
  await page.getByRole('link', { name: '登录', exact: true }).click();
  await expect(page.locator('.auth-story .brand')).toHaveCSS('background-image', /\/brand\/keepsite\.svg/);
  await login(page);
  const home = page.getByRole('link', { name: 'keepsite', exact: true });
  await expect(home).toHaveAttribute('href', '/tickets');
  await expect(home.locator('.brand')).toHaveCSS('background-image', /\/brand\/keepsite-light\.svg/);
  await page.getByRole('button', { name: '切换到日场' }).click();
  await expect(home.locator('.brand')).toHaveCSS('background-image', /\/brand\/keepsite\.svg/);
});

test('the introduction remains public while a session check is pending', async ({ page }) => {
  let release!: () => void;
  const sessionGate = new Promise<void>(resolve => { release = resolve; });
  const api = await mockApi(page, { user: 'a', sessionGate });
  try {
    await page.goto('/about');
    await expect(page.locator('.introduction')).toBeVisible();
    await expect(page.locator('form, .keepsite-shell')).toHaveCount(0);
    expect(api.requests.every(request => request.path === '/api/auth/session')).toBe(true);
  } finally { release(); }
  await expect(page.getByRole('link', { name: '打开我的票夹' })).toBeVisible();
});

test('personal month albums stack white prints, the full archive keeps year statistics', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  api.data.set('a', { tickets: monthlyTickets() });
  const art: string[] = [];
  page.on('request', request => { if (request.url().includes('/cinema/') && request.url().includes('webp')) art.push(request.url()); });
  await page.goto('/mine');
  await expect(page.locator('.album-grid .month-card')).toHaveCount(6);
  const prints = page.locator('.album-grid .month-card').first().locator('.month-photo');
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const details = await prints.evaluateAll(nodes => nodes.map(node => {
      const style = getComputedStyle(node);
      return [new DOMMatrix(style.transform).b, style.backgroundColor, parseFloat(style.paddingBottom) > parseFloat(style.paddingTop)];
    }));
    expect(details[0][0]).toBeLessThan(0);
    expect(details[1][0]).toBeGreaterThan(0);
    for (const entry of details) expect(entry.slice(1)).toEqual(['rgb(255, 255, 255)', true]);
  }
  await page.getByRole('link', { name: '按月回看' }).click();
  await expect(page.locator('.year-strip')).toHaveCount(1);
  await expect(page.locator('.month-card .month-numeral')).toHaveCount(7);
  await expect(page.locator('.album-grid')).toHaveCount(0);
  expect(art).toEqual([]);
});

test('only authorized poster images can be pinned; palette follows each film, toggles off and clears', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  const posters = [imageFixture(40, 120, 180), imageFixture(62420, 120, 180)];
  const films = ['海边', '山上', '私人纸票'].map((title, i) => {
    const t = sampleItem('movie-' + i);
    t.fields.title = title;
    if (i < 2) t.media.poster = { ...posters[i].asset, source: posterSource() };
    return t;
  });
  api.data.set('a', { tickets: films });
  for (const img of posters) await servePoster(page, img);
  const bg = page.locator('.poster-backdrop[data-ready="true"]');
  const picker = page.getByRole('button', { name: '票夹背景', exact: true });
  const open = (i: number) => page.locator('[data-ticket="movie-' + i + '"] a').click();
  const tone = () => bg.evaluate(el => getComputedStyle(el).getPropertyValue('--tone-0'));
  const art: string[] = [];
  page.on('request', request => { if (/\/cinema\/.*\.webp/.test(request.url())) art.push(request.url()); });
  await page.goto('/tickets');
  await expect(page.locator('.ticket-card img')).toHaveCount(3);
  await expect(bg).toHaveCount(0);
  await picker.click();
  await expect(page.getByRole('dialog').getByText('私人纸票')).toHaveCount(0);
  await page.getByRole('searchbox', { name: '搜索背景海报' }).fill('海边');
  await expect(page.getByRole('button', { name: '使用《山上》' })).toHaveCount(0);
  await page.getByRole('button', { name: '使用《海边》' }).click();
  await expect(bg).toHaveAttribute('data-mode', 'library');
  const sea = await tone();
  expect(sea).toMatch(/^rgb/);
  await page.reload();
  await expect(bg).toHaveAttribute('data-mode', 'library');
  expect(await tone()).toBe(sea);
  await open(1);
  await expect(bg).toHaveAttribute('data-mode', 'detail');
  expect(await tone()).not.toBe(sea);
  await page.getByRole('button', { name: '设为票夹背景' }).click();
  await page.getByRole('link', { name: '返回票夹' }).click();
  await expect(bg).toHaveAttribute('data-mode', 'library');
  expect(await tone()).not.toBe(sea);
  await open(2);
  await expect(page.getByRole('heading', { name: '私人纸票' })).toBeVisible();
  await expect(page.locator('.poster-backdrop')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '设为票夹背景' })).toHaveCount(0);
  await page.getByRole('link', { name: '返回票夹' }).click();
  await picker.click();
  await page.getByRole('checkbox', { name: '详情页跟随海报配色' }).uncheck();
  await page.getByRole('button', { name: '不使用背景' }).click();
  await expect(bg).toHaveCount(0);
  await open(0);
  await expect(page.getByRole('heading', { name: '海边' })).toBeVisible();
  await expect(page.locator('.poster-backdrop')).toHaveCount(0);
  expect(art).toHaveLength(0);
});

test('a stale tab cannot clear a pending choice, and removed posters and other accounts never show the old backdrop', async ({ page }) => {
  const api = await mockApi(page, { user: 'a', empty: true });
  const image = imageFixture(123, 120, 180);
  await servePoster(page, image);
  const first = sampleItem('later');
  first.media.poster = { ...image.asset, source: posterSource() };
  await page.goto('/tickets');
  await expect(page.locator('.journal-heading')).toBeVisible();
  const key = 'keepsite.backdrop.v1.a';
  await page.evaluate(key => {
    const value = JSON.stringify({ ticketId: 'later', follow: true });
    localStorage.setItem(key, value);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }));
  }, key);
  const bg = page.locator('.poster-backdrop');
  await expect(bg).toHaveCount(0);
  api.data.get('a')!.tickets.push(first); api.revision++;
  await expect(bg).toHaveAttribute('data-ready', 'true');
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), key)).toEqual({ ticketId: 'later', follow: true });
  api.data.set('b', { tickets: [structuredClone(first)] });
  // Let the session check announce B before the old workspace sees B's sync response.
  let release!: () => void;
  api.holdChanges = new Promise<void>(resolve => { release = resolve; });
  try {
    api.user = 'b';
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.locator('.keepsite-shell')).toHaveAttribute('data-user-id', 'b');
  } finally { release(); }
  await expect(page.locator('.ticket-card')).toHaveCount(1);
  await expect(page.locator('.ticket-card img').first()).toBeVisible();
  await expect(bg).toHaveCount(0);
  await page.getByRole('button', { name: '退出登录', exact: true }).click();
  await login(page);
  await expect(page.locator('.keepsite-shell')).toHaveAttribute('data-user-id', 'a');
  await expect(bg).toHaveAttribute('data-ready', 'true');
  await page.reload();
  await expect(bg).toHaveAttribute('data-ready', 'true');
  first.media.poster = null; first.version++; api.revision++;
  await expect(bg).toHaveCount(0);
  await page.getByRole('button', { name: '票夹背景', exact: true }).click();
  await expect(page.getByRole('button', { name: '不使用背景' })).toHaveAttribute('aria-pressed', 'true');
});

test('a sync response for another account clears the backdrop before the focus session check returns', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  const image = imageFixture(124, 120, 180);
  await servePoster(page, image);
  const ticket = sampleItem('pinned');
  ticket.media.poster = { ...image.asset, source: posterSource() };
  api.data.set('a', { tickets: [ticket] });
  await page.goto('/tickets');
  await page.getByRole('button', { name: '票夹背景', exact: true }).click();
  await page.locator('.backdrop-grid button').last().click();
  await expect(page.locator('.poster-backdrop')).toHaveAttribute('data-ready', 'true');

  let release!: () => void;
  const sessionGate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/auth/session', async route => {
    await sessionGate;
    await route.fallback().catch(() => {});
  });
  try {
    api.user = 'b';
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByText('登录状态已结束，请重新登录。')).toBeVisible();
    await expect(page.locator('.keepsite-shell, .poster-backdrop')).toHaveCount(0);
  } finally { release(); }
  await login(page, 'b@example.test');
  await expect(page.locator('.keepsite-shell')).toHaveAttribute('data-user-id', 'b');
  await expect(page.locator('.ticket-card img').first()).toBeVisible();
  await expect(page.locator('.poster-backdrop')).toHaveCount(0);
});

test('a broken pinned cover falls back to the plain library with retry and removal', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  const t = sampleItem('broken');
  const poster = imageFixture(334);
  t.media.poster = { ...poster.asset, source: posterSource() };
  api.data.set('a', { tickets: [t] });
  await page.route('**/api/media/' + poster.asset.sha256 + '**', route => route.fulfill({ status: 503, body: 'unavailable' }));
  await page.goto('/tickets');
  await page.getByRole('button', { name: '票夹背景', exact: true }).click();
  await page.locator('.backdrop-grid button').last().click();
  await expect(page.locator('.backdrop-warning')).toContainText('背景海报暂不可用');
  await servePoster(page, poster);
  await page.getByRole('button', { name: '重试背景' }).click();
  await expect(page.locator('.poster-backdrop')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('.backdrop-warning')).toHaveCount(0);
});

test('cinema theme persists, keyboard search and filtered shuffle restore the right control', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  const tickets = monthlyTickets().map((item, i) => ({ ...item, note: i === 5 ? '随笔' : '' }));
  api.data.set('a', { tickets });
  await page.goto('/tickets');
  await page.getByRole('button', { name: '跳过教学' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'day');
  await page.getByRole('button', { name: '切换到夜场' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dusk');
  await page.getByRole('button', { name: '切换到日场' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'day');
  await page.reload();
  await expect(page.getByRole('button', { name: '切换到夜场' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'day');
  await page.keyboard.press('/');
  await expect(page.getByRole('searchbox')).toBeFocused();
  await page.getByRole('searchbox').fill('影院 1');
  await page.locator('.filter-menu summary').click();
  await page.getByRole('button', { name: /有备注/ }).click();
  await expect(page.locator('.ticket-card')).toHaveCount(1);
  const shuffle = page.getByRole('button', { name: '随机回看' });
  await shuffle.click();
  await expect(page.getByRole('heading', { name: '观影记忆 5' })).toBeVisible();
  await page.getByRole('link', { name: '返回票夹' }).click();
  await expect(shuffle).toBeFocused();
  await expect(shuffle).toBeInViewport();
  await expect(page.getByRole('searchbox')).toHaveValue('影院 1');
  await expect(page.locator('.ticket-card')).toHaveCount(1);
  await page.getByRole('button', { name: '切换到夜场' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dusk');
});

test('screening calendar keeps a leap day filter and resets to the full month', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  api.data.set('a', { tickets: ['01', '29', '29'].map((day, index) => ({
    ...sampleItem('leap-' + index), fields: { ...sampleItem().fields, showtime: '2024-02-' + day + 'T18:30' },
  })) });
  await page.goto('/months/2024-02?origin=months');
  const calendar = page.getByRole('group', { name: '观影日历' });
  await expect(calendar.getByRole('button')).toHaveCount(29);
  const leap = calendar.getByRole('button', { name: '2月29日 · 2 场', exact: true });
  await leap.click();
  await expect(page.locator('.ticket-card')).toHaveCount(2);
  await page.locator('.ticket-card a').first().click();
  await page.getByRole('link', { name: '返回2024年2月' }).click();
  await expect(leap).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.locator('.ticket-card')).toHaveCount(2);
  await page.getByText('查看整月', { exact: true }).click();
  await expect(page.locator('.ticket-card')).toHaveCount(3);
  await page.getByRole('link', { name: '返回全部月份' }).click();
  await expect(page).toHaveURL(/\/months$/);
});

test('editor accepts image paste without prior button focus and validates file drops', async ({ page }) => {
  await mockApi(page, { user: 'a', empty: true });
  await page.goto('/tickets/new');
  await expect(page.getByRole('heading', { name: '录入电影票' })).toBeVisible();
  const action = async (mode: 'paste' | 'drop', count = 1) => page.evaluate(({ mode, count, bytes }) => {
    const transfer = new DataTransfer();
    for (let i = 0; i < count; i++) transfer.items.add(new File([new Uint8Array(bytes)], 'ticket-' + i + '.png', { type: 'image/png' }));
    if (mode === 'paste') {
      document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer }));
    } else {
      document.querySelector('.upload-card')!.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    }
  }, { mode, count, bytes: [...png] });
  await action('paste');
  const photo = page.getByRole('img', { name: '原票预览' });
  await expect(photo).toBeVisible();
  const old = await photo.getAttribute('src');
  await page.getByLabel('片名').focus();
  await action('paste');
  await expect(photo).toHaveAttribute('src', old!);
  await action('drop', 2);
  await expect(page.getByRole('alert')).toContainText('请一次选择一张');
  await expect(photo).toHaveAttribute('src', old!);
  await action('drop');
  await expect(photo).not.toHaveAttribute('src', old!);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('main navigation selects the devices page according to the visible layout', async ({ page }) => {
  await mockApi(page, { user: 'a' });
  const nav = page.getByRole('navigation', { name: '主导航' });
  const current = nav.locator('a[aria-current="page"]');
  const devices = nav.getByRole('link', { name: '账户与设备' });

  await page.goto('/tickets');
  await expect(current).toHaveText(['票夹']);
  await nav.getByRole('link', { name: '我的', exact: true }).click();
  await expect(current).toHaveText(['我的']);
  await devices.click();
  await expect(current).toHaveText(['账户与设备']);
  await page.reload();
  await expect(current).toHaveText(['账户与设备']);
  await page.goBack();
  await expect(current).toHaveText(['我的']);

  await page.setViewportSize({ width: 760, height: 900 });
  await expect(devices).toBeHidden();
  await page.getByRole('main').getByRole('link', { name: '账户与设备' }).click();
  await expect(page.getByRole('heading', { name: '账户与设备' })).toBeVisible();
  await expect(current).toHaveText(['我的']);
  await page.setViewportSize({ width: 761, height: 900 });
  await expect(current).toHaveText(['账户与设备']);
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(current).toHaveText(['我的']);
});

test.describe('monthly review', () => {
  test.use({ timezoneId: 'Asia/Macau' });

  async function prepareMonthlyLibrary(page: Page) {
    const api = await mockApi(page, { user: 'a' });
    const tickets = monthlyTickets();
    tickets.forEach((ticket, index) => { const fixture = imageFixture(index * 7000, 60, 80); ticket.media.original = fixture.asset; api.mediaBytes.set(fixture.asset.assetId, fixture.bytes); });
    api.data.set('a', { tickets });
  }

  for (const width of [360, 390, 768, 1280, 1440]) test(`responsive monthly pages at ${width}px`, async ({ page }, info) => {
    await prepareMonthlyLibrary(page);
    await page.setViewportSize({ width, height: 900 });
    const geometry = [];
    for (const [route, title] of [['/mine', '我的'], ['/months', '全部月份'], ['/months/2026-01', '2026年1月']]) {
      await page.goto(route);
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
      const bounds = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
        outside: [...document.querySelectorAll('body *')].map(node => ({ node: node.tagName, class: node.className, x: node.getBoundingClientRect().x, right: node.getBoundingClientRect().right }))
          .filter(box => box.right > innerWidth + 1 && box.x < innerWidth).slice(0, 16) }));
      if (bounds.scrollWidth > bounds.width) await page.screenshot({ path: info.outputPath(`overflow-${width}.png`), fullPage: true });
      expect(bounds.scrollWidth, JSON.stringify({ route, ...bounds })).toBeLessThanOrEqual(bounds.width);
      if (width === 390 || width === 768 || width === 1440) {
        await expect(page.locator('.ticket-image img').first()).toBeVisible();
        await page.screenshot({ path: info.outputPath(`${route.replaceAll('/', '-')}-${width}.png`), fullPage: true });
      }
      geometry.push({ route, width, ...await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, title: document.title })) });
    }
    await info.attach('responsive-geometry', { body: JSON.stringify(geometry, null, 2), contentType: 'application/json' });
  });

  test('account summary and complete history keep all months accessible', async ({ page }) => {
    await prepareMonthlyLibrary(page);
    await page.goto('/tickets');
    await page.getByRole('navigation').getByRole('link', { name: '我的', exact: true }).click();
    await expect(page.getByRole('heading', { name: '我的', exact: true })).toBeVisible();
    await expect(page.locator('.profile-stats')).toHaveText('14 张电影票 · 7 个观影月份');
    await expect(page.locator('.recent-tickets > li')).toHaveCount(10);
    await expect(page.locator('.recent-tickets h3').first()).toHaveText('观影记忆 13');
    await expect(page.locator('.month-card')).toHaveCount(6);
    await expect(page.locator('.month-card h3').first()).toHaveText('2026年7月');
    await expect(page.locator('.month-card a button,.recent-tickets a button')).toHaveCount(0);
    await page.getByRole('link', { name: '按月回看' }).click();
    await expect(page.locator('.month-card')).toHaveCount(7);
    await page.locator('.month-card').filter({ hasText: '2026年1月' }).click();
    await expect(page.locator('.ticket-card')).toHaveCount(2);
    await page.locator('.ticket-card').first().getByRole('link').click();
    await page.getByRole('link', { name: '返回2026年1月' }).click();
    await expect(page.getByRole('heading', { name: '2026年1月', exact: true })).toBeVisible();
  });

  test('filters stay local, do not move focus or history while typing, and survive detail edit cancel and refresh', async ({ page }) => {
    const api = await mockApi(page, { user: 'a' }); api.data.set('a', { tickets: monthlyTickets() });
    await page.goto('/tickets');
    await page.getByRole('searchbox').fill('影院 1');
    await page.getByRole('combobox', { name: '电影票排序' }).selectOption('oldest');
    await page.getByRole('navigation').getByRole('link', { name: '我的', exact: true }).click();
    await page.locator('.month-card').filter({ hasText: '2026年7月' }).click();
    await expect(page.getByRole('searchbox')).toHaveValue('');
    const history = await page.evaluate(() => window.history.length);
    await page.getByRole('searchbox').pressSequentially('记忆');
    await expect(page.getByRole('searchbox')).toBeFocused();
    expect(await page.evaluate(() => window.history.length)).toBe(history);
    await page.getByRole('combobox', { name: '电影票排序' }).selectOption('oldest');
    await page.locator('.ticket-card').first().getByRole('link').click();
    await page.reload();
    await page.getByRole('link', { name: '编辑电影票', exact: true }).click();
    await page.getByRole('link', { name: '取消', exact: true }).click();
    await page.getByRole('link', { name: '返回2026年7月' }).click();
    await expect(page.getByRole('heading', { name: '2026年7月', exact: true })).toBeVisible();
    await expect(page.getByRole('searchbox')).toHaveValue('记忆');
    await expect(page.getByRole('combobox', { name: '电影票排序' })).toHaveValue('oldest');
    await page.locator('.ticket-card').first().getByRole('link').click();
    await page.getByRole('link', { name: '编辑电影票', exact: true }).click();
    await page.getByRole('link', { name: '返回2026年7月' }).click();
    await expect(page.getByRole('searchbox')).toHaveValue('记忆');
    await page.locator('.ticket-card').first().getByRole('link').click();
    await page.goBack(); await expect(page.getByRole('searchbox')).toHaveValue('记忆');
    await page.goForward(); await page.getByRole('link', { name: '返回2026年7月' }).click();
    await page.getByRole('link', { name: '返回我的' }).click();
    await page.locator('.month-card').filter({ hasText: '2026年6月' }).click();
    await expect(page.getByRole('searchbox')).toHaveValue('');
    await expect(page.getByRole('combobox', { name: '电影票排序' })).toHaveValue('recent');
    await page.getByRole('navigation').getByRole('link', { name: '票夹', exact: true }).click();
    // Reload above creates a fresh account workspace; restore a library filter and verify its own round trip.
    await page.getByRole('searchbox').fill('影院 1');
    await page.getByRole('combobox', { name: '电影票排序' }).selectOption('oldest');
    await page.locator('.ticket-card').first().getByRole('link').click();
    await page.getByRole('link', { name: '编辑电影票', exact: true }).click();
    await page.getByRole('link', { name: '取消', exact: true }).click();
    await page.getByRole('link', { name: '返回票夹' }).click();
    await expect(page.getByRole('searchbox')).toHaveValue('影院 1');
    await expect(page.getByRole('combobox', { name: '电影票排序' })).toHaveValue('oldest');
  });

  test('legacy library aliases and encoded month keys remain usable on direct links and refresh', async ({ page }) => {
    const api = await mockApi(page, { user: 'a' }); api.data.set('a', { tickets: monthlyTickets() });
    for (const route of ['/tickets/', '/t%69ckets', '/tickets//', '/months/2026-%31%30']) {
      await page.goto(`${route}?search=影院+1&sort=oldest`);
      await expect(page.getByRole('searchbox')).toHaveValue('影院 1');
      await page.reload(); await expect(page.getByRole('combobox', { name: '电影票排序' })).toHaveValue('oldest');
      if (!route.startsWith('/months/')) {
        await page.locator('.ticket-card').first().getByRole('link').click();
        await page.getByRole('link', { name: '返回票夹' }).click();
        await expect(page.getByRole('searchbox')).toHaveValue('影院 1');
      } else await expect(page.getByRole('heading', { name: '2026年10月', exact: true })).toBeVisible();
    }
    await page.goto('/tickets/month-0/edit');
    await page.getByRole('link', { name: '取消', exact: true }).click();
    await expect(page).toHaveURL(/\/tickets\/month-0$/);
    await expect(page.getByRole('heading', { name: '观影记忆 0', exact: true })).toBeVisible();
  });

  test('date edits, last-ticket deletion and remote hints immediately recompute months', async ({ page }) => {
    const api = await mockApi(page, { user: 'a' });
    const first = sampleItem('october'), second = sampleItem('november'); second.fields.showtime = '2026-11-15T19:30';
    first.createdAt = second.createdAt = Date.parse('2026-09-30T20:00:00Z');
    api.data.set('a', { tickets: [first, second] }); await page.goto('/months/2026-10');
    await page.locator('.ticket-card').first().getByRole('link').click();
    await page.getByRole('link', { name: '编辑电影票', exact: true }).click();
    await page.getByLabel('放映时间').fill('2026-12-15T19:30');
    await page.getByRole('button', { name: '保存电影票', exact: true }).click();
    await page.getByRole('link', { name: '返回2026年10月' }).click();
    await expect(page.getByText('这个月份没有电影票', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: '返回我的' }).click();
    await expect(page.locator('.month-card h3')).toHaveText(['2026年12月', '2026年11月']);
    first.fields.showtime = ''; first.version++; api.revision++;
    await expect(page.locator('.month-card h3')).toHaveText(['2026年11月', '2026年10月']);
    const third = sampleItem('remote'); third.fields.showtime = '2027-01-01T00:00'; api.data.get('a')!.tickets.push(third); api.revision++;
    await expect(page.locator('.profile-stats')).toHaveText('3 张电影票 · 3 个观影月份');
    await page.locator('.month-card').filter({ hasText: '2027年1月' }).click();
    await page.locator('.ticket-card').getByRole('link').click();
    await page.getByRole('button', { name: '删除电影票', exact: true }).click();
    await page.getByRole('button', { name: '确认删除', exact: true }).click();
    await expect(page.getByText('这个月份没有电影票', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: '返回我的' }).click();
    await expect(page.locator('.profile-stats')).toHaveText('2 张电影票 · 2 个观影月份');
    expect(first.fields.showtime).toBe('');
  });

  test('initial reading, empty states and unavailable images stay clear and navigable', async ({ page }) => {
    let release!: () => void; const snapshotGate = new Promise<void>(resolve => { release = resolve; });
    const api = await mockApi(page, { user: 'a', empty: true, snapshotGate }); await page.goto('/mine');
    await expect(page.getByText('正在读取票夹…')).toBeVisible(); await expect(page.locator('.profile-stats')).toHaveCount(0);
    release(); await expect(page.getByText('还没有电影票', { exact: true })).toBeVisible();
    const ticket = sampleItem(); ticket.fields.showtime = ''; ticket.createdAt = Date.parse('2026-09-30T20:00:00Z');
    await page.route('**/api/media/*', route => route.fulfill({ status: 503, body: 'unavailable' }));
    api.data.get('a')!.tickets.push(ticket); api.revision++;
    await expect(page.locator('.month-card h3')).toHaveText(['2026年10月']);
    await expect(page.locator('.recent-tickets [data-media-status="error"]')).toHaveCount(1);
    await expect(page.locator('.month-card').getByText('封面暂不可用')).toBeVisible();
    const newer = sampleItem('newer'), ok = imageFixture(314);
    newer.fields.title = '可读取的预览'; newer.fields.showtime = ''; newer.createdAt = ticket.createdAt + 1000;
    newer.media.original = ok.asset;
    await servePoster(page, ok);
    api.data.get('a')!.tickets.push(newer); api.revision++;
    await expect(page.locator('.month-photo').first().locator('img')).toBeVisible();
    await expect(page.locator('.month-photo').nth(1).locator('[data-media-status="error"]')).toHaveCount(1);
    await expect(page.locator('.month-card').getByText('封面暂不可用')).toBeVisible();
    await expect(page.locator('.month-card button,.recent-tickets button')).toHaveCount(0);
    await page.locator('.month-card').click();
    await page.getByRole('searchbox').fill('无匹配');
    await expect(page.getByText('没有找到匹配的电影票', { exact: true })).toBeVisible();
    await expect(page.locator('.collection-count')).toHaveText('找到 0 张 · 共 2 张');
    await page.getByRole('button', { name: '清除搜索' }).click();
    await page.locator('.ticket-card').filter({ hasText: ticket.fields.title }).getByRole('link').click();
    await expect(page.getByRole('heading', { name: ticket.fields.title, exact: true })).toBeVisible();
  });

  test('new views share metadata and cached media, and account replacement clears their private state', async ({ page }) => {
    const api = await mockApi(page, { user: 'a' }); api.data.set('a', { tickets: monthlyTickets() });
    await page.goto('/mine');
    await expect(page.locator('.recent-tickets [data-media-status="cached"]').first()).toBeVisible();
    const snapshots = api.requests.filter(request => request.path === '/api/sync/snapshot').length;
    const downloads = api.requests.filter(request => request.path.endsWith('/download')).length;
    await page.getByRole('link', { name: '按月回看' }).click();
    await page.locator('.month-card').first().click();
    await expect(page.locator('.ticket-card img').first()).toBeVisible();
    await page.getByRole('link', { name: '返回全部月份' }).click();
    await expect(page.getByRole('heading', { name: '全部月份' })).toBeVisible();
    await page.getByRole('link', { name: '返回我的' }).click();
    expect(api.requests.filter(request => request.path === '/api/sync/snapshot')).toHaveLength(snapshots);
    expect(api.requests.filter(request => request.path.endsWith('/download'))).toHaveLength(downloads);
    expect(api.requests.some(request => request.path.includes('/collections') || request.path.includes('/months'))).toBe(false);
    api.data.set('b', { tickets: [] });
    await page.getByRole('button', { name: '退出登录' }).click(); await login(page, 'b@example.test');
    await page.getByRole('navigation').getByRole('link', { name: '我的', exact: true }).click();
    await expect(page.locator('.profile-summary')).toContainText('b@example.test');
    await expect(page.locator('.profile-stats')).toHaveText('0 张电影票 · 0 个观影月份');
    await expect(page.locator('.month-card,.recent-tickets')).toHaveCount(0);
    await expect(page.getByText('观影记忆 13', { exact: true })).toHaveCount(0);
  });

  test('keyboard links and larger text remain usable with long names and a short viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 600 });
    const user = 'LongName'.repeat(10), api = await mockApi(page, { user });
    const tickets = monthlyTickets(); tickets[0].fields.title = '长电影名称'.repeat(20); api.data.set(user, { tickets });
    await page.goto('/mine');
    await page.addStyleTag({ content: '.mine-page h1{font-size:64px}.profile-summary h2{font-size:44px}.profile-summary p{font-size:28px}.profile-stats{font-size:28px}.section-heading{font-size:40px}.month-card h3{font-size:32px}.recent-tickets h3{font-size:30px}' });
    await expect(page.locator('.profile-summary')).toContainText(user);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('link', { name: '按月回看' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: '全部月份', exact: true })).toBeVisible();
    await page.locator('.month-card').last().focus(); await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: '2026年1月', exact: true })).toBeVisible();
    await page.locator('.ticket-card').first().getByRole('link').focus(); await page.keyboard.press('Enter');
    await page.getByRole('link', { name: '返回2026年1月' }).focus(); await page.keyboard.press('Enter');
    await expect(page.getByRole('searchbox')).toBeVisible();
  });

  test('session expiry removes private month and profile views before another login', async ({ page }) => {
    const api = await mockApi(page, { user: 'a' }); api.data.set('a', { tickets: monthlyTickets() });
    await page.goto('/mine'); await expect(page.locator('.profile-stats')).toHaveText('14 张电影票 · 7 个观影月份');
    await page.route('**/api/sync/changes?**', route => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ detail: '会话已失效' }) }));
    api.data.get('a')!.tickets[0].version++; api.revision++;
    await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible();
    await expect(page.locator('.profile-summary,.month-card,.recent-tickets')).toHaveCount(0);
  });
});

for (const [zone, expected] of [['UTC', '2026年10月'], ['America/Los_Angeles', '2026年9月']]) test.describe(`monthly review timezone ${zone}`, () => {
  test.use({ timezoneId: zone });
  test('empty showtime falls back to the client month without changing its actual field', async ({ page }) => {
    const api = await mockApi(page, { user: 'a' }), ticket = sampleItem('fallback');
    ticket.fields.showtime = ''; ticket.createdAt = Date.parse('2026-10-01T02:00:00Z'); api.data.set('a', { tickets: [ticket] });
    await page.goto('/mine'); await expect(page.locator('.month-card h3')).toHaveText([expected]);
    await page.locator('.month-card').click(); await expect(page.getByRole('heading', { name: expected, exact: true })).toBeVisible();
    await expect(page.locator('.ticket-date')).toHaveText('日期待补充 · 按录入月份归档'); expect(ticket.fields.showtime).toBe('');
  });
});

test('Google-first account adds verified password access with inline errors and responsive fields', async ({ page }, info) => {
  const api = await mockApi(page, { user: 'a', google: true });
  api.accountMethods = { password: { linked: false, email: null }, google: { linked: true, email: 'a@gmail.test' } };
  await page.goto('/devices');
  const panel = page.getByRole('region', { name: '登录方式' });
  await expect(panel.getByText('Google：已绑定 · a@gmail.test')).toBeVisible();
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await expect(panel.getByText('Google 先登录时，请使用另一个可收验证码的邮箱设置密码。')).toBeVisible();
  for (const width of [360, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (width === 390 || width === 1280) await page.screenshot({ path: info.outputPath(`settings-${width}.png`), fullPage: true });
  }
  await panel.getByLabel('邮箱', { exact: true }).fill('password@example.test');
  await panel.getByLabel('设置密码').fill(password);
  await panel.getByRole('button', { name: '发送验证邮件' }).click();
  await expect(panel.getByRole('status')).toContainText('请查收验证邮件');
  await panel.getByRole('button', { name: '重新发送邮件验证码' }).click();
  await expect(panel.getByRole('status')).toContainText('验证码请求已提交');
  expect(api.requests.filter(request => request.path === '/api/auth/resend-code')).toHaveLength(1);
  await panel.getByLabel('邮件验证码').fill('wrong'); await panel.getByLabel('刚设置的密码').fill(password);
  await panel.getByRole('button', { name: '验证并添加' }).click();
  await expect(panel.getByRole('alert')).toHaveText('验证码不正确。');
  await expect(panel.getByLabel('刚设置的密码')).toHaveValue(password);
  await panel.getByLabel('邮件验证码').fill('123456'); await panel.getByRole('button', { name: '验证并添加' }).click();
  await expect(panel.getByText('邮箱密码：已添加 · password@example.test')).toBeVisible();
  const confirm = api.requests.find(request => request.path.endsWith('/password/confirm'))!;
  expect(confirm.headers['x-csrf-token']).toBe('csrf-a'); expect(confirm.body.password).toBe(password);
  await expect(page.getByText('This product uses the TMDB API but is not endorsed or certified by TMDB.', { exact: true })).toBeVisible();
});

test('password-first account binds Google and a used password identity remains a conflict', async ({ page }) => {
  const api = await mockApi(page, { user: 'a', google: true }); await page.goto('/devices');
  await page.getByRole('button', { name: '绑定 Google', exact: true }).click();
  await expect(page.getByText('Google：已绑定 · a@gmail.test')).toBeVisible();
  expect(api.requests.find(request => request.path.endsWith('/google/start'))!.headers['x-csrf-token']).toBe('csrf-a');
  api.accountMethods.password = { linked: false, email: null }; await page.reload();
  const panel = page.getByRole('region', { name: '登录方式' });
  await panel.getByRole('button', { name: '绑定已有邮箱密码', exact: true }).click();
  await panel.getByLabel('邮箱', { exact: true }).fill('used@example.test'); await panel.getByLabel('已有邮箱密码').fill(password);
  await panel.getByRole('button', { name: '验证已有邮箱并绑定' }).click();
  await expect(panel.getByRole('alert')).toHaveText('此登录方式已属于其他票夹。');
  await expect(panel.getByText('邮箱密码：未添加')).toBeVisible();
  await panel.getByLabel('邮箱', { exact: true }).fill('password@example.test'); await panel.getByLabel('已有邮箱密码').fill('WrongPassword123!');
  await panel.getByRole('button', { name: '验证已有邮箱并绑定' }).click();
  await expect(panel.getByRole('alert')).toHaveText('待绑定邮箱或密码不正确。');
  await expect(panel.getByLabel('已有邮箱密码')).toHaveValue('WrongPassword123!');
  await expect(page.locator('[data-authenticated="true"]')).toHaveAttribute('data-user-id', 'a');
  await expect(page).toHaveURL(/\/devices/);
});

test('all snapshot pages publish together and later hints transfer only changed records', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  api.data.set('a', { tickets: Array.from({ length: 201 }, (_, index) => sampleItem('ticket-' + index)) });
  let release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; }); let held = false;
  await page.route('**/api/sync/snapshot?**', async route => {
    if (new URL(route.request().url()).searchParams.has('pageToken') && !held) { held = true; await gate; }
    await route.fallback();
  });
  const bodies: { path: string; size: number }[] = [];
  page.on('response', async response => { if (response.url().includes('/api/sync/')) { try { bodies.push({ path: new URL(response.url()).pathname, size: (await response.body()).byteLength }); } catch {} } });
  await page.goto('/tickets'); await expect.poll(() => held).toBe(true);
  await expect(page.locator('.ticket-card')).toHaveCount(0);
  expect(api.requests.filter(request => request.path.startsWith('/api/media/'))).toHaveLength(0);
  release(); await expect(page.locator('.ticket-card')).toHaveCount(201);
  await expect.poll(() => bodies.filter(body => body.path.endsWith('/snapshot')).length).toBe(3);
  const initialBytes = bodies.filter(body => body.path.endsWith('/snapshot')).reduce((sum, body) => sum + body.size, 0);
  const before = bodies.length, snapshots = api.requests.filter(request => request.path.endsWith('/snapshot')).length;
  const ticket = api.data.get('a')!.tickets[0]; ticket.fields.title = '增量修改的一张电影票'; ticket.version++; api.revision++;
  await expect(page.getByText('增量修改的一张电影票', { exact: true })).toBeVisible();
  await expect.poll(() => bodies.length).toBeGreaterThan(before);
  const deltaBytes = bodies.slice(before).reduce((sum, body) => sum + body.size, 0);
  expect(deltaBytes).toBeLessThan(initialBytes / 10);
  expect(api.requests.filter(request => request.path.endsWith('/snapshot'))).toHaveLength(snapshots);
  expect(api.requests.some(request => request.path === '/api/state')).toBe(false);
  await page.clock.install(); const reads = api.requests.filter(request => request.path.endsWith('/changes')).length;
  api.hint(); await page.clock.runFor(200); expect(api.requests.filter(request => request.path.endsWith('/changes'))).toHaveLength(reads);
});

test('a remote tombstone preserves edited fields and the selected photo while disabling old-record save', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' }); await page.goto('/tickets/item-1/edit');
  await page.getByLabel('片名').fill('尚未提交的本地草稿');
  await page.getByLabel('选择原票照片').setInputFiles({ name: 'draft.png', mimeType: 'image/png', buffer: png });
  const preview = await page.getByAltText('原票预览').getAttribute('src'); expect(preview).toMatch(/^blob:/);
  const ticket = api.data.get('a')!.tickets[0]; ticket.deletedAt = Date.now(); ticket.version++; api.revision++;
  await expect(page.getByRole('alert')).toContainText('已被删除');
  await expect(page.getByLabel('片名')).toHaveValue('尚未提交的本地草稿');
  await expect(page.getByAltText('原票预览')).toHaveAttribute('src', preview!);
  await expect(page.getByRole('button', { name: '保存电影票' })).toBeDisabled();
  expect(api.requests.filter(request => request.method === 'PATCH')).toHaveLength(0);
});

test('peer inventory follows durable cache clearing, external eviction and the page toggle without stopping sync', async ({ page }) => {
  const api = await mockApi(page, { user: 'a', deviceSync: true }); await page.goto('/tickets');
  await expect(page.getByText('已校验并保存到本机缓存', { exact: true })).toBeVisible();
  await openDevices(page);
  await expect(page.getByTestId('peer-inventory')).toHaveAttribute('data-count', '1');
  await page.getByLabel('允许同账号页面互传图片').uncheck(); await expect(page.getByTestId('peer-status')).toHaveAttribute('data-enabled', 'false');
  const before = api.requests.filter(request => request.path.endsWith('/changes')).length;
  api.data.get('a')!.tickets[0].fields.title = '停用P2P仍同步'; api.data.get('a')!.tickets[0].version++; api.revision++;
  await expect.poll(() => api.requests.filter(request => request.path.endsWith('/changes')).length).toBeGreaterThan(before);
  await page.getByLabel('允许同账号页面互传图片').check(); await expect(page.getByTestId('peer-inventory')).toHaveAttribute('data-count', '1');
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('keepsite-media-cache-v1'); open.onsuccess = () => { const database = open.result, tx = database.transaction('media', 'readwrite'); tx.objectStore('media').clear(); tx.oncomplete = () => { database.close(); resolve(); }; tx.onerror = () => reject(tx.error); };
  }));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByTestId('peer-inventory')).toHaveAttribute('data-count', '0');
  expect(api.peerMessages.some(message => message.type === 'cache.patch' && message.remove.includes(pngHash))).toBe(true);
  await page.getByRole('link', { name: '票夹', exact: true }).click(); await expect(page.getByText('停用P2P仍同步', { exact: true })).toBeVisible();
  await expect(page.getByText('已校验并保存到本机缓存', { exact: true })).toBeVisible();
  await openDevices(page); await expect(page.getByTestId('peer-inventory')).toHaveAttribute('data-count', '1');
  await page.getByRole('button', { name: '清除本账号本机缓存', exact: true }).click(); await expect(page.getByTestId('peer-inventory')).toHaveAttribute('data-count', '0');
});

test('a quota-failed temporary image is never advertised as a peer source', async ({ page }) => {
  await page.addInitScript(() => { IDBObjectStore.prototype.put = function() { throw new DOMException('test quota', 'QuotaExceededError'); }; });
  const api = await mockApi(page, { user: 'a', deviceSync: true }); await page.goto('/tickets');
  await expect(page.getByText('本机缓存空间不足 · 当前仅临时展示', { exact: true })).toBeVisible();
  await openDevices(page);
  await expect(page.getByTestId('peer-status')).toHaveAttribute('data-enabled', 'true');
  await expect(page.getByTestId('peer-inventory')).toHaveAttribute('data-count', '0');
  expect(api.peerMessages.filter(message => message.type === 'cache.replace').every(message => message.assetIds.length === 0)).toBe(true);
  expect(api.peerMessages.filter(message => message.type === 'cache.patch').every(message => message.add.length === 0)).toBe(true);
});

test('online page controls and observed transport totals fit all supported viewport widths', async ({ page }, info) => {
  await mockApi(page, { user: 'a', deviceSync: true, peerName: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef' }); await page.goto('/tickets');
  await expect(page.getByText('已校验并保存到本机缓存', { exact: true })).toBeVisible();
  await openDevices(page); await expect(page.getByTestId('peer-inventory')).toHaveAttribute('data-count', '1');
  for (const width of [360, 390, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 }); await page.getByLabel('允许同账号页面互传图片').focus();
    await expect(page.getByLabel('允许同账号页面互传图片')).toBeFocused(); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await page.locator('.peer-toggle').evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    if (width > 1100) expect(await page.locator('.device-panels').evaluate(element => { const [cloud, cache] = [...element.querySelectorAll(':scope > .status-panel:not(.cover-controls):not(.account-methods):not(.tmdb-credits):not(.device-peer-panel)')].map(child => child.getBoundingClientRect()); const peers = element.querySelector('.device-peer-panel')!.getBoundingClientRect(); return peers.top >= Math.max(cloud.bottom, cache.bottom) && peers.width > cloud.width * 1.8; })).toBe(true);
    await page.screenshot({ path: info.outputPath(`devices-${width}.png`), fullPage: true });
  }
  await page.evaluate(() => { document.documentElement.style.zoom = '200%'; });
  await page.getByLabel('允许同账号页面互传图片').focus(); await page.keyboard.press('Space');
  await expect(page.getByTestId('peer-status')).toHaveAttribute('data-enabled', 'false');
  await page.keyboard.press('Space'); await expect(page.getByTestId('peer-status')).toHaveAttribute('data-enabled', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('devices-1440-zoom200.png'), fullPage: true });
});

test('session barrier blocks private pages and all business requests', async ({ page }) => {
  let release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; });
  const api = await mockApi(page, { sessionGate: gate }); await page.goto('/tickets/item-1');
  await expect(page.getByText('正在确认登录状态…')).toBeVisible(); await expect(page.locator('.keepsite-shell')).toHaveCount(0);
  expect(api.requests.every(request => request.path.startsWith('/api/auth/'))).toBeTruthy(); release();
  await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
  await expect(page).toHaveTitle('欢迎回来 · keepsite');
  await expect(page.locator('.auth-story .brand')).toHaveText('keepsite');
  await expect(page.getByRole('button', { name: 'Google 登录暂不可用' })).toBeDisabled();
  expect(await page.evaluate(() => (window as any).__legacyReads)).toBe(0);
});
test('new account starts empty and obsolete business routes are not mounted', async ({ page }) => {
  const api = await mockApi(page, { empty: true }); await page.goto('/login'); await login(page);
  await expect(page.getByRole('heading', { name: '你的第一张电影票' })).toBeVisible();
  await expect(page.locator('.phone-device,.keyboard-dock,.mobile-scroll')).toHaveCount(0);
  await page.goto('/explore'); await expect(page.getByRole('heading', { name: '电影票或页面不存在' })).toBeVisible();
  expect(api.requests.some(request => /community|shares|bootstrap|models/.test(request.path))).toBeFalsy();
});
test('registration verifies email and keeps invalid-code input for correction', async ({ page }) => {
  const api = await mockApi(page);
  await page.goto('/register');
  await page.getByLabel('邮箱地址', { exact: true }).fill('new@example.test');
  const field = page.getByLabel('设置密码', { exact: true });
  await expect(field).toHaveAttribute('minlength', '8');
  await expect(field).toHaveAttribute('maxlength', '128');
  await expect(page.locator('#password-help')).toContainText('不限制字符组合');
  await field.fill('abcdefg');
  await page.getByRole('button', { name: '创建账户', exact: true }).click();
  expect(api.requests.filter(request => request.path === '/api/auth/register')).toHaveLength(0);
  await field.fill(password);
  await page.getByRole('button', { name: '创建账户', exact: true }).click();
  await expect(page.getByRole('heading', { name: '验证你的邮箱' })).toBeVisible();
  await expect(page.getByLabel('邮箱地址', { exact: true })).toHaveValue('new@example.test');
  api.rejectVerification = true;
  await page.getByLabel('邮件验证码', { exact: true }).fill('long-code-ABC123');
  await page.getByRole('button', { name: '验证邮箱', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('验证码不正确');
  await expect(page.getByLabel('邮件验证码', { exact: true })).toHaveValue('long-code-ABC123');
  api.rejectVerification = false;
  await page.getByRole('button', { name: '验证邮箱', exact: true }).click();
  await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
  expect(api.requests.find(request => request.path === '/api/auth/verify-email')?.body.code).toBe('long-code-ABC123');
  expect(api.requests.every(request => request.path.startsWith('/api/auth/'))).toBeTruthy();
});

test('forgot-password and reset use real forms without trimming the password', async ({ page }) => {
  const api = await mockApi(page);
  await page.goto('/forgot-password');
  await page.getByLabel('邮箱地址', { exact: true }).fill('a@example.test');
  await page.getByRole('button', { name: '发送重置验证码', exact: true }).click();
  await expect(page.getByRole('heading', { name: '设置新密码' })).toBeVisible();
  await page.getByLabel('邮件验证码').fill('RESET-ABC');
  const replacement = '  NewExamplePassword456!  ';
  await page.getByLabel('设置密码').fill(replacement);
  await page.getByRole('button', { name: '更新密码', exact: true }).click();
  await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
  expect(api.requests.find(request => request.path === '/api/auth/reset-password')?.body.password).toBe(replacement);
});

test('unverified login routes to verification without exposing the collection', async ({ page }) => {
  const api = await mockApi(page);
  api.unverifiedLogin = true;
  await page.goto('/login');
  await login(page);
  await expect(page.getByRole('heading', { name: '验证你的邮箱' })).toBeVisible();
  await expect(page.locator('.keepsite-shell')).toHaveCount(0);
});

test('Cognito logout leaves an anonymous document before redirect and returns signed out', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  await page.goto('/tickets');
  await expect(page.getByRole('heading', { name: '电影', exact: true })).toBeVisible();
  const origin = new URL(page.url()).origin;
  const provider = 'https://keepsite.auth.ap-northeast-3.amazoncognito.com';
  api.logoutUrl = provider + '/logout?' + new URLSearchParams({ client_id: 'testclient123', logout_uri: origin + '/' });
  let beforeNavigation: { privateUI: boolean; pathname: string; message: boolean } | undefined;
  await page.exposeFunction('recordLogoutDocument', (snapshot: typeof beforeNavigation) => { beforeNavigation = snapshot; });
  await page.evaluate(() => {
    window.addEventListener('beforeunload', () => {
      void (window as any).recordLogoutDocument({ privateUI: !!document.querySelector('.keepsite-shell'),
        pathname: location.pathname, message: document.body.innerText.includes('已退出登录。') });
    }, { once: true });
  });
  await page.route(provider + '/logout?**', async route => {
    await route.fulfill({ status: 302, headers: { location: origin + '/' } });
  });
  await page.getByRole('button', { name: '退出登录', exact: true }).first().click();
  await expect.poll(() => beforeNavigation).toEqual({ privateUI: false, pathname: '/login', message: true });
  await expect(page).toHaveURL(origin + '/');
  await expect(page.locator('.introduction')).toBeVisible();
  await expect(page.locator('.keepsite-shell')).toHaveCount(0);
  await page.getByRole('link', { name: '登录', exact: true }).click();
  await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
  await expect(page.locator('.keepsite-shell')).toHaveCount(0);
  expect(api.user).toBe('');
});

test('an unsafe logout URL stays on the signed-out local page', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  api.logoutUrl = 'https://evil.example/logout';
  await page.goto('/tickets');
  await expect(page.getByRole('heading', { name: '电影', exact: true })).toBeVisible();
  const origin = new URL(page.url()).origin;
  const externalNavigations: string[] = [];
  await page.route('https://evil.example/**', async route => { externalNavigations.push(route.request().url()); await route.abort(); });
  await page.getByRole('button', { name: '退出登录', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
  await expect(page.getByText('已退出登录。', { exact: true })).toBeVisible();
  await expect(page.locator('.keepsite-shell')).toHaveCount(0);
  await expect(page).toHaveURL(origin + '/login');
  expect(externalNavigations).toEqual([]);
});

test('unconfigured authentication remains unavailable and cannot expose workspace', async ({ page }) => {
  const api = await mockApi(page, { configured: false });
  await page.goto('/login');
  await expect(page.getByRole('alert')).toContainText('登录服务暂时不可用');
  await expect(page.getByRole('button', { name: '登录', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '以游客身份体验' })).toHaveCount(0);
  await expect(page.locator('.keepsite-shell')).toHaveCount(0);
  expect(api.requests.every(request => request.path.startsWith('/api/auth/'))).toBeTruthy();
});

test('Google callback failure shows a fixed message and removes the error query', async ({ page }) => {
  await mockApi(page);
  await page.goto('/?auth_error=google_login_failed');
  await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
  await expect(page.getByText('Google 登录未完成，请重试。', { exact: true })).toBeVisible();
  await expect(page).not.toHaveURL(/auth_error/);
  await expect(page.locator('.keepsite-shell')).toHaveCount(0);
});

test('returning to a browser tab rechecks a session ended elsewhere', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  await page.goto('/tickets');
  await expect(page.getByRole('heading', { name: '电影', exact: true })).toBeVisible();
  api.user = '';
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
  await expect(page.locator('.keepsite-shell')).toHaveCount(0);
});


test('mobile collection preserves image proportions, searches and keeps its bottom navigation reachable', async ({ page }, info) => {
  const api = await mockApi(page, { user: 'a' });
  const images = [imageFixture(29, 180, 270), imageFixture(50, 270, 180)];
  api.data.set('a', { tickets: images.map((image, index) => ({ ...sampleItem(`visual-${index}`), fields: { ...sampleItem().fields, title: index ? '雨夜列车' : '海边来信', cinema: index ? '万达 IMAX' : '城市影院' }, media: { original: image.asset, poster: null } })) });
  for (const image of images) await page.route(`**/api/media/${image.asset.sha256}`, route => route.fulfill({ contentType: 'image/png', body: image.bytes }));
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/tickets');
  await expect(page.locator('.ticket-card img')).toHaveCount(2);
  const sizes = await page.locator('.ticket-card .ticket-image').evaluateAll(nodes => nodes.map(node => ({ width: node.clientWidth, height: node.clientHeight })));
  expect(sizes[0].height / sizes[0].width).toBeCloseTo(1.5, 1);
  expect(sizes[1].height / sizes[1].width).toBeCloseTo(2 / 3, 1);
  await expect(page.getByRole('navigation', { name: '主导航' })).toHaveCSS('position', 'fixed');
  await page.screenshot({ path: info.outputPath('mobile-collection.png'), fullPage: true });
  for (const query of ['雨夜', '雨车', 'yuyelieche', 'yylc', 'wd-IMAX', '列车 万达']) {
    await page.getByRole('searchbox').fill(query);
    await expect(page.locator('.ticket-card')).toHaveCount(1);
    await expect(page.locator('.ticket-card')).toContainText('雨夜列车');
  }
  await page.getByRole('searchbox').fill('不存在的电影');
  await expect(page.getByRole('heading', { name: '没有找到匹配的电影票' })).toBeVisible();
  await page.getByRole('button', { name: '清除搜索' }).click();
  await expect(page.locator('.ticket-card')).toHaveCount(2);
  await page.getByRole('navigation').getByRole('link', { name: '录入电影票' }).click();
  await expect(page.getByLabel('片名')).toBeVisible();
  await page.getByRole('navigation').getByRole('link', { name: '票夹', exact: true }).click();
  await expect(page.locator('.ticket-card')).toHaveCount(2);
  await page.setViewportSize({ width: 390, height: 450 });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const lastBottom = await page.locator('.ticket-card').evaluateAll(nodes => Math.max(...nodes.map(node => node.getBoundingClientRect().bottom)));
  const navTop = (await page.getByRole('navigation').boundingBox())!.y;
  expect(lastBottom).toBeLessThanOrEqual(navTop);
  await page.getByRole('navigation').getByRole('link', { name: '录入电影票' }).click();
  await page.getByRole('button', { name: '保存电影票', exact: true }).scrollIntoViewIfNeeded();
  const saveBox = (await page.getByRole('button', { name: '保存电影票', exact: true }).boundingBox())!;
  expect(saveBox.y + saveBox.height).toBeLessThanOrEqual((await page.getByRole('navigation').boundingBox())!.y);
});

test('six mixed-aspect covers form a masonry library and preserve sort and resize behavior', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  const shapes = [[180, 270], [180, 270], [270, 126], [250, 200], [290, 200], [300, 145]];
  const images = shapes.map(([width, height], index) => imageFixture(100 + index, width, height));
  api.data.set('a', { tickets: images.map((image, index) => ({ ...sampleItem(`masonry-${index}`), createdAt: 600 - index, fields: { ...sampleItem().fields, title: `电影 ${index + 1}` }, media: { original: image.asset, poster: null } })) });
  for (const image of images) await page.route(`**/api/media/${image.asset.sha256}`, route => route.fulfill({ contentType: 'image/png', body: image.bytes }));
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/tickets');
  await expect(page.locator('.ticket-card')).toHaveCount(6);
  await page.getByRole('button', { name: '跳过教学' }).click();
  await expect(page.locator('.ticket-card img')).toHaveCount(6);
  const contrasts = await page.evaluate(() => {
    const luminance = (color: string) => {
      const parts = color.match(/[\d.]+/g)!.slice(0, 3).map(Number).map(value => value / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
      return parts[0] * 0.2126 + parts[1] * 0.7152 + parts[2] * 0.0722;
    };
    const ratio = (foreground: string, background: string) => { const a = luminance(foreground), b = luminance(background); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05); };
    return [ratio(getComputedStyle(document.querySelector('.ticket-date')!).color, getComputedStyle(document.querySelector('.ticket-card > a')!).backgroundColor),
      ratio(getComputedStyle(document.querySelector('.collection-search input')!, '::placeholder').color, getComputedStyle(document.querySelector('.collection-search')!).backgroundColor)];
  });
  expect(Math.min(...contrasts)).toBeGreaterThanOrEqual(4.5);
  await expect.poll(async () => page.locator('.ticket-card > a').evaluateAll(nodes => {
    const boxes = nodes.map(node => node.getBoundingClientRect());
    return boxes[4].top < boxes[3].bottom && boxes[4].top >= boxes[2].bottom;
  })).toBe(true);
  await expect(page.locator('.ticket-card h2')).toHaveText(['电影 1', '电影 2', '电影 3', '电影 4', '电影 5', '电影 6']);
  await page.getByRole('combobox', { name: '电影票排序' }).selectOption('oldest');
  await expect(page.locator('.ticket-card h2').first()).toHaveText('电影 6');
  await page.getByRole('searchbox').fill('电影 4'); await expect(page.locator('.ticket-card')).toHaveCount(1);
  await page.getByRole('searchbox').fill(''); await expect(page.locator('.ticket-card')).toHaveCount(6);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect.poll(() => page.locator('.ticket-card > a').evaluateAll(nodes => {
      const boxes = nodes.map(node => node.getBoundingClientRect());
      return boxes.every((box, i) => boxes.every((other, j) => i === j || box.right <= other.left + 1 || other.right <= box.left + 1 || box.bottom <= other.top + 1 || other.bottom <= box.top + 1));
    })).toBe(true);
  }
});

test('authorized reference covers render in the real mobile collection', async ({ page }, info) => {
  test.skip(!process.env.KEEPSITE_VISUAL_ASSETS, 'Local user-authorized reference crops are not committed.');
  const directory = process.env.KEEPSITE_VISUAL_ASSETS!;
  const manifest = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8'));
  const api = await mockApi(page, { user: 'a' });
  const tickets = [];
  for (const [index, item] of manifest.entries()) {
    const bytes = await readFile(join(directory, item.file));
    const asset = { assetId: item.sha256, sha256: item.sha256, url: `/api/media/${item.sha256}`, mimeType: 'image/png', size: bytes.length, width: item.width, height: item.height, cloudStatus: 'saved' };
    tickets.push({ ...sampleItem(`reference-${index}`), createdAt: 600 - index, fields: { ...sampleItem().fields, title: item.title, showtime: item.showtime }, media: { original: asset, poster: null } });
    await page.route(`**/api/media/${asset.sha256}`, route => route.fulfill({ contentType: 'image/png', body: bytes }));
  }
  api.data.set('a', { tickets });
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/tickets');
  await expect(page.locator('.ticket-card')).toHaveCount(6);
  await page.getByRole('button', { name: '跳过教学' }).click();
  await expect(page.locator('.ticket-card [data-media-status="cached"]')).toHaveCount(6);
  await expect(page.getByRole('heading', { name: '电影', exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('reference-mobile.png') });
});

for (const width of [360, 390, 768, 1280, 1440]) {
  test(`ticket library and native editor fit ${width}px`, async ({ page }, info) => {
    await mockApi(page, { user: 'a' }); await page.setViewportSize({ width, height: 900 }); await page.goto('/tickets');
    await expect(page.getByRole('heading', { name: '电影', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    if (width >= 768) await expect(page.getByRole('navigation', { name: '主导航' })).not.toHaveCSS('position', 'fixed');
    await page.screenshot({ path: info.outputPath(`tickets-${width}.png`), fullPage: true });
    await page.getByRole('link', { name: '录入电影票', exact: true }).click();
    await expect(page.getByLabel('片名')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await expect(page.locator('.keyboard-dock,.phone-device')).toHaveCount(0);
    await page.getByLabel('片名').focus(); await expect(page.getByLabel('片名')).toBeFocused();
    if (width === 390 || width === 1440) { await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: info.outputPath(`editor-${width}.png`), fullPage: true }); }
  });
}
test('direct links, refresh, back and cloud status remain accurate', async ({ page }) => {
  await mockApi(page, { user: 'a', cloud: false }); await page.goto('/tickets/item-1');
  await expect(page.getByRole('heading', { name: 'A 的电影票' })).toBeVisible();
  await page.getByText('更多详细信息', { exact: true }).click();
  await expect(page.getByText('原票已保存到当前服务器，尚未云存')).toBeVisible();
  await expect(page.getByText('本机可用情况以图片下方的校验与缓存状态为准。')).toBeVisible();
  await page.reload(); await expect(page.getByRole('heading', { name: 'A 的电影票' })).toBeVisible();
  await page.getByRole('link', { name: '编辑电影票' }).click(); await page.goBack();
  await expect(page.getByRole('heading', { name: 'A 的电影票' })).toBeVisible();
  await openDevices(page);
  await expect(page.getByText('当前服务器未配置云存储。当前保存不具备云端恢复保障。')).toBeVisible();
});
test('upload with empty fields, field-only correction and deletion use the new contract', async ({ page }) => {
  const api = await mockApi(page, { user: 'a', empty: true }); await page.goto('/tickets/new');
  await page.getByLabel('选择原票照片').setInputFiles({ name: 'ticket.png', mimeType: 'image/png', buffer: png });
  await page.getByRole('button', { name: '保存电影票', exact: true }).click();
  await expect(page.getByRole('heading', { name: '待补充片名' })).toBeVisible();
  const create = api.requests.find(request => request.path === '/api/tickets' && request.method === 'POST')!;
  expect(create.body.fields).toEqual({}); expect(create.body.operationId).toBeTruthy();
  await page.getByRole('link', { name: '编辑电影票' }).click(); await page.getByLabel('片名').fill('新片名');
  await page.getByRole('button', { name: '保存电影票', exact: true }).click();
  await expect(page.getByRole('heading', { name: '新片名' })).toBeVisible();
  expect(api.requests.find(request => request.method === 'PATCH')?.body.fields).toEqual({ title: '新片名' });
  await page.getByRole('button', { name: '删除电影票', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible(); await page.getByRole('button', { name: '确认删除' }).click();
  await expect(page.getByRole('heading', { name: '你的第一张电影票' })).toBeVisible();
  expect(api.requests.find(request => request.method === 'DELETE')?.body.operationId).toBeTruthy();
});
test('same-account session renewal retains the draft and attaches the new CSRF token', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' }); await page.goto('/tickets/item-1/edit');
  await page.getByLabel('影院').fill('会话刷新后保留的影院');
  api.csrfToken = 'renewed'; await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(() => api.requests.filter(request => request.path === '/api/auth/session').length).toBeGreaterThan(1);
  await expect(page.getByLabel('影院')).toHaveValue('会话刷新后保留的影院');
  await page.getByRole('button', { name: '保存电影票', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'A 的电影票' })).toBeVisible();
  expect(api.requests.find(request => request.method === 'PATCH')?.headers['x-csrf-token']).toBe('renewed');
});
test('logout discards a late old-account state before another login', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' }); await page.goto('/tickets');
  await expect(page.getByRole('heading', { name: 'A 的电影票' })).toBeVisible();
  let release!: () => void; api.holdChanges = new Promise<void>(resolve => { release = resolve; });
  const before = api.requests.length; await page.getByRole('button', { name: '刷新票夹' }).click();
  await expect.poll(() => api.requests.length).toBeGreaterThan(before);
  await page.getByRole('button', { name: '退出登录' }).click(); await login(page, 'b@example.test'); release();
  await expect(page.locator('.keepsite-shell')).toHaveAttribute('data-user-id', 'b');
  await expect(page.getByRole('heading', { name: 'B 的电影票' })).toBeVisible();
  await expect(page.getByText('A 的电影票', { exact: true })).toHaveCount(0);
});
test('temporary photo URLs are released on replacement, navigation and logout', async ({ page }) => {
  await mockApi(page, { user: 'a' });
  await page.addInitScript(() => { const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL); (window as any).__urls = []; (window as any).__draftUrls = []; (window as any).__revoked = []; URL.createObjectURL = value => { const url = create(value); (window as any).__urls.push(url); if (value instanceof File) (window as any).__draftUrls.push(url); return url; }; URL.revokeObjectURL = url => { (window as any).__revoked.push(url); revoke(url); }; });
  await page.goto('/tickets/new');
  const select = () => page.getByLabel('选择原票照片').setInputFiles({ name: 'ticket.png', mimeType: 'image/png', buffer: png });
  await select(); await select(); await page.getByRole('link', { name: '取消', exact: true }).click();
  await page.getByRole('button', { name: '放弃修改' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__revoked.filter((url: string) => (window as any).__draftUrls.includes(url)).length)).toBe(2);
  await page.getByRole('link', { name: '录入电影票', exact: true }).click(); await select();
  await page.getByRole('button', { name: '退出登录' }).click();
  await page.getByRole('button', { name: '放弃修改' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__revoked.filter((url: string) => (window as any).__draftUrls.includes(url)).length)).toBe(3);
});

test('an authenticated state 401 removes all private UI', async ({ page }) => {
  await mockApi(page, { user: 'a' }); await page.goto('/tickets');
  await expect(page.getByRole('heading', { name: 'A 的电影票' })).toBeVisible();
  await page.route('**/api/sync/changes?**', route => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ detail: '会话结束' }) }));
  await page.getByRole('button', { name: '刷新票夹' }).click();
  await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible(); await expect(page.locator('.keepsite-shell')).toHaveCount(0);
});
test('an old in-flight delta cannot restore a deleted ticket', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' }); await page.clock.install(); await page.goto('/tickets/item-1');
  await expect(page.getByRole('heading', { name: 'A 的电影票' })).toBeVisible();
  let release!: () => void; api.holdChanges = new Promise<void>(resolve => { release = resolve; });
  const before = api.requests.filter(request => request.path === '/api/sync/changes').length;
  await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await expect.poll(() => api.requests.filter(request => request.path === '/api/sync/changes').length).toBeGreaterThan(before);
  await page.getByRole('button', { name: '删除电影票', exact: true }).click(); await page.getByRole('button', { name: '确认删除' }).click();
  release(); await expect(page.getByRole('heading', { name: '你的第一张电影票' })).toBeVisible();
  await expect(page.getByText('A 的电影票', { exact: true })).toHaveCount(0);
});

async function cacheEntries(page: Page): Promise<{ accountId: string; sha256: string }[]> {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('keepsite-media-cache-v1', 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const database = open.result;
      if (!database.objectStoreNames.contains('media')) { database.close(); resolve([]); return; }
      const request = database.transaction('media').objectStore('media').getAll();
      request.onsuccess = () => { const entries = request.result.map((record: any) => ({ accountId: record.accountId, sha256: record.sha256 })); database.close(); resolve(entries); };
      request.onerror = () => { database.close(); reject(request.error); };
    };
  }));
}
const imageReads = (api: Awaited<ReturnType<typeof mockApi>>) => api.requests.filter(request => /^\/api\/media\/[a-f0-9]{64}$/.test(request.path)).length;

test('verified cache survives reload and clearing recovers from the server only on the next read', async ({ page }, info) => {
  const api = await mockApi(page, { user: 'a' }); await page.goto('/tickets');
  await expect(page.locator('.media-availability').first()).toContainText('已校验');
  const firstReads = imageReads(api); expect(firstReads).toBe(1);
  await page.reload(); await expect(page.locator('.media-availability').first()).toContainText('本机缓存可用');
  expect(imageReads(api)).toBe(firstReads);
  await openDevices(page);
  await expect(page.getByText(/本账号已存 1 张图片/)).toBeVisible();
  await page.screenshot({ path: info.outputPath('cache-desktop-1440.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.screenshot({ path: info.outputPath('cache-mobile-390.png'), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: '清除本账号本机缓存' }).click();
  await expect(page.getByText(/本账号已存 0 张图片/)).toBeVisible();
  expect(await cacheEntries(page)).toEqual([]); expect(imageReads(api)).toBe(firstReads);
  await page.getByRole('link', { name: '票夹', exact: true }).click();
  await expect(page.locator('.media-availability').first()).toContainText('已校验');
  expect(imageReads(api)).toBe(firstReads + 1);
});
test('equal hashes remain isolated across accounts and clearing B keeps A cache', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' }); await page.goto('/tickets');
  await expect(page.locator('.media-availability').first()).toContainText('已校验');
  await page.getByRole('button', { name: '退出登录' }).click(); await login(page, 'b@example.test');
  await expect(page.locator('.media-availability').first()).toContainText('已校验');
  expect(imageReads(api)).toBe(2);
  expect((await cacheEntries(page)).map(entry => entry.accountId).sort()).toEqual(['a', 'b']);
  await openDevices(page); await page.getByRole('button', { name: '清除本账号本机缓存' }).click();
  await expect(page.getByText(/本账号已存 0 张图片/)).toBeVisible();
  expect((await cacheEntries(page)).map(entry => entry.accountId)).toEqual(['a']);
});
test('quota exhaustion still displays the verified cloud image without claiming it is cached', async ({ page }) => {
  await mockApi(page, { user: 'a' });
  await page.addInitScript(() => { IDBObjectStore.prototype.put = function() { throw new DOMException('test quota', 'QuotaExceededError'); }; });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tickets');
  await expect(page.locator('.media-availability')).toContainText('本机缓存空间不足');
  await expect(page.locator('.media-availability')).toBeVisible();
  await page.goto('/tickets/item-1');
  await expect(page.locator('.ticket-image img')).toBeVisible();
  await expect(page.locator('.media-availability')).toContainText('本机缓存空间不足');
  expect(await cacheEntries(page)).toEqual([]);
  await page.goto('/tickets/new');
  await page.getByLabel('选择原票照片').setInputFiles({ name: 'quota.png', mimeType: 'image/png', buffer: png });
  await page.getByLabel('片名').fill('缓存不足也能保存');
  await page.getByRole('button', { name: '保存电影票', exact: true }).click();
  await expect(page.getByRole('heading', { name: '缓存不足也能保存' })).toBeVisible();
  await page.getByText('更多详细信息', { exact: true }).click();
  await expect(page.getByText('原票已保存到云端', { exact: true })).toBeVisible();
  await expect(page.locator('.media-availability')).toContainText('本机缓存空间不足');
});
test('unavailable browser storage does not prevent a verified temporary image', async ({ page }) => {
  await mockApi(page, { user: 'a' });
  await page.addInitScript(() => { indexedDB.open = () => { throw new DOMException('test denied', 'SecurityError'); }; });
  await page.goto('/tickets/item-1');
  await expect(page.locator('.ticket-image img')).toBeVisible();
  await expect(page.locator('.media-availability')).toContainText('本机缓存不可用');
});
test('a checksum mismatch is never displayed or marked cached', async ({ page }) => {
  await mockApi(page, { user: 'a' });
  await page.route('**/api/media/' + pngHash, route => route.fulfill({ contentType: 'image/png', body: Buffer.alloc(png.length) }));
  await page.goto('/tickets/item-1');
  await expect(page.locator('.media-availability')).toContainText('图片完整性校验失败');
  await expect(page.locator('.ticket-image img')).toHaveCount(0);
  expect(await cacheEntries(page)).toEqual([]);
});
test('logout during a download cannot write the old account cache', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let started = false;
  await page.route('**/api/media/' + pngHash, async route => { if (api.user === 'a') { started = true; await held; await route.fulfill({ contentType: 'image/png', body: png }).catch(() => {}); } else await route.fallback(); });
  await page.goto('/tickets'); await expect.poll(() => started).toBeTruthy();
  await page.getByRole('button', { name: '退出登录' }).click(); await login(page, 'b@example.test'); release();
  await expect(page.locator('.media-availability').first()).toContainText('已校验');
  expect((await cacheEntries(page)).map(entry => entry.accountId)).toEqual(['b']);
});
test('logout during SHA-256 cannot publish a stale URL or write the old cache', async ({ page }) => {
  await mockApi(page, { user: 'a' });
  await page.addInitScript(() => {
    const digest = crypto.subtle.digest.bind(crypto.subtle); let calls = 0;
    crypto.subtle.digest = async (algorithm, data) => { const result = await digest(algorithm, data); if (calls++ === 0) { (window as any).__digestStarted = true; await new Promise<void>(resolve => { (window as any).__releaseDigest = resolve; }); } return result; };
  });
  await page.goto('/tickets'); await expect.poll(() => page.evaluate(() => (window as any).__digestStarted)).toBeTruthy();
  await page.getByRole('button', { name: '退出登录' }).click(); await login(page, 'b@example.test');
  await page.evaluate(() => (window as any).__releaseDigest());
  await expect(page.locator('.media-availability').first()).toContainText('已校验');
  expect((await cacheEntries(page)).map(entry => entry.accountId)).toEqual(['b']);
});
test('deletion prunes only unreferenced account images and retains shared originals', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' }); const first = sampleItem('first'), second = sampleItem('second');
  api.data.set('a', { tickets: [first, second] }); await page.goto('/tickets');
  await expect(page.locator('.media-availability').first()).toContainText('已校验'); expect(await cacheEntries(page)).toHaveLength(1);
  await page.goto('/tickets/first'); await page.getByRole('button', { name: '删除电影票', exact: true }).click(); await page.getByRole('button', { name: '确认删除' }).click();
  await expect(page.locator('.ticket-card')).toHaveCount(1); expect(await cacheEntries(page)).toHaveLength(1);
  await page.goto('/tickets/second'); await page.getByRole('button', { name: '删除电影票', exact: true }).click(); await page.getByRole('button', { name: '确认删除' }).click();
  await expect(page.getByRole('heading', { name: '你的第一张电影票' })).toBeVisible();
  await expect.poll(() => cacheEntries(page)).toEqual([]);
});

test('focus and device status recheck storage eviction without redownloading an in-memory image', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' }); await page.goto('/tickets/item-1');
  await expect(page.locator('.media-availability')).toContainText('已校验'); const reads = imageReads(api);
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('keepsite-media-cache-v1', 1);
    open.onsuccess = () => { const database = open.result, tx = database.transaction('media', 'readwrite'); tx.objectStore('media').clear(); tx.oncomplete = () => { database.close(); resolve(); }; tx.onerror = () => reject(tx.error); };
  }));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.media-availability')).toContainText('本机缓存已被回收');
  await expect(page.locator('.ticket-image img')).toBeVisible(); expect(imageReads(api)).toBe(reads);
  await openDevices(page);
  await expect(page.getByText(/本账号已存 0 张图片/)).toBeVisible(); expect(imageReads(api)).toBe(reads);
});

test('a large library fetches only near-viewport images with at most four concurrent transfers', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  const images = Array.from({ length: 100 }, (_, index) => imageFixture(index + 1));
  api.data.set('a', { tickets: images.map((image, index) => ({ ...sampleItem(`many-${index}`), createdAt: 1000 - index, media: { original: image.asset, poster: null } })) });
  const byHash = new Map(images.map(image => [image.asset.sha256, image]));
  let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; }); let started = 0, active = 0, maximum = 0;
  const reads = new Map<string, number>();
  await page.addInitScript(() => { const revoke = URL.revokeObjectURL.bind(URL); (window as any).__releasedMedia = []; URL.revokeObjectURL = url => { (window as any).__releasedMedia.push(url); revoke(url); }; });
  await page.route('**/api/media/**', async route => {
    const path = new URL(route.request().url()).pathname, image = byHash.get(path.split('/')[3]);
    if (!image) return route.fallback();
    if (path.endsWith('/download')) return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ...image.asset, transport: 'server', expiresAt: Date.now() + 60000 }) });
    started++; active++; reads.set(image.asset.sha256, (reads.get(image.asset.sha256) ?? 0) + 1); maximum = Math.max(maximum, active); await held;
    try { await route.fulfill({ contentType: 'image/png', body: image.bytes }); } catch { /* Closed test page. */ } finally { active--; }
  });
  await page.goto('/tickets'); await expect.poll(() => started).toBe(4);
  expect(maximum).toBe(4); release();
  const eligible = await page.locator('.ticket-image').evaluateAll(nodes => nodes.filter(node => { const bounds = node.getBoundingClientRect(); return bounds.top < innerHeight + 200 && bounds.bottom > -200; }).length);
  await expect.poll(() => started).toBe(eligible); expect(started).toBeLessThan(100); expect(maximum).toBeLessThanOrEqual(4);
  await expect(page.locator('.media-availability').first()).toContainText('已校验');
  const firstUrl = await page.locator('.ticket-image img').first().getAttribute('src');
  await page.locator('.ticket-card').last().scrollIntoViewIfNeeded();
  await expect(page.locator('.media-availability').last()).toContainText('已校验');
  await expect.poll(() => page.evaluate(url => (window as any).__releasedMedia.includes(url), firstUrl)).toBeTruthy();
  await page.locator('.ticket-card').first().scrollIntoViewIfNeeded();
  await expect(page.locator('.media-availability').first()).toContainText('本机缓存可用');
  expect(reads.get(images[0].asset.sha256)).toBe(1);
});
test('a collapsed original photo is not downloaded until it is opened', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' }); const poster = imageFixture(123); const ticket = sampleItem(); ticket.media.poster = { ...poster.asset, source: posterSource() };
  api.data.set('a', { tickets: [ticket] });
  await page.route('**/api/media/' + poster.asset.sha256 + '**', route => new URL(route.request().url()).pathname.endsWith('/download')
    ? route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ...poster.asset, transport: 'server', expiresAt: Date.now() + 60000 }) })
    : route.fulfill({ contentType: 'image/png', body: poster.bytes }));
  await page.goto('/tickets/item-1'); await expect(page.locator('.media-availability').first()).toContainText('已校验');
  expect(api.requests.filter(request => request.path === media().url)).toHaveLength(0);
  await page.getByText('查看原票照片', { exact: true }).click();
  await expect(page.locator('.original-photo .media-availability')).toContainText('已校验');
  expect(api.requests.filter(request => request.path === media().url)).toHaveLength(1);
});
test('a corrupt cached blob is removed even when cloud retrieval also fails', async ({ page }) => {
  await mockApi(page, { user: 'a' }); await page.goto('/tickets'); await expect(page.locator('.media-availability').first()).toContainText('已校验');
  await openDevices(page);
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('keepsite-media-cache-v1', 1);
    open.onsuccess = () => { const database = open.result, tx = database.transaction('media', 'readwrite'), store = tx.objectStore('media'), request = store.openCursor();
      request.onsuccess = () => { const cursor = request.result; if (cursor) { const record = cursor.value; record.blob = new Blob([new Uint8Array(record.size)], { type: record.mimeType }); cursor.update(record); } };
      tx.oncomplete = () => { database.close(); resolve(); }; tx.onerror = () => reject(tx.error); };
  }));
  await page.route('**/api/media/' + pngHash, route => route.abort('failed'));
  await page.getByRole('link', { name: '票夹', exact: true }).click();
  await expect(page.locator('.media-availability').first()).toContainText('暂时无法连接服务');
  expect(await cacheEntries(page)).toEqual([]);
});

test('disabled processing reports configuration readiness while retaining manual editing', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' }); await page.goto('/tickets/item-1');
  await page.getByText('更多详细信息', { exact: true }).click();
  await expect(page.getByRole('region', { name: '自动处理' })).toContainText('处理配置未就绪');
  await expect(page.getByRole('button', { name: '开始识别' })).toBeDisabled();
  await page.getByRole('link', { name: '编辑电影票' }).click();
  await expect(page.getByText('处理配置未就绪，请配置服务端识别。', { exact: true })).toBeVisible();
  await expect(page.getByLabel('片名')).toBeEditable();
  expect(api.requests.some(request => request.path.endsWith('/process'))).toBeFalsy();
});
test('active processing advances in the library and catches up after a failed state request', async ({ page }) => {
  const api = await mockApi(page, { user: 'a', processing: true }); const ticket = sampleItem(); ticket.processing.status = 'queued';
  api.data.set('a', { tickets: [ticket] }); await page.clock.install(); await page.goto('/tickets');
  await expect(page.getByText('等待处理', { exact: true })).toBeVisible();
  await expect(page.locator('.media-availability')).toContainText('已校验');
  await expect(page.getByText('处理完成', { exact: true })).toHaveCount(0);
  ticket.processing.status = 'ocr'; ticket.version++; api.revision++;
  await page.clock.fastForward(4001); await expect(page.getByText('正在识别票面', { exact: true })).toBeVisible();
  const unavailable = (route: Route) => route.abort('failed'); await page.route('**/api/sync/changes?**', unavailable);
  ticket.processing.status = 'poster'; ticket.version++; api.revision++;
  await page.clock.fastForward(4001); await expect(page.getByRole('alert')).toContainText('暂时无法连接服务');
  ticket.processing.status = 'no_match'; ticket.version++; api.revision++;
  await page.unroute('**/api/sync/changes?**', unavailable); await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText('未找到可靠海报', { exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});
test('OCR updates untouched fields while preserving a local correction and an explicit clearing', async ({ page }) => {
  const api = await mockApi(page, { user: 'a', processing: true }); const ticket = sampleItem();
  ticket.fields = { title: '', cinema: '', hall: '', seat: '', showtime: '' };
  ticket.fieldSources = { title: 'empty', cinema: 'empty', hall: 'empty', seat: 'empty', showtime: 'empty' };
  ticket.processing.status = 'ocr'; api.data.set('a', { tickets: [ticket] });
  await page.clock.install(); await page.goto('/tickets/item-1/edit'); await page.getByLabel('片名').fill('用户修正的片名');
  ticket.fields = { title: '识别的片名', cinema: '识别的影院', hall: '3 号厅', seat: '5 排 6 座', showtime: '2026-10-22T19:30' };
  ticket.fieldSources = { title: 'ocr', cinema: 'ocr', hall: 'ocr', seat: 'ocr', showtime: 'ocr' };
  ticket.processing.status = 'poster'; ticket.version++; api.revision++;
  await page.clock.fastForward(4001);
  await expect(page.getByLabel('片名')).toHaveValue('用户修正的片名'); await expect(page.getByLabel('影院')).toHaveValue('识别的影院');
  await page.getByLabel('座位').fill(''); await page.getByRole('button', { name: '保存电影票', exact: true }).click();
  await expect(page.getByRole('heading', { name: '用户修正的片名' })).toBeVisible();
  const update = api.requests.find(request => request.method === 'PATCH')!;
  expect(update.body.fields).toEqual({ title: '用户修正的片名', seat: '' });
  expect(ticket.fieldSources.title).toBe('user'); expect(ticket.fieldSources.seat).toBe('user');
  ticket.processing.status = 'no_match'; ticket.fields.cinema = '后续识别的影院'; ticket.version++; api.revision++;
  await page.clock.fastForward(4001);
  await expect(page.getByRole('heading', { name: '用户修正的片名' })).toBeVisible();
  await page.getByText('更多详细信息', { exact: true }).click();
  await expect(page.locator('.field-sources dd').filter({ hasText: '未填写' })).toContainText('手动填写');
  await expect(page.locator('.field-sources dd').filter({ hasText: '后续识别的影院' })).toContainText('识别结果');
});
test('a failed task can be retried and a later failure starts a fresh operation', async ({ page }) => {
  const api = await mockApi(page, { user: 'a', processing: true }); const ticket = sampleItem(); ticket.processing = { status: 'failed', error: '识别暂时失败，请重试。' }; api.data.set('a', { tickets: [ticket] });
  await page.clock.install(); await page.goto('/tickets/item-1');
  await expect(page.getByRole('alert')).toContainText('识别暂时失败');
  await page.getByRole('button', { name: '重试处理', exact: true }).click(); await expect(page.getByRole('button', { name: '处理中…' })).toBeDisabled();
  const first = api.requests.find(request => request.path.endsWith('/process'))!; expect(first.body.operationId).toBeTruthy(); expect(first.headers['x-csrf-token']).toBe('csrf-a');
  ticket.processing = { status: 'failed', error: '海报保存失败，原票保留。' }; ticket.version++; api.revision++;
  await page.clock.fastForward(4001); await page.getByRole('button', { name: '重试处理', exact: true }).click();
  const requests = api.requests.filter(request => request.path.endsWith('/process')); expect(requests).toHaveLength(2); expect(requests[1].body.operationId).not.toBe(requests[0].body.operationId);
});
async function servePoster(page: Page, image: ReturnType<typeof imageFixture>) {
  await page.route('**/api/media/' + image.asset.sha256 + '**', route => new URL(route.request().url()).pathname.endsWith('/download')
    ? route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ...image.asset, transport: 'server', expiresAt: Date.now() + 60000 }) })
    : route.fulfill({ contentType: 'image/png', body: image.bytes }));
}
for (const recovery of ['focus', 'metadata'] as const) {
  test(`failed reference cleanup remains visible and retries on ${recovery} without a background loop`, async ({ page }) => {
    const api = await mockApi(page, { user: 'a' }), oldPoster = imageFixture(230), nextPoster = imageFixture(231);
    const first = sampleItem('first'), second = sampleItem('second');
    first.media.poster = { ...oldPoster.asset, source: posterSource('Old_poster.png') };
    second.media.poster = { ...nextPoster.asset, source: posterSource('Next_poster.png') };
    api.data.set('a', { tickets: [first, second] }); await servePoster(page, oldPoster); await servePoster(page, nextPoster);
    await page.goto('/tickets');
    await expect(page.locator('.media-availability')).toHaveText(['已校验并保存到本机缓存', '已校验并保存到本机缓存']);
    await expect.poll(async () => (await cacheEntries(page)).map(entry => entry.sha256)).toEqual([oldPoster.asset.sha256, nextPoster.asset.sha256].sort());
    await openDevices(page); await expect(page.getByText(/本账号已存 2 张图片/)).toBeVisible();
    await page.evaluate(() => {
      const open = IDBIndex.prototype.openCursor;
      (window as any).__pruneFault = { remaining: 1, attempts: 0 };
      IDBIndex.prototype.openCursor = function(...args) {
        if (this.name === 'accountId') {
          const fault = (window as any).__pruneFault; fault.attempts++;
          if (fault.remaining > 0) { fault.remaining--; throw new DOMException('Synthetic temporary IDB failure', 'UnknownError'); }
        }
        return open.apply(this, args);
      };
    });
    first.media.poster = { ...nextPoster.asset, source: posterSource('Next_poster.png') }; first.version++; api.revision++;
    await expect(page.getByText('无引用缓存清理未完成，返回页面或重新同步后会重试。', { exact: true })).toBeVisible();
    expect((await cacheEntries(page)).map(entry => entry.sha256)).toEqual([oldPoster.asset.sha256, nextPoster.asset.sha256].sort());
    expect(await page.evaluate(() => (window as any).__pruneFault.attempts)).toBe(1);
    if (recovery === 'focus') {
      // A failed explicit clear has priority over the earlier prune warning.
      await page.evaluate(() => { (window as any).__pruneFault.remaining = 1; });
      await page.getByRole('button', { name: '清除本账号本机缓存', exact: true }).click();
      await expect(page.getByText('本机缓存清理未完成，请重试。', { exact: true })).toBeVisible();
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    } else { first.fields.title = '同一媒体引用的新状态'; first.version++; api.revision++; }
    await expect.poll(async () => (await cacheEntries(page)).map(entry => entry.sha256)).toEqual([nextPoster.asset.sha256]);
    await expect(page.getByText('无引用缓存清理未完成，返回页面或重新同步后会重试。', { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__pruneFault.attempts)).toBe(recovery === 'focus' ? 3 : 2);
    if (recovery === 'focus') {
      await expect(page.getByText('本机缓存清理未完成，请重试。', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: '清除本账号本机缓存', exact: true }).click(); await expect.poll(() => cacheEntries(page)).toEqual([]);
      await expect(page.getByText('已清除本账号的本机缓存，云端记录和图片不受影响。', { exact: true })).toBeVisible();
    }
  });
}
test('old posters stay while processing and fall back on no-match or failure', async ({ page }) => {
  const api = await mockApi(page, { user: 'a', processing: true }); const oldPoster = imageFixture(201), nextPoster = imageFixture(202);
  const coverHash = () => page.locator('.ticket-image img').first().evaluate(async image => {
    const bytes = await (await fetch((image as HTMLImageElement).src)).arrayBuffer();
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await servePoster(page, oldPoster); await servePoster(page, nextPoster);
  await page.goto('/tickets/new');
  await page.getByLabel('选择原票照片').setInputFiles({ name: 'transition.png', mimeType: 'image/png', buffer: png });
  await page.getByLabel('片名').fill('海报切换验收');
  await page.getByRole('button', { name: '保存电影票', exact: true }).click();
  await expect(page.getByRole('heading', { name: '海报切换验收' })).toBeVisible();
  await page.getByText('更多详细信息', { exact: true }).click();
  await expect.poll(coverHash).toBe(pngHash);
  const ticket = api.data.get('a')!.tickets.find(item => item.fields.title === '海报切换验收')!;
  ticket.media.poster = { ...oldPoster.asset, source: posterSource('Old_poster.png') };
  ticket.processing.status = 'queued'; ticket.version++; api.revision++;
  await expect.poll(coverHash).toBe(oldPoster.asset.sha256);
  const oldUrl = await page.locator('.ticket-image img').first().getAttribute('src');
  ticket.processing.status = 'poster'; ticket.version++; api.revision++;
  await expect(page.getByText('正在查找海报', { exact: true })).toBeVisible(); await expect(page.locator('.ticket-image img').first()).toHaveAttribute('src', oldUrl!);
  ticket.media.poster = null; ticket.processing.status = 'no_match'; ticket.version++; api.revision++;
  await expect(page.getByText('没有找到可靠海报，使用原票作为封面。可以纠正片名后重试。')).toBeVisible();
  await expect(page.locator('.ticket-image img').first()).not.toHaveAttribute('src', oldUrl!);
  await expect(page.locator('.ticket-image img').first()).toHaveAttribute('src', /^blob:/);
  await expect(page.locator('.media-availability').first()).toContainText('已校验');
  const originalUrl = await page.locator('.ticket-image img').first().getAttribute('src');
  expect(await coverHash()).toBe(pngHash);
  await expect(page.locator('.poster-attribution')).toHaveCount(0);
  await expect.poll(async () => (await cacheEntries(page)).map(entry => entry.sha256)).toEqual([pngHash]);
  await page.getByRole('button', { name: '重试处理', exact: true }).click();
  await expect(page.getByText('等待处理', { exact: true })).toBeVisible();
  await expect(page.locator('.ticket-image img').first()).toHaveAttribute('src', originalUrl!);
  let releasePoster!: () => void;
  const waitingForPoster = new Promise<void>(resolve => { releasePoster = resolve; });
  await page.route('**/api/media/' + nextPoster.asset.sha256, async route => {
    await waitingForPoster;
    await route.fallback();
  });
  ticket.media.poster = { ...nextPoster.asset, source: { ...posterSource('New_poster.png'), author: '合成作者 <b>纯文本</b>' } };
  ticket.processing.status = 'ready'; ticket.version++; api.revision++;
  await expect(page.getByText('处理完成', { exact: true })).toBeVisible();
  await expect(page.locator('.detail-layout > div:first-child > .ticket-media img')).toHaveAttribute('src', originalUrl!);
  await expect(page.getByText('正在加载海报', { exact: true })).toBeVisible();
  expect(await page.locator('.cover-loading').evaluate(node => getComputedStyle(node, '::before').animationName)).toBe('none');
  releasePoster();
  await expect(page.locator('.ticket-image img').first()).not.toHaveAttribute('src', oldUrl!);
  await expect(page.locator('.ticket-image img').first()).not.toHaveAttribute('src', originalUrl!);
  await expect(page.locator('.ticket-image img').first()).toHaveAttribute('src', /^blob:/);
  await expect(page.getByRole('link', { name: 'Wikimedia Commons 来源页' })).toHaveAttribute('href', ticket.media.poster.source.sourcePage);
  await expect(page.getByRole('link', { name: 'CC BY-SA 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by-sa/4.0/');
  await expect(page.getByText('作者：合成作者 <b>纯文本</b>', { exact: true })).toBeVisible();
  await expect(page.locator('.poster-attribution b')).toHaveCount(0);
  await expect.poll(async () => (await cacheEntries(page)).map(entry => entry.sha256).sort()).toEqual([pngHash, nextPoster.asset.sha256].sort());
  const nextUrl = await page.locator('.ticket-image img').first().getAttribute('src');
  await page.getByRole('button', { name: '重新处理', exact: true }).click();
  await expect(page.getByText('等待处理', { exact: true })).toBeVisible();
  await expect(page.locator('.ticket-image img').first()).toHaveAttribute('src', nextUrl!);
  ticket.media.poster = null; ticket.processing = { status: 'failed', error: '合成海报处理失败' }; ticket.version++; api.revision++;
  await expect(page.getByText('处理失败', { exact: true })).toBeVisible();
  await expect(page.getByText('处理失败，原票照片仍被保留，可以稍后重试。')).toBeVisible();
  await expect(page.locator('.ticket-image img').first()).not.toHaveAttribute('src', nextUrl!);
  await expect(page.locator('.ticket-image img').first()).toHaveAttribute('src', /^blob:/);
  await expect(page.locator('.media-availability').first()).toContainText('已校验');
  expect(await coverHash()).toBe(pngHash);
  await expect(page.locator('.poster-attribution')).toHaveCount(0);
  await expect.poll(async () => (await cacheEntries(page)).map(entry => entry.sha256)).toEqual([pngHash]);
});
for (const width of [360, 390, 768, 1280, 1440]) {
  test(`processing and poster attribution remain readable at ${width}px`, async ({ page }, info) => {
    const api = await mockApi(page, { user: 'a', processing: true }); const poster = imageFixture(204), ticket = sampleItem();
    ticket.media.poster = { ...poster.asset, source: posterSource() }; ticket.processing.status = 'poster'; ticket.fieldSources.title = 'ocr';
    api.data.set('a', { tickets: [ticket] }); await servePoster(page, poster); await page.setViewportSize({ width, height: 1000 }); await page.goto('/tickets/item-1');
    await page.getByText('更多详细信息', { exact: true }).click();
    await expect(page.getByRole('region', { name: '自动处理' })).toContainText('正在查找海报');
    await expect(page.getByRole('link', { name: 'CC BY-SA 4.0' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await page.evaluate(() => window.scrollTo(0, 0));
    if (width === 390 || width === 1440) await page.screenshot({ path: info.outputPath(`processing-${width}.png`), fullPage: true });
  });
}

test('a manual value matching a concurrent OCR result still claims the user field source', async ({ page }) => {
  const api = await mockApi(page, { user: 'a', processing: true }); const ticket = sampleItem();
  ticket.fields.title = ''; ticket.fieldSources.title = 'empty'; ticket.processing.status = 'ocr'; api.data.set('a', { tickets: [ticket] });
  await page.clock.install(); await page.goto('/tickets/item-1/edit'); await page.getByLabel('片名').fill('用户手填 A');
  ticket.fields.title = '用户手填 A'; ticket.fieldSources.title = 'ocr'; ticket.processing.status = 'poster'; ticket.version++; api.revision++;
  await page.clock.fastForward(4001); await page.getByLabel('影院').fill('用户填写的影院');
  await expect(page.getByLabel('片名')).toHaveValue('用户手填 A');
  await page.getByRole('button', { name: '保存电影票', exact: true }).click();
  await expect(page.getByRole('heading', { name: '用户手填 A' })).toBeVisible();
  const update = api.requests.find(request => request.method === 'PATCH')!;
  expect(update.body.fields).toEqual({ title: '用户手填 A', cinema: '用户填写的影院' });
  expect(ticket.fieldSources.title).toBe('user');
  await page.getByText('更多详细信息', { exact: true }).click();
  await expect(page.locator('.field-sources dd').filter({ hasText: '用户手填 A' })).toContainText('手动填写');
});

test('explicitly clearing a new manual field preserves its user intent while untouched fields stay available to OCR', async ({ page }) => {
  const api = await mockApi(page, { user: 'a', empty: true, processing: true }); await page.goto('/tickets/new');
  await page.getByLabel('选择原票照片').setInputFiles({ name: 'manual-empty.png', mimeType: 'image/png', buffer: png });
  await page.getByLabel('片名').fill('临时手填'); await page.getByLabel('片名').fill('');
  await page.getByRole('button', { name: '保存电影票', exact: true }).click();
  await expect(page.getByRole('heading', { name: '待补充片名' })).toBeVisible();
  const created = api.requests.find(request => request.path === '/api/tickets' && request.method === 'POST')!;
  expect(created.body.fields).toEqual({ title: '' });
});

async function editorWidthDiagnostics(page: Page) {
  return page.evaluate(() => {
    const selectors = ['.ticket-editor-page', '.ticket-editor > fieldset', '.ticket-fields', 'input[type="datetime-local"]', '.ticket-editor-actions'];
    const snapshot = (element: HTMLElement) => {
      const box = element.getBoundingClientRect(), style = getComputedStyle(element);
      return { tag: element.tagName, class: element.className, type: element.getAttribute('type'), x: box.x, right: box.right, width: box.width,
        clientWidth: element.clientWidth, scrollWidth: element.scrollWidth, minWidth: style.minWidth, gridColumns: style.gridTemplateColumns,
        fontFamily: style.fontFamily, fontSize: style.fontSize, letterSpacing: style.letterSpacing };
    };
    return { innerWidth, clientWidth: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth,
      nodes: selectors.flatMap(selector => { const element = document.querySelector<HTMLElement>(selector); return element ? [{ selector, ...snapshot(element) }] : []; }),
      overflowNodes: [...document.querySelectorAll<HTMLElement>('.ticket-editor-page *')].filter(element => element.getBoundingClientRect().right > innerWidth + 1).slice(0, 12).map(snapshot) };
  });
}
test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus || page.isClosed()) return;
  if (await page.locator('.ticket-editor').count()) await info.attach('editor-width-diagnostics', { body: JSON.stringify(await editorWidthDiagnostics(page)), contentType: 'application/json' });
});

async function editorGeometry(page: Page) {
  return page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>('.ticket-editor-actions')!;
    const navigation = document.querySelector<HTMLElement>('.app-header nav')!;
    const bounds = bar.getBoundingClientRect();
    const nav = navigation.getBoundingClientRect();
    const fixedNav = getComputedStyle(navigation).position === 'fixed';
    const controls = [...bar.querySelectorAll<HTMLElement>('button, a')];
    const viewport = window.visualViewport;
    const visible = { top: viewport?.offsetTop ?? 0, left: viewport?.offsetLeft ?? 0,
      bottom: (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight), right: (viewport?.offsetLeft ?? 0) + (viewport?.width ?? innerWidth) };
    const inside = (box: DOMRect) => box.top >= visible.top - 1 && box.bottom <= visible.bottom + 1 && box.left >= visible.left - 1 && box.right <= visible.right + 1;
    const active = document.activeElement;
    const input = active instanceof HTMLInputElement && !!active.closest('.ticket-fields') ? active : null;
    const alert = document.querySelector<HTMLElement>('.ticket-editor-page [role="alert"]');
    const alertBox = alert?.getBoundingClientRect();
    const disjoint = (a: DOMRect, b: DOMRect) => a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom;
    const alertHit = alertBox && inside(alertBox) ? document.elementFromPoint(alertBox.x + alertBox.width / 2, alertBox.y + alertBox.height / 2) : null;
    const inputBox = input?.getBoundingClientRect();
    const hit = inputBox ? document.elementFromPoint(inputBox.x + inputBox.width / 2, inputBox.y + inputBox.height / 2) : null;
    return {
      top: bounds.top, bottom: bounds.bottom, height: bounds.height,
      viewport: visible, scale: viewport?.scale ?? 1,
      visible: inside(bounds),
      aboveNavigation: !fixedNav || bounds.bottom <= nav.top + 1,
      controlsVisible: controls.length === 2 && controls.every(control => {
        const box = control.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return inside(box) && !!hit && control.contains(hit);
      }),
      alert: alertBox?.toJSON(),
      alertVisible: !!alertBox && inside(alertBox),
      alertClear: !!alertBox && disjoint(alertBox, bounds) && (!fixedNav || disjoint(alertBox, nav)),
      alertHit: !!alertHit && !!alert?.contains(alertHit),
      compact: document.querySelector<HTMLElement>('.ticket-editor-page')!.dataset.compactActions === 'true',
      input: inputBox?.toJSON(),
      inputVisible: !!inputBox && inside(inputBox),
      inputClear: !!inputBox && (inputBox.right <= bounds.left || inputBox.left >= bounds.right || inputBox.bottom <= bounds.top || inputBox.top >= bounds.bottom),
      inputHit: !!hit && !!input?.contains(hit),
      overflow: document.documentElement.scrollWidth > innerWidth,
      scrollY,
    };
  });
}
async function expectEditorActions(page: Page) {
  await expect(page.locator('.ticket-editor-actions')).toHaveCount(1);
  await expect.poll(() => editorGeometry(page)).toMatchObject({ visible: true, aboveNavigation: true, controlsVisible: true, overflow: false });
}

test('editor action bar preserves busy protection, one submission and cancel targets', async ({ page }, info) => {
  const expectFeedback = async (message: string, scene: string) => {
    await expect(page.getByRole('alert')).toHaveText(message);
    await expect.poll(() => editorGeometry(page)).toMatchObject({ alertVisible: true, alertClear: true, alertHit: true });
    await info.attach(scene + '-geometry', { body: JSON.stringify(await editorGeometry(page)), contentType: 'application/json' });
    await page.screenshot({ path: info.outputPath(scene + '-viewport.png') });
  };
  const api = await mockApi(page, { user: 'a' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tickets/new');
  await page.getByRole('button', { name: '保存电影票', exact: true }).click();
  await expectFeedback('请先选择一张电影票照片。', 'missing-photo');
  await page.getByLabel('选择原票照片').setInputFiles({ name: 'ticket.png', mimeType: 'image/png', buffer: png });
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectEditorActions(page);
  expect((await editorGeometry(page)).scrollY).toBe(0);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let started = false;
  await page.route('**/api/tickets', async route => {
    if (route.request().method() === 'POST') { started = true; await gate; }
    await route.fallback();
  });
  await page.getByRole('button', { name: '保存电影票', exact: true }).click();
  await expect.poll(() => started).toBe(true);
  await expect(page.getByRole('button', { name: '正在保存…', exact: true })).toBeDisabled();
  await expect(page.getByRole('link', { name: '取消', exact: true })).toHaveAttribute('aria-disabled', 'true');
  await page.screenshot({ path: info.outputPath('busy.png') });
  await page.getByRole('link', { name: '取消', exact: true }).click({ force: true });
  await expect(page).toHaveURL(/\/tickets\/new$/);
  await page.evaluate(() => {
    document.querySelector<HTMLButtonElement>('.ticket-editor-actions button')!.click();
    document.querySelector<HTMLFormElement>('.ticket-editor')!.requestSubmit();
    document.querySelector<HTMLFormElement>('.ticket-editor')!.requestSubmit();
  });
  release();
  await expect(page).toHaveURL(/\/tickets\/[^/]+$/);
  expect(api.requests.filter(request => request.path === '/api/media' && request.method === 'POST')).toHaveLength(1);
  expect(api.requests.filter(request => request.path === '/api/tickets' && request.method === 'POST')).toHaveLength(1);
  expect(api.data.get('a')!.tickets).toHaveLength(2);
  await expect(page.locator('.ticket-editor-actions')).toHaveCount(0);
  await page.goto('/tickets/item-1/edit');
  await page.getByRole('button', { name: '保存电影票', exact: true }).click();
  await expectFeedback('尚未修改电影信息或原票。', 'unchanged-edit');
  await page.getByLabel('片名').fill('底栏编辑后回车保存');
  await page.getByLabel('片名').press('Enter');
  await expect(page).toHaveURL(/\/tickets\/item-1$/);
  expect(api.requests.filter(request => request.path === '/api/tickets/item-1' && request.method === 'PATCH')).toHaveLength(1);
  await page.goto('/tickets/item-1/edit');
  await page.getByRole('link', { name: '取消', exact: true }).click();
  await expect(page).toHaveURL(/\/tickets\/item-1$/);
  await page.goto('/tickets/new');
  await page.getByRole('link', { name: '取消', exact: true }).click();
  await expect(page).toHaveURL(/\/tickets$/);
  await expect(page.locator('.ticket-editor-actions')).toHaveCount(0);
});

test('editor action bar measures large text, navigation wrapping and error clearance across breakpoint', async ({ page }, info) => {
  await mockApi(page, { user: 'a' });
  await page.setViewportSize({ width: 760, height: 600 });
  await page.goto('/tickets/item-1/edit');
  await page.getByLabel('片名').fill('保留未保存修改');
  const message = '测试保存失败，草稿仍保留。请检查网络后重试。';
  await page.route('**/api/tickets/item-1', route => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ detail: message }) }));
  await page.getByRole('button', { name: '保存电影票', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText(message);
  await expect.poll(() => editorGeometry(page)).toMatchObject({ alertVisible: true, alertClear: true, alertHit: true });
  await page.evaluate(() => {
    const sizes = [...document.querySelectorAll<HTMLElement>('.ticket-editor-page *, .app-header nav *')].map(element => ({ element, size: parseFloat(getComputedStyle(element).fontSize) }));
    for (const { element, size } of sizes) element.style.fontSize = `${size * 2}px`;
  });
  for (const width of [760, 761, 390]) {
    await page.setViewportSize({ width, height: 600 });
    await expectEditorActions(page);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(async () => {
      const bar = await editorGeometry(page);
      const elements = await page.locator('.ticket-fields input[type="datetime-local"], .ticket-fields .form-error, .ticket-fields > .secondary-button').evaluateAll(nodes => nodes.map(node => { const rect = node.getBoundingClientRect(); return { top: rect.top, bottom: rect.bottom }; }));
      return elements.every(rect => rect.top >= 0 && rect.bottom <= bar.top);
    }).toBe(true);
    await page.screenshot({ path: info.outputPath(`large-text-error-${width}.png`) });
    await info.attach(`geometry-${width}`, { body: JSON.stringify(await editorGeometry(page)), contentType: 'application/json' });
  }
  await page.setViewportSize({ width: 390, height: 450 });
  for (const target of [page.getByLabel('放映时间'), page.getByRole('alert'), page.getByRole('button', { name: '核对保存结果，保留草稿' })]) {
    await target.evaluate(element => element.scrollIntoView({ block: 'start' }));
    await expectEditorActions(page);
    const box = await target.boundingBox();
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height).toBeLessThanOrEqual((await editorGeometry(page)).top);
  }
  await page.screenshot({ path: info.outputPath('large-text-error-390x450.png') });
  await expect(page.getByLabel('片名')).toHaveValue('保留未保存修改');
});

async function installEditorViewportFixture(page: Page) {
  // This platform fixture checks geometry/events, not a real system keyboard.
  await page.addInitScript(() => {
    const viewport = new EventTarget();
    const values: Record<string, number> = { offsetTop: 0, offsetLeft: 0, scale: 1 };
    for (const key of ['offsetTop', 'offsetLeft', 'scale', 'height', 'width']) {
      Object.defineProperty(viewport, key, { get: () => values[key] ?? (key === 'width' ? innerWidth : innerHeight) });
    }
    const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
    const add = viewport.addEventListener.bind(viewport), remove = viewport.removeEventListener.bind(viewport);
    viewport.addEventListener = (type, callback, options) => {
      if (callback) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type)!.add(callback); }
      add(type, callback, options);
    };
    viewport.removeEventListener = (type, callback, options) => { if (callback) listeners.get(type)?.delete(callback); remove(type, callback, options); };
    Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true });
    (window as any).__editorViewportFixture = {
      set(next: Record<string, number>, event: string) { Object.assign(values, next); viewport.dispatchEvent(new Event(event)); },
      count() { return [...listeners.values()].reduce((sum, callbacks) => sum + callbacks.size, 0); },
    };
  });
}
for (const mode of ['new', 'edit']) {
  test(`editor action bar follows synthetic visual viewport geometry ${mode}`, async ({ page }, info) => {
    await installEditorViewportFixture(page);
    const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
    await mockApi(page, { user: 'a' });
    await page.setViewportSize({ width: 412, height: 628 });
    await page.goto(mode === 'new' ? '/tickets/new' : '/tickets/item-1/edit');
    await expectEditorActions(page);
    const originalNav = await page.getByRole('navigation', { name: '主导航' }).boundingBox();
    const cases = [
      { name: 'nonzero-offset', event: 'resize', values: { height: 272, width: 412, offsetTop: 177.90, offsetLeft: 0, scale: 1 } },
      { name: 'pan', event: 'scroll', values: { offsetTop: 113.14 } },
      { name: 'zoom', event: 'resize', values: { height: 314, width: 206, offsetTop: 80, offsetLeft: 100, scale: 2 } },
      { name: 'zoom-pan', event: 'scroll', values: { offsetTop: 150, offsetLeft: 160 } },
      { name: 'restored', event: 'resize', values: { height: 628, width: 412, offsetTop: 0, offsetLeft: 0, scale: 1 } },
    ];
    for (const item of cases) {
      await page.evaluate(({ values, event }) => (window as any).__editorViewportFixture.set(values, event), item);
      await expectEditorActions(page);
      await expect.poll(async () => {
        const bar = await editorGeometry(page);
        return Math.abs(bar.bottom - Math.min(bar.viewport.bottom, originalNav!.y)) < 1;
      }).toBe(true);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect.poll(async () => {
        const last = await page.getByLabel('放映时间').boundingBox(), bar = await editorGeometry(page);
        return last!.y >= bar.viewport.top - 1 && last!.y + last!.height <= bar.top + 1;
      }).toBe(true);
      await page.screenshot({ path: info.outputPath(`synthetic-${mode}-${item.name}.png`) });
      await info.attach(item.name, { body: JSON.stringify(await editorGeometry(page)), contentType: 'application/json' });
    }
    expect(await page.getByRole('navigation', { name: '主导航' }).boundingBox()).toEqual(originalNav);
    expect(await page.evaluate(() => (window as any).__editorViewportFixture.count())).toBe(2);
    await page.evaluate(() => {
      (window as any).__editorViewportFixture.set({ height: 272, offsetTop: 177.90 }, 'resize');
      document.querySelector<HTMLAnchorElement>('.ticket-editor-actions a')!.click();
    });
    await expect(page.locator('.ticket-editor-actions')).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__editorViewportFixture.count())).toBe(0);
    await page.evaluate(() => (window as any).__editorViewportFixture.set({ height: 628, offsetTop: 0 }, 'scroll'));
    await page.getByRole('link', { name: '录入电影票', exact: true }).click();
    await expectEditorActions(page);
    expect(await page.evaluate(() => (window as any).__editorViewportFixture.count())).toBe(2);
    expect(errors).toEqual([]);
  });
}

test('editor action bar retains the native fallback without visualViewport', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'visualViewport', { value: undefined, configurable: true }));
  await mockApi(page, { user: 'a' });
  await page.setViewportSize({ width: 390, height: 450 }); await page.goto('/tickets/new');
  await expectEditorActions(page);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const last = await page.getByLabel('放映时间').boundingBox();
  expect(last!.y + last!.height).toBeLessThanOrEqual((await editorGeometry(page)).top + 1);
});

for (const mode of ['new', 'edit']) {
  test(`editor action bar shares a synthetic short viewport without hiding input ${mode}`, async ({ page }, info) => {
    await installEditorViewportFixture(page);
    const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
    await mockApi(page, { user: 'a' });
    await page.setViewportSize({ width: 732, height: 308 });
    await page.goto(mode === 'new' ? '/tickets/new' : '/tickets/item-1/edit');
    await page.getByLabel('片名').fill('横屏输入保持');
    const update = async (values: Record<string, number>, compact: boolean) => {
      await page.evaluate(values => (window as any).__editorViewportFixture.set(values, 'resize'), values);
      await expect.poll(async () => (await editorGeometry(page)).compact).toBe(compact);
      await expectEditorActions(page);
    };
    await update({ width: 732, height: 71.238, offsetTop: 53.714, offsetLeft: 0 }, true);
    const centerInput = async (name: string) => {
      const input = page.getByLabel(name);
      await input.focus();
      // A synthetic VV cannot trigger the browser's real IME panning; scroll explicitly.
      await input.evaluate(input => {
        const viewport = window.visualViewport!;
        window.scrollBy(0, input.getBoundingClientRect().top - viewport.offsetTop - 4);
      });
      await expect.poll(() => editorGeometry(page)).toMatchObject({ compact: true, inputVisible: true, inputClear: true, inputHit: true });
    };
    for (const name of ['片名', '座位', '放映时间']) await centerInput(name);
    await page.screenshot({ path: info.outputPath(`synthetic-compact-${mode}.png`) });
    await info.attach('compact-geometry', { body: JSON.stringify(await editorGeometry(page)), contentType: 'application/json' });
    const stable = await page.evaluate(async () => {
      const root = document.querySelector<HTMLElement>('.ticket-editor-page')!;
      const changes: string[] = [];
      const observer = new MutationObserver(records => changes.push(...records.map(() => root.dataset.compactActions ?? 'normal')));
      observer.observe(root, { attributes: true, attributeFilter: ['data-compact-actions'] });
      for (let index = 0; index < 20; index++) (window as any).__editorViewportFixture.set({}, index % 2 ? 'resize' : 'scroll');
      for (let index = 0; index < 10; index++) await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      observer.disconnect(); return changes;
    });
    expect(stable).toEqual([]);
    await centerInput('座位');
    await page.getByLabel('座位').press('End'); await page.getByLabel('座位').press('x');
    await expect(page.getByLabel('片名')).toHaveValue('横屏输入保持');
    await update({ width: 732, height: 308, offsetTop: 0 }, false);
    await expect(page.locator('.ticket-editor-page')).not.toHaveAttribute('data-compact-actions', 'true');
    await page.setViewportSize({ width: 390, height: 844 });
    await update({ width: 390, height: 844, offsetTop: 0 }, false);
    await expect(page.getByLabel('片名')).toHaveValue('横屏输入保持');
    await page.screenshot({ path: info.outputPath(`synthetic-compact-${mode}-restored.png`) });
    expect(errors).toEqual([]);
  });
}

test('native date intrinsic-width pressure stays inside the editor column', async ({ page }, info) => {
  await mockApi(page, { user: 'a' });
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto('/tickets/item-1/edit');
  const date = page.getByLabel('放映时间');
  const original = await date.inputValue();
  // Synthetic font pressure protects platform variation; it is not a Linux replay.
  await date.evaluate(input => { input.style.fontFamily = 'monospace'; input.style.fontSize = '30px'; input.style.letterSpacing = '2px'; });
  for (const width of [390, 360, 760, 761]) {
    await page.setViewportSize({ width, height: 600 });
    await expect.poll(() => page.evaluate(() => {
      const fieldset = document.querySelector('.ticket-editor > fieldset')!.getBoundingClientRect();
      const fields = document.querySelector('.ticket-fields')!.getBoundingClientRect();
      return document.documentElement.scrollWidth <= innerWidth && fields.left >= fieldset.left - 1 && fields.right <= fieldset.right + 1 &&
        [...document.querySelectorAll('.ticket-fields input')].every(input => { const rect = input.getBoundingClientRect(); return rect.left >= fields.left - 1 && rect.right <= fields.right + 1; });
    })).toBe(true);
    await date.focus(); await expect(date).toBeFocused();
    await expect(date).toHaveAttribute('type', 'datetime-local');
    await expect(date).toHaveValue(original);
    await info.attach(`native-date-pressure-${width}`, { body: JSON.stringify(await editorWidthDiagnostics(page)), contentType: 'application/json' });
    if (width === 390) await page.screenshot({ path: info.outputPath('native-date-pressure-390.png') });
  }
});


test('guest login failure stays next to the entry, retry and refresh keep the same six examples', async ({ page }) => {
  const api = await mockApi(page, { empty: true });
  await page.route('**/api/auth/guest', route => route.fulfill({ status: 429, json: { detail: '请稍后再试。' } }), { times: 1 });
  await page.goto('/tickets/missing');
  const enter = page.getByRole('button', { name: '以游客身份体验' });
  await enter.click();
  await expect(page.locator('.guest-entry').getByRole('alert')).toHaveText('请稍后再试。');
  await expect(page.locator('.keepsite-shell')).toHaveCount(0);
  await enter.click();
  await expect(page).toHaveURL(/\/tickets$/);
  await expect(page.getByRole('link', { name: '绑定邮箱保留电影票' })).toBeVisible();
  await expect(page.locator('.ticket-card')).toHaveCount(6);
  await page.reload();
  await expect(page.locator('.ticket-card')).toHaveCount(6);
  expect(api.requests.filter(request => request.path === '/api/auth/guest')).toHaveLength(1);
  await page.getByRole('link', { name: '录入电影票', exact: true }).click();
  await page.getByLabel('片名', { exact: true }).fill('保留草稿');
  await page.getByRole('button', { name: '退出登录' }).click();
  await page.getByRole('button', { name: '继续编辑' }).click();
  await page.getByRole('button', { name: '退出登录' }).click();
  await page.getByRole('button', { name: '放弃修改' }).click();
  await expect(page.getByRole('dialog')).toContainText('退出后无法找回未绑定的票夹');
  await page.getByRole('button', { name: '取消退出' }).click();
  await expect(page.getByLabel(/^片名/)).toHaveValue('保留草稿');
  expect(api.requests.filter(request => request.path === '/api/auth/logout')).toHaveLength(0);
});

test('guest Google conversion returns to sign-in without showing the old private workspace', async ({ page }) => {
  const api = await mockApi(page, { google: true, empty: true });
  await page.goto('/login');
  await page.getByRole('button', { name: '以游客身份体验' }).click();
  await page.getByRole('link', { name: '绑定邮箱或 Google 保留电影票' }).click();
  await page.getByRole('button', { name: '绑定 Google', exact: true }).click();
  await expect(page.getByText('票夹已保留，请使用刚绑定的方式登录。')).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator('.keepsite-shell')).toHaveCount(0);
  expect(api.requests.find(request => request.path.endsWith('/google/start'))!.headers['x-csrf-token']).toBe('csrf-guest');
});

test('guest can cancel logout during a pending save without losing the ticket', async ({ page }) => {
  const api = await mockApi(page, { user: 'guest' });
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/tickets/item-1', async route => {
    await hold;
    await route.fallback();
  });
  await page.goto('/tickets/item-1/edit');
  await page.getByLabel('片名').fill('游客保存');
  const pending = page.waitForRequest(request => request.method() === 'PATCH');
  await page.getByRole('button', { name: '保存电影票', exact: true }).click();
  await pending;
  try {
    await page.getByRole('button', { name: '退出登录' }).click();
    await expect(page.getByRole('dialog')).toContainText('建议等保存完成再退出');
    await page.getByRole('button', { name: '放弃修改' }).click();
    await expect(page.getByRole('dialog')).toContainText('退出后无法找回未绑定的票夹');
    await page.getByRole('button', { name: '取消退出' }).click();
  } finally { release(); }
  await expect(page.getByRole('heading', { name: '游客保存' })).toBeVisible();
  expect(api.requests.some(request => request.path === '/api/auth/logout')).toBe(false);
});

test('guest opens a sample wallet, sees expiry and verifies an email to keep it', async ({ page }) => {
  await mockApi(page, { empty: true, google: true });
  await page.goto('/login');
  await page.getByRole('button', { name: '以游客身份体验' }).click();
  await expect(page.locator('.ticket-card')).toHaveCount(6);
  await expect(page.locator('.ticket-card h2').first()).toHaveText('海边来信');
  await expect(page.getByText(/游客票夹将于/)).toBeVisible();
  await page.getByRole('button', { name: '退出登录' }).click();
  await expect(page.getByRole('dialog')).toContainText('退出后无法找回未绑定的票夹');
  await page.getByRole('button', { name: '取消退出' }).click();
  await page.getByRole('link', { name: '绑定邮箱或 Google 保留电影票' }).click();
  const accounts = page.getByRole('region', { name: '登录方式' });
  await accounts.getByLabel('邮箱', { exact: true }).fill('visitor@example.test');
  await accounts.getByLabel('设置密码').fill(password);
  await accounts.getByRole('button', { name: '发送验证邮件' }).click();
  await accounts.getByLabel('邮件验证码', { exact: true }).fill('123456');
  await accounts.getByLabel('刚设置的密码').fill(password);
  await accounts.getByRole('button', { name: '验证并添加' }).click();
  await expect(page.getByText('票夹已保留，请使用刚绑定的方式登录。')).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '以游客身份体验' }).click();
  await page.getByRole('link', { name: '我的', exact: true }).click();
  await page.getByRole('button', { name: '退出登录' }).click();
  await page.getByRole('button', { name: '确认退出游客票夹' }).click();
  await expect(page.getByText('已退出登录。', { exact: true })).toBeVisible();
});

test('cover preference waits for confirmation and original mode survives late posters and reload', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  const ticket = sampleItem(); const poster = imageFixture(240), next = imageFixture(241);
  ticket.media.poster = { ...poster.asset, source: posterSource() };
  api.data.set('a', { tickets: [ticket] }); await servePoster(page, poster); await servePoster(page, next);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/account/cover-preference', async route => { await gate; await route.fallback(); });
  await page.goto('/tickets/item-1');
  await expect(page.getByText('正在读取封面设置…').first()).toBeVisible();
  await expect(page.locator('.ticket-image img')).toHaveCount(0);
  release();
  await expect(page.locator('.ticket-image img').first()).toBeVisible();
  await openDevices(page);
  await page.getByRole('radio', { name: '原票照片' }).click();
  await expect(page.getByRole('radio', { name: '原票照片' })).toBeChecked();
  await page.goto('/tickets/item-1');
  const hash = () => page.locator('.ticket-image img').first().evaluate(async image => {
    const bytes = await (await fetch((image as HTMLImageElement).src)).arrayBuffer();
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
  });
  await expect(page.locator('.ticket-image img').first()).toBeVisible();
  await expect.poll(hash).toBe(pngHash);
  ticket.fields.title = '已收到新海报';
  ticket.media.poster = { ...next.asset, source: posterSource() }; ticket.version++; api.revision++;
  await expect(page.getByRole('heading', { name: '已收到新海报' })).toBeVisible();
  await expect.poll(hash).toBe(pngHash);
  await page.reload();
  await expect(page.locator('.ticket-image img').first()).toBeVisible();
  await expect.poll(hash).toBe(pngHash);
  const originalUrl = await page.locator('.ticket-image img').first().getAttribute('src');
  api.coverPreferences.set('a', 'poster');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.detail-layout > div:first-child > .ticket-media img')).not.toHaveAttribute('src', originalUrl!);
  await expect(page.locator('.detail-layout > div:first-child > .ticket-media img')).toBeVisible();
  await expect.poll(hash).toBe(next.asset.sha256);
});

test('unavailable poster falls back to original and retains failure feedback', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  const ticket = sampleItem(), poster = imageFixture(242);
  ticket.media.poster = { ...poster.asset, source: posterSource() }; api.data.set('a', { tickets: [ticket] });
  await page.route('**/api/media/' + poster.asset.sha256 + '**', route => route.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"海报文件不可用"}' }));
  await page.goto('/tickets/item-1');
  await expect(page.getByText(/海报不可用，已回退原票/)).toBeVisible();
  await expect(page.locator('.ticket-image img').first()).toBeVisible();
});


test('a verified but undecodable poster keeps the original visible', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  const ticket = sampleItem();
  const bytes = Buffer.from('fixture with valid transport metadata but no image pixels');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const asset = { ...media(), assetId: sha256, sha256, url: '/api/media/' + sha256, size: bytes.length };
  ticket.media.poster = { ...asset, source: posterSource() };
  api.data.set('a', { tickets: [ticket] });
  await servePoster(page, { asset, bytes });
  await page.goto('/tickets/item-1');
  await expect(page.getByText(/海报不可用，已回退原票：图片无法解码/)).toBeVisible();
  const image = page.locator('.detail-layout > div:first-child > .ticket-media img');
  await expect.poll(() => image.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBe(ticket.media.original.width);
  await page.goto('/mine');
  await expect(page.locator('.month-card').getByText('海报暂不可用，已改用原票')).toBeVisible();

});

test('initial preference failure is recoverable without guessing a cover', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  const ticket = sampleItem(), poster = imageFixture(243);
  ticket.media.poster = { ...poster.asset, source: posterSource() };
  api.data.set('a', { tickets: [ticket] }); await servePoster(page, poster);
  let unavailable = true;
  await page.route('**/api/account/cover-preference', route => unavailable
    ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"设置暂不可用"}' })
    : route.fallback());
  await page.goto('/tickets/item-1');
  await expect(page.getByText(/封面设置读取失败/)).toBeVisible();
  await expect(page.locator('.ticket-image img')).toHaveCount(0);
  unavailable = false;
  await page.getByRole('button', { name: '重试封面设置' }).click();
  await expect(page.locator('.ticket-image img').first()).toBeVisible();
});

test('English ticket fields remain literal and deletion identifies the screening', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  const ticket = sampleItem();
  Object.assign(ticket.fields, { title: 'TENET', seat: 'T12', hall: 'Theatre 3', cinema: 'T Cinema' });
  api.data.set('a', { tickets: [ticket] });
  await page.goto('/tickets/item-1');
  for (const value of ['T12', 'Theatre 3', 'T Cinema', '2026-10-22 19:30']) {
    await expect(page.getByRole('definition').filter({ hasText: value })).toBeVisible();
  }
  await expect(page.getByRole('heading', { name: 'TENET' })).toBeVisible();
  await page.getByRole('button', { name: '删除电影票' }).click();
  await expect(page.getByRole('dialog')).toContainText('《TENET》2026-10-22 19:30 T Cinema');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('draft protects selected photo across cancel and back, remote deletion copies to a fresh ticket', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  const ticket = sampleItem();
  api.data.set('a', { tickets: [ticket] });
  await page.goto('/tickets/item-1');
  await page.getByRole('link', { name: '编辑电影票' }).click();
  await page.getByLabel('片名').fill('手动保留');
  await page.getByLabel('选择原票照片').setInputFiles({ name: 'new.png', mimeType: 'image/png', buffer: png });
  await page.getByRole('link', { name: '我的', exact: true }).click();
  await page.getByRole('button', { name: '继续编辑' }).click();
  await page.goBack();
  await page.getByRole('button', { name: '继续编辑' }).click();
  await expect(page).toHaveURL(/item-1\/edit$/);
  await expect(page.getByLabel('片名')).toHaveValue('手动保留');
  ticket.deletedAt = Date.now(); ticket.version++; api.revision++;
  await page.getByRole('button', { name: '复制到新电影票' }).click();
  await expect(page.getByLabel('片名')).toHaveValue('手动保留');
  await expect(page.getByAltText('原票预览')).toBeVisible();
  await page.getByRole('button', { name: '保存电影票' }).click();
  await expect(page.getByRole('heading', { name: '手动保留' })).toBeVisible();
  expect(api.requests.filter(request => request.method === 'PATCH')).toHaveLength(0);
  expect(api.requests.find(request => request.method === 'POST' && request.path === '/api/tickets')!.body.id).not.toBe('item-1');
});

test('list and poster views share the search, ordering and return path', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  api.data.set('a', { tickets: monthlyTickets() });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/tickets');
  const search = page.getByRole('searchbox');
  const searchTop = (await search.boundingBox())!.y;
  await search.fill('影院 1');
  expect((await search.boundingBox())!.y).toBeCloseTo(searchTop, 0);
  await page.getByRole('combobox', { name: '电影票排序' }).selectOption('oldest');
  const list = page.getByRole('button', { name: '列表视图' });
  await list.focus();
  await page.keyboard.press('Enter');
  await expect(list).toHaveAttribute('aria-pressed', 'true');
  const cards = page.locator('.ticket-card');
  await expect(cards).toHaveCount(7);
  await expect(cards.first().locator('h2')).toHaveText('观影记忆 1');
  await expect(cards.first().locator('.ticket-seat')).toHaveText('3 号厅 · 5 排 6 座');
  await cards.first().getByRole('link').click();
  await page.getByRole('link', { name: '返回票夹' }).click();
  await expect(list).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('searchbox')).toHaveValue('影院 1');
  await expect(page.getByRole('combobox', { name: '电影票排序' })).toHaveValue('oldest');
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 820 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.getByRole('button', { name: '海报视图' }).click();
  await expect(list).toHaveAttribute('aria-pressed', 'false');
  await expect(cards).toHaveCount(7);
  await expect(cards.first().locator('h2')).toHaveText('观影记忆 1');
  await expect(cards.locator('.ticket-seat')).toHaveCount(0);
});

for (const view of ['海报视图', '列表视图']) {
  test(view + ' return restores the focused card and batches new arrivals while reading', async ({ page }) => {
    const api = await mockApi(page, { user: 'a' });
    const tickets = Array.from({ length: 48 }, (_, n) => ({ ...sampleItem('anchor-' + n), createdAt: 1000 + n }));
    api.data.set('a', { tickets });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/tickets');
    const switcher = page.getByRole('button', { name: view });
    await switcher.click();
    await expect(switcher).toHaveAttribute('aria-pressed', 'true');
    const card = page.locator('[data-ticket="anchor-18"]');
    await card.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await expect(card.locator('img')).toBeVisible();
    const top = (await card.boundingBox())!.y;
    await card.getByRole('link').click();
    await page.getByRole('link', { name: '返回票夹' }).click();
    await expect(card.getByRole('link')).toBeFocused();
    await expect.poll(async () => (await card.boundingBox())!.y).toBeCloseTo(top, 0);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(120);
    tickets.push({ ...sampleItem('incoming-a'), createdAt: 2000 }, { ...sampleItem('incoming-b'), createdAt: 2100 });
    api.revision++;
    await expect(page.getByRole('button', { name: '新增 2 张 · 查看' })).toBeVisible();
    await expect.poll(async () => (await card.boundingBox())!.y).toBeCloseTo(top, 0);
    await page.getByRole('button', { name: '新增 2 张 · 查看' }).click();
    await expect(page.locator('[data-ticket="incoming-b"]')).toBeInViewport();
    await page.getByRole('button', { name: '刷新票夹' }).click();
    await expect(page.getByText('已是最新', { exact: true })).toBeVisible();
  });
}

test('recent clears filters, showtime places undated tickets last and search explains its match', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  const tickets = monthlyTickets();
  tickets[13].fields.showtime = '';
  api.data.set('a', { tickets });
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto('/tickets');
  await page.getByRole('combobox').selectOption('showtime');
  await expect(page.locator('.ticket-card').first()).toHaveAttribute('data-ticket', 'month-6');
  await expect(page.locator('.ticket-card').last()).toHaveAttribute('data-ticket', 'month-13');
  await page.getByRole('searchbox').fill('影院 1');
  await expect(page.locator('.collection-count')).toHaveText('找到 7 张 · 共 14 张');
  await expect(page.locator('.ticket-cinema').first()).toBeVisible();
  await page.getByRole('link', { name: '我的', exact: true }).click();
  await page.getByRole('link', { name: '最近添加', exact: true }).click();
  await expect(page.getByRole('combobox')).toHaveValue('recent');
  await expect(page.getByRole('searchbox')).toHaveValue('');
  await expect(page.locator('.ticket-card').first()).toHaveAttribute('data-ticket', 'month-13');
});

test('zoom is keyboard accessible, resets and restores focus with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockApi(page, { user: 'a' });
  await page.goto('/tickets/item-1');
  const open = page.getByRole('button', { name: '放大查看图片' });
  await open.click();
  await page.getByRole('button', { name: '放大', exact: true }).click();
  await expect(page.getByRole('button', { name: '150% · 复位' })).toBeVisible();
  await page.locator('.photo-stage').dblclick();
  await expect(page.getByRole('button', { name: '100% · 复位' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
});

test('poster replaces a landscape original at its own ratio after decoding', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  const original = imageFixture(101, 270, 180), poster = imageFixture(102, 180, 270);
  const ticket = sampleItem();
  ticket.media.original = original.asset;
  api.data.set('a', { tickets: [ticket] }); await servePoster(page, original); await servePoster(page, poster);
  await page.goto('/tickets');
  const photo = page.locator('.ticket-card .ticket-image');
  const ratio = () => photo.evaluate(el => el.clientHeight / el.clientWidth);
  await expect(photo.locator('img')).toBeVisible();
  await expect.poll(ratio).toBeCloseTo(2 / 3, 1);
  ticket.media.poster = { ...poster.asset, source: posterSource() }; ticket.version++; api.revision++;
  await expect.poll(ratio).toBeCloseTo(1.5, 1);
  await page.reload();
  await expect.poll(ratio).toBeCloseTo(1.5, 1);
});

test('skip link and back keep one history entry and discarding exits the editor', async ({ page }) => {
  await mockApi(page, { user: 'a' });
  await page.goto('/tickets');
  await page.locator('.ticket-card a').first().click();
  await page.getByRole('link', { name: '编辑电影票' }).click();
  const historySize = await page.evaluate(() => history.length);
  await page.getByRole('link', { name: '跳到主要内容' }).focus();
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => history.length)).toBe(historySize);
  await page.getByLabel('片名').fill('还在编辑');
  await page.goBack();
  await page.getByRole('button', { name: '放弃修改' }).click();
  await expect(page).toHaveURL(/tickets\/item-1$/);
  await expect(page.getByRole('heading', { name: 'A 的电影票' })).toBeVisible();
  await page.getByRole('button', { name: '删除电影票' }).click();
  await expect(page.getByRole('button', { name: '确认删除' })).not.toBeFocused();
});

test('earliest-first reveal finds the new ticket and ordinary cache reads do not announce per photo', async ({ page }) => {
  const api = await mockApi(page, { user: 'a' });
  const tickets = Array.from({ length: 44 }, (_, n) => ({ ...sampleItem('oldest-' + n), createdAt: 1000 + n }));
  api.data.set('a', { tickets });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tickets?sort=oldest');
  await page.locator('[data-ticket="oldest-16"]').evaluate(el => el.scrollIntoView({ block: 'center' }));
  await expect(page.locator('.ticket-grid [role=status]')).toHaveCount(0);
  tickets.push({ ...sampleItem('latest'), createdAt: 5000 });
  api.revision++;
  await page.getByRole('button', { name: '新增 1 张 · 查看' }).click();
  await expect(page.locator('[data-ticket="latest"] a')).toBeFocused();
  await expect(page.locator('[data-ticket="latest"]')).toBeInViewport();
});

test('password visibility preserves input and reset codes identify their destination', async ({ page }) => {
  await mockApi(page, {});
  await page.goto('/login');
  const input = page.getByLabel('密码', { exact: true });
  await input.fill(password);
  await page.getByRole('button', { name: '显示密码' }).click();
  await expect(input).toHaveAttribute('type', 'text');
  await expect(input).toHaveValue(password);
  await page.getByRole('button', { name: '隐藏密码' }).click();
  await expect(input).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: '忘记密码？' }).click();
  await page.getByLabel('邮箱地址', { exact: true }).fill('a@example.test');
  await page.getByRole('button', { name: '发送重置验证码' }).click();
  await expect(page.getByText(/重置验证码会发送至 a@example.test/)).toBeVisible();
  await page.getByRole('button', { name: '重新获取重置验证码' }).click();
  await expect(page.getByLabel('设置密码')).toHaveAttribute('type', 'password');
});
