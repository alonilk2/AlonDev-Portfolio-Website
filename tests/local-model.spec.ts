import { test, expect } from '@playwright/test';

// Explicitly opt in only on the local review machine. CI has no model weights.
if (process.env.LAB_MODEL === '1') {
  test.describe.configure({ mode: 'serial', timeout: 180_000 });
  test.beforeEach(async ({ baseURL, page }) => {
    const origin = new URL(baseURL!).origin;
    expect(origin).toBe('http://127.0.0.1:8771');
    await page.route('**/*', (route) => {
      const request = route.request(),
        url = new URL(request.url());
      return url.origin === origin &&
        (request.method() === 'GET' || ['/api/plan', '/api/intake', '/api/approve'].includes(url.pathname))
        ? route.continue()
        : route.abort();
    });
    await page.addInitScript(() => localStorage.setItem('alondev:analytics', 'no'));
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });
  test('Hebrew dispatch, follow-up in context, and verified receipt', async ({ page }) => {
    await page.goto('/he/lab/');
    await expect(page.locator('#mode')).toContainText('מודל מקומי מחובר');
    await page.fill('#report', 'נועה חולה היום. מצאו מחליפים לשלוש הקריאות שלה.');
    await page.click('#solve');
    await expect(page.locator('#interpreted')).toContainText('נועה', { timeout: 79000 });
    await expect(page.locator('#plan-timing')).toContainText('Qwen');
    await page.fill('#followup', 'בטלו גם את הביקור J05, בלי שעות נוספות');
    await page.click('#revise');
    await expect(page.locator('#interpreted')).toContainText('J05', { timeout: 79000 });
    await expect(page.locator('#interpreted')).toContainText('נועה');
    await expect(page.locator('#overtime')).not.toBeChecked();
    await page.click('#approve');
    await expect(page.locator('#receipt')).toContainText('האישור התקבל');
  });
  test('English limit, Hebrew traffic and verified policy recovery', async ({ page }) => {
    await page.goto('/lab/');
    await expect(page.locator('#mode')).toContainText('Local AI connected');
    await page.fill('#report', 'Amir is sick today. No overtime. Keep it under 150 shekels.');
    await page.click('#solve');
    await expect(page.locator('#interpreted')).toContainText('Amir', { timeout: 79000 });
    await expect(page.locator('#cap')).toHaveValue('150');
    await expect(page.locator('#overtime')).not.toBeChecked();
    await page.click('#reset-day');
    await page.fill('#report', 'מאיה חולה, אמיר חולה, יש עומס של 20 דקות בעיר התחתית');
    await page.click('#solve');
    await expect(page.locator('#interpreted')).toContainText('Traffic +20', { timeout: 79000 });
    await expect(page.locator('#interpreted')).toContainText('Maya');
    await expect(page.locator('#interpreted')).toContainText('Amir');
    await page.click('#reset-day');
    await page.fill('#cap', '0');
    await page.click('#solve');
    await expect(page.locator('#recovery button')).toBeVisible({ timeout: 12000 });
    await page.click('#recovery button');
    await expect(page.locator('#metrics strong').first()).toHaveText('24 / 24', { timeout: 12000 });
  });
  for (const lang of ['en', 'he'])
    test('Local LeadPilot inference, editable scope & approved handoff ' + lang, async ({ page }) => {
      await page.goto((lang === 'he' ? '/he' : '') + '/lab/intake/');
      await page.click('#lp-example');
      await page.fill('#lp-rate', '330');
      await page.click('#lp-generate');
      await expect(page.locator('#lp-meta')).toContainText('Qwen', { timeout: 79000 });
      await expect(page.locator('#lp-cost')).toContainText('₪');
      await expect(page.locator('#lp-mvp')).not.toBeEmpty();
      await expect(page.locator('#lp-transfer')).toBeDisabled();
      const ref = await page.locator('#lp-reference').innerText();
      await page
        .locator('#lp-answers textarea')
        .first()
        .fill(
          lang === 'he'
            ? 'שמירת מקום לשעתיים ותזכורת אוטומטית בדוא״ל.'
            : 'Reserve the place for two hours and send an email reminder.',
        );
      const completed = page.waitForResponse('**/api/intake', { timeout: 79000 });
      await page.click('#lp-refine button');
      expect((await completed).status()).toBe(200);
      await expect(page.locator('#lp-reference')).toHaveText(ref);
      await page.check('#lp-approve');
      await page.click('#lp-transfer');
      await expect(page.locator('#contact-message')).not.toHaveValue('');
    });
}
