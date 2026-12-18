import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';

const live = process.env.LAB_LIVE === '1';
const chip = (page: Page, id: string) => page.locator(`#examples button[value="${id}"]`);
const pins = (page: Page) => page.locator('#map-panel [data-job]');

test.beforeEach(async ({ page, baseURL }) => {
  const { origin, hostname } = new URL(baseURL!);
  const loopback = hostname === '127.0.0.1' || hostname === 'localhost';
  // No third parties, form posts or real text inference, even when exercising the live solver.
  await page.route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (request.method() === 'GET') return route.continue();
    if (live && loopback && request.method() === 'POST') {
      if (url.pathname === '/api/approve') return route.continue();
      if (url.pathname === '/api/plan') {
        const { message, scenarios } = request.postDataJSON();
        if (message === '' && scenarios.length) return route.continue();
      }
    }
    return route.abort();
  });
  await page.addInitScript(() => localStorage.setItem('alondev:analytics', 'no'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

async function replay(page: Page, lang = 'en') {
  await page.route('**/api/lab', (route) => route.fulfill({ status: 404 }));
  await page.goto(lang === 'he' ? '/he/lab/' : '/lab/');
  await expect(page.locator('#mode')).toHaveAttribute('data-ready', 'false');
  await expect(chip(page, 'absence')).toHaveAttribute('aria-pressed', 'true');
}

async function compareBeforeApproval(page: Page) {
  const visibleApproval = page.locator('#approve:visible:enabled');
  await expect(visibleApproval).toHaveCount(1);
  await page.locator('#before').click();
  await expect(page.locator('#before')).toHaveAttribute('aria-pressed', 'true');
  await expect(visibleApproval).toHaveCount(0);
  await page.locator('#after').click();
  await expect(page.locator('#after')).toHaveAttribute('aria-pressed', 'true');
  await expect(visibleApproval).toHaveCount(1);
}

for (const lang of ['en', 'he']) {
  test(`Orchestra ${lang} replays every preset, compares routes, resets and passes accessibility checks`, async ({
    page,
  }) => {
    const he = lang === 'he';
    const posts: string[] = [];
    page.on('request', (req) => {
      if (req.method() === 'POST') posts.push(req.url());
    });
    await replay(page, lang);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await expect(page.locator('#mode')).toContainText(he ? 'מוקלטת' : 'Recorded');
    await expect(page.locator('#report')).not.toBeEditable();
    for (const id of ['cap', 'moves', 'overtime']) await expect(page.locator('#' + id)).toBeDisabled();
    const initial = await page.locator('#metrics strong').allTextContents();
    for (const id of ['absence', 'urgent', 'traffic', 'inventory', 'cancel', 'shortage']) {
      await chip(page, id).press('Enter');
      await expect(page.locator('#examples [aria-pressed=true]')).toHaveAttribute('value', id);
      await expect(page.locator('#proposal')).toBeHidden();
      const recording = page.waitForResponse(`**/lab-data/${id}-${lang}.json`);
      await page.locator('#solve').press('Enter');
      const result = await (await recording).json();
      await expect(page.locator('#plan-title')).toBeFocused();
      await expect(page.locator('#plan-timing')).toContainText(he ? 'הקלטה' : 'Replay');
      await expect(page.locator('#approve')).toBeHidden();
      await expect(page.locator('#revision')).toBeHidden();
      await expect(page.locator('#choices button')).toHaveCount(result.plans.length);
      await expect(page.locator('#steps details')).toHaveCount(result.trace.length);
      await expect(page.locator('#steps')).toContainText('verify_plan');
      await expect(pins(page)).toHaveCount(result.jobs.length);
      await expect(page.locator('#timeline [data-job]')).toHaveCount(result.jobs.length);
      if (id === 'cancel') await expect(page.locator('#map-panel [data-job=j05]')).toHaveCount(0);
    }
    await expect(page.locator('#timeline .gantt-pending')).toContainText(he ? 'ללא שיבוץ' : 'Unassigned');
    const choice = page.locator('#choices button').nth(1);
    await choice.click();
    await expect(choice).toHaveAttribute('aria-pressed', 'true');
    const proposed = await page.locator('#metrics strong').allTextContents();
    expect(proposed).not.toEqual(initial);
    await expect(choice).toContainText(proposed[2]);
    await page.locator('#before').click();
    await expect(page.locator('#metrics strong')).toHaveText(initial);
    await page.locator('#after').click();
    await expect(page.locator('#metrics strong')).toHaveText(proposed);
    await page.locator('#drafts summary').click();
    await expect(page.locator('#drafts p').first()).toBeVisible();
    for (const width of [320, 375, 600, 601, 768, 1000, 1001, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      expect
        .soft(await page.evaluate(() => document.documentElement.scrollWidth), lang + width)
        .toBeLessThanOrEqual(width);
    }
    await page.setViewportSize({ width: he ? 375 : 1440, height: 844 });
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect
      .soft(violations.map(({ id, nodes }) => ({ id, elements: nodes.map((n) => n.target) })))
      .toEqual([]);
    await page.locator('#reset-day').click();
    await expect(page.locator('#proposal')).toBeHidden();
    await expect(page.locator('#steps details')).toHaveCount(0);
    await expect(page.locator('#metrics strong')).toHaveText(initial);
    expect(posts).toEqual([]);
  });
}

test('Orchestra links map pins, the scrollable mobile timeline and keyboard navigation', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await replay(page);
  const map = page.getByRole('region', { name: /Haifa service map/ });
  const base = map.locator('img');
  await expect.poll(() => base.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  const fit = await base.boundingBox();
  await map.getByRole('button', { name: 'Zoom in' }).click();
  const zoomed = await base.boundingBox();
  expect(zoomed!.width).toBeGreaterThan(fit!.width);
  await map.press('ArrowRight');
  expect((await base.boundingBox())!.x).toBeLessThan(zoomed!.x);
  await map.press('Home');
  expect((await base.boundingBox())!.width).toBeCloseTo(fit!.width);
  const toggle = map.getByRole('button', { name: 'Show connections' });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(map.locator('polyline').first()).toHaveAttribute('opacity', '0');
  await toggle.click();
  const visit = page.locator('#timeline [data-job="j03"]');
  const pin = map.locator('[data-job="j03"]');
  await visit.press('Enter');
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  await expect(map.locator('.map-info')).toContainText('#03');
  await map.press('Escape');
  await expect(visit).toHaveAttribute('aria-pressed', 'false');
  await pin.click();
  await expect(visit).toHaveAttribute('aria-pressed', 'true');
  await visit.press('Escape');
  await expect(pin).toHaveAttribute('aria-pressed', 'false');
});

test('Orchestra rejects incomplete streams, a mismatched approval and an expired run', async ({ page }) => {
  const board = JSON.parse(await readFile('public/lab-data/board.json', 'utf8'));
  const saved = JSON.parse(await readFile('public/lab-data/absence-en.json', 'utf8'));
  let plans = 0;
  let attempts = 0;
  await page.route('**/api/lab', (route) => route.fulfill({ json: board }));
  await page.route('**/api/plan', (route) => {
    const result = ++plans === 1 ? { plans: [] } : { ...saved, run: 'fixture' };
    return route.fulfill({
      contentType: 'text/event-stream',
      body: 'event: result\ndata: ' + JSON.stringify(result) + '\n\n',
    });
  });
  await page.route('**/api/approve', (route) => {
    if (++attempts === 1) {
      return route.fulfill({ json: { board: { assignments: [] }, drafts: [], handoffs: [], sent: 0 } });
    }
    return route.fulfill({ status: 410 });
  });
  await page.goto('/lab/');
  await page.locator('#solve').click();
  await expect(page.locator('#announce')).toContainText(/no verified plan/i);
  await expect(page.locator('#proposal')).toBeHidden();
  await page.locator('#solve').click();
  await compareBeforeApproval(page);
  await page.locator('#approve').click();
  await expect(page.locator('#receipt')).toContainText(/no verified plan/i);
  await page.locator('#approve').click();
  await expect(page.locator('#receipt')).toContainText(/fresh approval/i);
  await expect(page.locator('#steps')).not.toContainText('verify_execution');
  await expect(page.locator('#day-status')).not.toContainText(/approved/i);
});

test('Orchestra local solver combines incidents, replans and hands off exactly the uncovered visits', async ({
  page,
  baseURL,
}) => {
  test.skip(!live, 'Use LAB_LIVE=1 and BASE_URL pointing to the local FastAPI review server');
  expect(['127.0.0.1', 'localhost']).toContain(new URL(baseURL!).hostname);
  test.setTimeout(60_000);
  await page.goto('/he/lab/');
  await expect(page.locator('#mode')).toHaveAttribute('data-ready', 'true');
  await chip(page, 'urgent').click();
  await chip(page, 'traffic').click();
  await chip(page, 'traffic').click();
  await expect(page.locator('#examples [aria-pressed=true]')).toHaveCount(2);
  await expect(page.locator('#report')).toHaveValue(/נועה.*סיב/);
  const solve = async () => {
    const request = page.waitForRequest('**/api/plan');
    await page.locator('#solve').click();
    await expect(page.locator('#proposal')).toBeVisible({ timeout: 20_000 });
    const data = (await request).postDataJSON();
    expect(data).toMatchObject({ lang: 'he', scenarios: ['absence', 'urgent'], message: '' });
    await expect(page.locator('#steps')).toContainText('verify_plan');
    await expect(page.locator('#steps')).not.toContainText('interpret_incident');
    return data.policy;
  };
  expect(await solve()).toEqual({ budget: 500, allowMoves: true, allowOvertime: true });
  await expect(pins(page)).toHaveCount(25);
  await page.locator('#moves').uncheck();
  await expect(page.locator('#proposal')).toBeHidden();
  await expect(pins(page)).toHaveCount(24);
  await page.locator('#overtime').uncheck();
  await page.locator('#cap').fill('2001');
  await page.locator('#solve').click();
  await expect(page.locator('#cap')).toBeFocused();
  await page.locator('#cap').fill('0');
  expect(await solve()).toEqual({ budget: 0, allowMoves: false, allowOvertime: false });
  await expect(page.locator('#metrics strong').first()).toHaveText('21 / 25');
  await expect(page.locator('#gate')).toContainText('ידני');
  await expect(page.locator('#choices button')).toHaveCount(1);
  const pending = ['j01', 'j02', 'j03', 'j25'];
  const ids = (selector: string) =>
    page.locator(selector).evaluateAll((nodes) => nodes.map((el) => el.getAttribute('data-job')).sort());
  expect(await ids('#timeline .gantt-pending [data-job]')).toEqual(pending);
  expect(await ids('#map-panel .is-unassigned')).toEqual(pending);
  await compareBeforeApproval(page);
  const approval = page.waitForResponse('**/api/approve');
  await page.locator('#approve').click();
  const response = await approval;
  expect(response.status()).toBe(200);
  expect(response.request().postDataJSON()).toEqual({
    run: expect.any(String),
    plan: 'balanced',
    confirm: true,
  });
  const receipt = await response.json();
  expect(receipt.sent).toBe(0);
  expect(receipt.handoffs).toEqual(
    expect.arrayContaining(pending.map((jobId) => ({ jobId, status: 'needs_dispatcher' }))),
  );
  expect(receipt.handoffs).toHaveLength(4);
  await expect(page.locator('#receipt')).toContainText(receipt.ref);
  await expect(page.locator('#receipt')).toContainText('לטיפול ידני 4');
  await expect(page.locator('#steps')).toContainText('verify_execution');
  const mutable = page.locator(
    '#choices button:visible:enabled, #approve:visible:enabled, #revise:visible:enabled',
  );
  await expect(mutable).toHaveCount(0);
  await page.locator('#before').click();
  await expect(mutable).toHaveCount(0);
  await page.locator('#after').click();
  await expect(mutable).toHaveCount(0);
  await page.locator('#reset-day').click();
  await expect(page.locator('#receipt')).toBeEmpty();
  await expect(page.locator('#metrics strong').first()).toHaveText('24 / 24');
  await expect(page.locator('#moves')).toBeChecked();
  await expect(page.locator('#overtime')).toBeChecked();
});
