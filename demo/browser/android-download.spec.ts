import { expect, test } from '@playwright/test';

const repo = 'ZhezhengJiuhan/keepsite_network-coding';
const api = `https://api.github.com/repos/${repo}/releases/latest`;
const asset = (tag: string) => ({
  name: 'keepsite.apk', size: 32, state: 'uploaded',
  browser_download_url: `https://github.com/${repo}/releases/download/${tag}/keepsite.apk`,
});
for (const width of [390, 1440]) {
  test(`anonymous download flow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.route('**/api/auth/session', route => route.fulfill({ json: {
      authenticated: false, configured: true, providers: { email: true, google: false },
    } }));
    let tag = 'v2';
    await page.route(api, route => route.fulfill({ json: { tag_name: tag, body: '20261120 之前的版本需要先手动安装一次。\n修复 #123。', assets: [asset(tag)] } }));
    await page.goto('/login');
    await page.getByRole('link', { name: '下载 Android App' }).click();
    const download = page.getByRole('link', { name: '下载最新版 APK' });
    await expect(download).toHaveAttribute('href', asset(tag).browser_download_url);
    await expect(page.getByText('20261120 之前的版本需要先手动安装一次。', { exact: false })).toBeHidden();
    await page.getByText('版本说明', { exact: true }).click();
    await expect(page.locator('details.release-notes > p')).toHaveText('20261120 之前的版本需要先手动安装一次。\n修复 #123。');
    await expect(page.locator('details.release-notes > p')).toBeVisible();
    await page.route(asset(tag).browser_download_url, route => route.fulfill({ headers: {
      'Content-Disposition': 'attachment; filename="keepsite.apk"',
    }, body: 'test apk' }));
    const [file] = await Promise.all([page.waitForEvent('download'), download.click()]);
    expect(file.suggestedFilename()).toBe('keepsite.apk');
    tag = 'v3';
    await page.reload();
    await expect(download).toHaveAttribute('href', asset(tag).browser_download_url);
    await page.getByRole('link', { name: '返回登录页' }).click();
    await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
  });
}

test('release failures and unavailable releases never offer an old APK', async ({ page }) => {
  let status = 503;
  let payload = {};
  await page.route(api, route => route.fulfill({ status, json: payload }));
  await page.goto('/download/android');
  await expect(page.getByRole('alert')).toContainText('503');
  status = 404;
  await page.getByRole('button', { name: '重试' }).click();
  await expect(page.getByRole('status')).toContainText('尚无正式版本');
  status = 200;
  for (const release of [{ draft: true }, { prerelease: true }, { assets: [] }]) {
    payload = { tag_name: 'v4', assets: [asset('v4')], ...release };
    await page.reload();
    await expect(page.getByRole('status')).toContainText('暂时无法下载');
    await expect(page.getByRole('link', { name: '下载最新版 APK' })).toHaveCount(0);
  }
});

test('download from Mine shows the official QR, size and account return path', async ({ page }) => {
  await page.route(api, route => route.fulfill({ json: { tag_name: 'v2', assets: [{ ...asset('v2'), size: 12582912 }] } }));
  await page.goto('/download/android?from=mine');
  await expect(page.getByText('安装包 12.0 MiB')).toBeVisible();
  await expect(page.locator('.download-qr svg')).toBeVisible();
  await expect(page.getByRole('link', { name: '返回我的' })).toHaveAttribute('href', '/mine');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.download-qr')).toBeHidden();
  await page.goto('/download/android?from=https://example.invalid');
  await expect(page.getByRole('link', { name: '返回登录页' })).toHaveAttribute('href', '/login');
});
