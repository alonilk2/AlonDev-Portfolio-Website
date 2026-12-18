import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

// The scenarios only edit a local draft. Block any external submissions even when testing a deployed build.
test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await page.route('**/*', (route) => {
    const request = route.request();
    if (request.method() === 'GET' && new URL(request.url()).origin === origin) return route.continue();
    return route.abort();
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

test('project scope changes the sample budget and preserves a contact draft', async ({ page }) => {
  await page.goto('/tools/project-estimator/');
  const form = page.locator('#estimate');
  await expect(form.locator('[data-value=hours]')).toHaveText('68–124');
  await form.locator('input[name=rate]').fill('100');
  await expect(form.locator('[data-value=budget]')).toContainText('₪6,800 – ₪12,400');
  await form.locator('select[name=platform]').selectOption('3');
  await expect(form.locator('[data-value=hours]')).toHaveText('104–196');
  await form.locator('select[name=product]').selectOption('1');
  await expect(form.locator('select[name=platform]')).toBeDisabled();
  await expect(form.locator('[data-value=hours]')).toHaveText('46–84');
  const message = page.locator('#contact-message');
  await message.fill('Please call tomorrow.');
  await form.locator('[data-prefill]').click();
  await expect(message).toHaveValue(/^Please call tomorrow\.[\s\S]+Business website/);
  const value = await message.inputValue();
  await form.locator('[data-prefill]').click();
  await expect(message).toHaveValue(value);
  await form.locator('[type=reset]').click();
  await expect(form.locator('[data-value=hours]')).toHaveText('68–124');
});

test('automation returns account for recurring fees, zero cost and negative savings', async ({ page }) => {
  await page.goto('/he/tools/automation-roi/');
  const form = page.locator('#automation');
  await expect(form.locator('[data-value=net]')).toHaveText('₪15,400');
  await expect(form.locator('[data-value=saved]')).toHaveText('195');
  await expect(form.locator('[data-value=roi]')).toHaveText('192.5%');
  await form.locator('[name=share]').fill('0');
  await expect(form.locator('[data-value=net]')).toHaveText('-₪8,000');
  await expect(form.locator('[data-value=months]')).toContainText('אין החזר');
  await form.locator('[name=setup]').fill('0');
  await form.locator('[name=monthly]').fill('0');
  await expect(form.locator('[data-value=roi]')).toHaveText('ללא עלות');
  await form.locator('[name=share]').fill('101');
  await expect(form.locator('[data-value=net]')).toHaveText('—');
  await form.locator('[data-prefill]').click();
  await expect(page.locator('#contact-message')).toHaveValue('');
});

test('a Hebrew brief downloads locally and can be copied to the inquiry form', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto('/he/tools/project-brief/');
  const form = page.locator('#brief');
  await form.locator('[name=goal]').fill('רישום לסדנאות');
  await form.locator('[name=users]').fill('מנהלי סטודיו ותלמידים');
  await form.locator('[data-download]').click();
  await expect(form.locator('[name=journey]')).toBeFocused();
  await form.locator('[name=journey]').fill('בחירת תאריך וקבלת אישור');
  const event = page.waitForEvent('download');
  await form.locator('[data-download]').click();
  const download = await event;
  expect(download.suggestedFilename()).toBe('project-brief-he.txt');
  const brief = await readFile(await download.path(), 'utf8');
  expect(brief).toContain('רישום לסדנאות');
  expect(brief).toContain('בחירת תאריך וקבלת אישור');
  await form.locator('[data-prefill]').click();
  await expect(page.locator('#contact-message')).toHaveValue(brief.replace(/^\uFEFF/, ''));
});
