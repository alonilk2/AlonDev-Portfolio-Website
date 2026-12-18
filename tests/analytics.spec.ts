import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';

const origin = 'https://www.alondev.com';
const id = 'G-QC6WZCPE54';
const tag = 'https://www.googletagmanager.com/gtag/js?id=' + id;

// Serve local build artifacts at the production origin without contacting any host.
async function isolatedSite(page: Page, site = origin) {
  const tags: string[] = [];
  await page.context().route('**/*', (route) => {
    const req = route.request();
    if (req.method() !== 'GET') return route.abort();
    if (req.url() === tag) {
      tags.push(req.headers()['referer'] ?? '');
      return route.fulfill({ contentType: 'text/javascript', body: '/* local stub only */' });
    }
    const url = new URL(req.url());
    if (url.origin !== site) return route.abort();
    const path = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname;
    return route.fulfill({ path: join('dist', path) });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  return tags;
}

function commands(page: Page) {
  return page.evaluate(() => {
    const w = window as Window & { dataLayer?: IArguments[] };
    return (w.dataLayer ?? []).map((entry) => Array.from(entry));
  });
}

async function names(page: Page) {
  return (await commands(page)).filter((cmd) => cmd[0] === 'event').map((cmd) => cmd[1]);
}

test('preview pages never send analytics even after opt-in', async ({ page }) => {
  const preview = 'http://127.0.0.1:4328';
  const tags = await isolatedSite(page, preview);
  await page.goto(preview);
  await page.locator('#analytics-accept').click();
  await page.reload();
  await expect(page.locator('#analytics-settings')).toBeVisible();
  await expect(page.locator('#analytics-consent')).toBeHidden();
  expect(await commands(page)).toEqual([]);
  expect(tags).toEqual([]);
});

test('consent is opt-in, persists in both languages and can be revoked by keyboard', async ({ page }) => {
  const tags = await isolatedSite(page);
  await page.goto(origin + '/he/');
  const decline = page.locator('#analytics-decline');
  const accept = page.locator('#analytics-accept');
  const settings = page.locator('#analytics-settings');
  await expect(decline).toHaveText('סירוב');
  await expect(decline).toBeVisible();
  await decline.press('Enter');
  await page.goto(origin + '/');
  await expect(settings).toBeVisible();
  await expect(accept).toBeHidden();
  expect(tags).toHaveLength(0);
  expect(await commands(page)).toEqual([]);

  await settings.press('Enter');
  await expect(decline).toBeFocused();
  await decline.press('Escape');
  await expect(settings).toBeFocused();
  await settings.press('Enter');
  await accept.press('Enter');
  await expect.poll(() => tags.length).toBe(1);
  expect(await names(page)).toEqual(['page_view']);
  await page.goto(origin + '/he/services/custom-software/');
  await expect(settings).toBeVisible();
  await expect(accept).toBeHidden();
  expect(await names(page)).toEqual(['page_view', 'view_service']);
  await page.evaluate(() => {
    document.cookie = '_ga=fake; Path=/; Secure';
  });
  await settings.click();
  await decline.click();
  expect(await page.evaluate(() => document.cookie)).not.toContain('_ga=');
  await page.evaluate(() =>
    document.dispatchEvent(new CustomEvent('alondev:track', { detail: 'copy_email' })),
  );
  expect(await names(page)).toEqual(['page_view', 'view_service']);
  await page.reload();
  await expect(settings).toBeVisible();
  expect(await commands(page)).toEqual([]);
  expect(tags).toEqual(['', '']);
});

test('mobile consent leaves the footer reachable and accepts only a Google search origin', async ({
  page,
}) => {
  const tags = await isolatedSite(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(origin + '/', { referer: 'https://www.google.co.il/search?q=private' });
  const bar = page.locator('#analytics-consent');
  await expect(bar).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.locator('#analytics-accept').click();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect.poll(() => tags.length).toBe(1);
  const data = await commands(page);
  expect(data.find((c) => c[0] === 'config')?.[2]).toMatchObject({
    page_referrer: 'https://www.google.co.il/',
  });
  expect(JSON.stringify(data)).not.toContain('private');
  await page.setViewportSize({ width: 725, height: 350 });
  const settings = page.locator('#analytics-settings');
  await settings.click();
  await expect(bar).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() => page.evaluate(() => parseFloat(getComputedStyle(document.body).paddingBottom)))
    .toBeGreaterThanOrEqual((await bar.boundingBox())!.height);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const footer = await page.locator('footer').boundingBox();
  expect(footer!.y + footer!.height).toBeLessThanOrEqual((await bar.boundingBox())!.y + 1);
  await page.locator('#analytics-decline').click();
  await expect(settings).toBeFocused();
});

test('GA receives static page metadata and only allowed events without form contents or URL extras', async ({
  page,
}) => {
  const tags = await isolatedSite(page);
  await page.goto(origin + '/?name=private-test#private-fragment', {
    referer: 'https://example.test/private-referrer',
  });
  await page.evaluate(() => {
    document.title = 'private-title';
  });
  await page.locator('#analytics-accept').click();
  await expect.poll(() => tags.length).toBe(1);
  await page.locator('#contact-name').fill('private-name');
  await page.locator('#contact-email').fill('private@example.test');
  await page.locator('#contact-message').fill('private-message');
  await page.evaluate(() => {
    document.addEventListener('click', (e) => e.preventDefault());
    for (const selector of ['.language-switch', 'a[href^="mailto:"]', 'a[href$="#contact"]']) {
      document.querySelector<HTMLAnchorElement>(selector)!.click();
    }
    for (const detail of ['private-event', 'copy_email', 'generate_lead', { email: 'private' }]) {
      document.dispatchEvent(new CustomEvent('alondev:track', { detail }));
    }
  });
  const calls = await commands(page);
  expect(calls[0]).toEqual([
    'consent',
    'default',
    expect.objectContaining({ ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' }),
  ]);
  expect(calls.find((c) => c[0] === 'config')).toEqual([
    'config',
    id,
    expect.objectContaining({
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      send_page_view: false,
      page_location: origin + '/',
      page_referrer: '',
    }),
  ]);
  expect(JSON.stringify(calls)).not.toContain('private');
  expect(await names(page)).toEqual([
    'page_view',
    'form_start',
    'switch_language',
    'click_email',
    'start_project',
    'copy_email',
    'generate_lead',
  ]);
  await page.goto(origin + '/work/mavlayev-academy/');
  await page.evaluate(() => {
    document.addEventListener('click', (e) => e.preventDefault());
    document.querySelector<HTMLAnchorElement>('a[href^="https://imbarber.com"]')!.click();
  });
  expect(await names(page)).toEqual(['page_view', 'view_project', 'visit_project']);
});
