import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';

test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await page.route('**/*', (route) => {
    const request = route.request();
    if (request.method() === 'GET' && new URL(request.url()).origin === origin) return route.continue();
    return route.abort();
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('alondev:analytics', 'no'));
});

for (const lang of ['en', 'he']) {
  test(
    'recorded ' + lang + ' brief works offline from inference with keyboard review and download',
    async ({ page }) => {
      const he = lang === 'he';
      const posts: string[] = [];
      page.on('request', (req) => {
        if (req.method() === 'POST') posts.push(req.url());
      });
      await page.route('**/api/lab', (route) => route.fulfill({ status: 404, body: 'no backend' }));
      await page.goto((he ? '/he/' : '/') + 'lab/intake/');
      await expect(page.locator('#lp-mode')).toContainText(he ? 'מוקלטת' : 'Recorded');
      await expect(page.locator('#lp-request')).not.toBeEditable();
      await page.locator('#lp-generate').press('Enter');
      await expect(page.locator('#lp-title')).toBeFocused();
      await expect(page.locator('#lp-meta')).toContainText(he ? 'מוקלטת' : 'Recorded');
      await expect(page.locator('#lp-lines tr')).toHaveCount(7);
      await expect(page.locator('#lp-refine')).toBeHidden();
      await expect(page.locator('#lp-cost')).toContainText('₪');
      const reference = await page.locator('#lp-reference').innerText();
      expect(reference).toMatch(/^DEMO-[0-9A-F]{8}$/);
      await expect(page.locator('#lp-record-goal')).toHaveText(await page.locator('#lp-goal').innerText());
      await page.locator('#lp-stage').selectOption('discovery');
      await page.locator('#lp-meeting summary').press('Enter');
      await page.locator('#lp-when').fill('2030-07-24T14:30');
      const eventWait = page.waitForEvent('download');
      await page.locator('#lp-calendar button').click();
      const calendar = await eventWait;
      expect(calendar.suggestedFilename()).toBe('leadpilot-' + reference + '.ics');
      const ics = await readFile(await calendar.path(), 'utf8');
      expect(ics).toMatch(/^BEGIN:VCALENDAR\r\n/);
      expect(ics).not.toMatch(/^(?:ATTENDEE|ORGANIZER|METHOD|CONTACT)[;:]/m);
      for (const line of ics.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
      const start = await page.evaluate(() => new Date('2030-07-24T14:30').getTime());
      const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace('.000', '');
      expect(ics).toContain('DTSTART:' + stamp(start));
      expect(ics).toContain('DTEND:' + stamp(start + 1800000));
      const agenda = await page.locator('#lp-agenda li').allInnerTexts();
      expect(ics.replace(/\r\n /g, '').replace(/\\([,;\\])/g, '$1')).toContain(
        'DESCRIPTION:' + agenda.join('\\n'),
      );
      for (const width of [320, 375, 820, 821, 1081, 1440]) {
        await page.setViewportSize({ width, height: 850 });
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
          lang + width,
        ).toBeLessThanOrEqual(width);
      }
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(violations.map(({ id, nodes }) => ({ id, elements: nodes.map((node) => node.target) }))).toEqual(
        [],
      );
      const draft = page.locator('#lp-proposal');
      await page.locator('#lp-create-task').click();
      await page.locator('#lp-local-task input').check();
      const wait = page.waitForEvent('download');
      await page.locator('#lp-download').click();
      const download = await wait;
      expect(download.suggestedFilename()).toBe('leadpilot-' + lang + '.md');
      const markdown = await readFile(await download.path(), 'utf8');
      expect(markdown).toContain(await draft.inputValue());
      expect(markdown).toContain('- [x]');
      expect(markdown).toContain(reference);
      expect(markdown).toContain(he ? 'בירור צרכים' : 'Discovery');
      const message = page.locator('#contact-message');
      await message.fill('Existing notes.');
      await expect(page.locator('#lp-transfer')).toBeDisabled();
      await page.locator('#lp-approve').check();
      await draft.fill('Reviewed proposal.');
      await expect(page.locator('#lp-transfer')).toBeDisabled();
      for (let attempt = 0; attempt < 2; attempt++) {
        await page.locator('#lp-approve').check();
        await page.locator('#lp-transfer').click();
        await expect(message).toHaveValue('Existing notes.\n\nReviewed proposal.');
      }
      await page.locator('#lp-reset').click();
      await expect(page.locator('#lp-output')).toBeHidden();
      await expect(page.locator('#lp-when')).toHaveValue('');
      await expect(page.locator('#lp-stage')).toHaveValue('new');
      await expect(page.locator('#lp-reference')).toBeEmpty();
      expect(posts).toEqual([]);
    },
  );
}

test('live intake submits only requested fields, handles an unavailable model and carries forward answers', async ({
  page,
}) => {
  const recorded = JSON.parse(await readFile('public/lab-data/intake-en.json', 'utf8'));
  const calls: object[] = [];
  await page.route('**/api/lab', (route) => route.fulfill({ json: { modelReady: true } }));
  await page.route('**/api/intake', (route) => {
    calls.push(route.request().postDataJSON());
    if (calls.length === 1) return route.fulfill({ status: 429, json: { detail: 'busy' } });
    return route.fulfill({ json: { ...recorded, goal: 'Test goal ' + calls.length } });
  });
  await page.goto('/lab/intake/');
  const text = 'I need a class booking app for a fitness studio.';
  await page.locator('#lp-request').fill(text);
  await page.locator('#lp-rate').fill('300');
  await page.locator('#lp-generate').click();
  await expect(page.locator('#lp-status')).toContainText('busy');
  await page.locator('#lp-generate').click();
  await expect(page.locator('#lp-goal')).toHaveText('Test goal 2');
  const reference = await page.locator('#lp-reference').innerText();
  await page.locator('#lp-stage').selectOption('review');
  await page.locator('#lp-answers textarea').first().fill('Two hours.');
  await page.locator('#lp-refine button').click();
  await expect(page.locator('#lp-goal')).toHaveText('Test goal 3');
  await expect(page.locator('#lp-reference')).toHaveText(reference);
  await expect(page.locator('#lp-stage')).toHaveValue('review');
  await expect(page.locator('#lp-record-goal')).toHaveText('Test goal 3');
  const payload = { lang: 'en', text, rate: 300, answers: [] };
  expect(calls).toEqual([
    payload,
    payload,
    { ...payload, answers: [recorded.questions[0] + ' — Two hours.'] },
  ]);
  await page.locator('#lp-reset').click();
  await expect(page.locator('#lp-request')).toHaveValue('');
});
