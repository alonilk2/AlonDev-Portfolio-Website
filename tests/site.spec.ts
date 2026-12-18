import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const project = '/work/mavlayev-academy/';
const sections = ['work', 'services', 'about', 'contact'];

for (const path of ['/', '/ai-engineering/', project]) {
  test(`${path} renders metadata, fits small screens and passes accessibility checks`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page).toHaveTitle(/Alon Barenboim/i);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /\S/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://www.alondev.com' + path,
    );
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /^https:\/\//);

    await page.evaluate(() => document.fonts.ready);
    // Include either side of the old desktop switch and one landscape phone.
    for (const width of [
      320, 375, 390, 430, 520, 521, 768, 820, 821, 844, 979, 980, 981, 1024, 1080, 1081, 1440, 1920,
    ]) {
      await page.setViewportSize({ width, height: width === 844 ? 390 : 900 });
      const extent = await page.evaluate(() => document.documentElement.scrollWidth);
      expect.soft(extent, `Horizontal overflow at ${width}px`).toBeLessThanOrEqual(width);
    }

    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      const issues = violations.map(({ id, nodes }) => ({ id, elements: nodes.map((node) => node.target) }));
      expect.soft(issues, `Accessibility at ${width}px`).toEqual([]);
    }
  });
}

for (const root of ['/', '/he/']) {
  test(`${root} distinguishes lab demonstrations from client work and links all capabilities`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(root);
    const he = root === '/he/';
    await expect(page.locator('h1')).toContainText(he ? 'מערכות חכמות' : 'intelligent software');
    await expect(page.locator('#demos .demo')).toContainText(he ? 'נתוני דוגמה' : 'sample data');
    await expect(page.locator('#work h2')).toContainText(he ? 'לקוח' : 'client');
    await expect(page.locator('#services li')).toHaveCount(6);
    await expect(page.locator('#services a[href^="' + root + 'services/"]')).toHaveCount(6);
    await expect(page.locator('#navigation a[href="' + root + 'lab/"]')).toBeVisible();
    await expect(page.locator('#demos .demo')).toHaveAttribute('href', root + 'lab/');
    await expect(page.locator('#demos a[href="' + root + 'lab/intake/"]')).toBeVisible();
    await page.locator('#navigation a[href="' + root + 'ai-engineering/"]').click();
    expect(new URL(page.url()).pathname).toBe(root + 'ai-engineering/');
    await expect(page.locator('#agents a')).toHaveAttribute('href', root + 'lab/');
    await expect(page.locator('#applications a')).toHaveAttribute('href', root + 'lab/intake/');
    await expect(page.locator('#integrations a')).toHaveAttribute(
      'href',
      'https://github.com/alonilk2/openapi-mcp-generator',
    );
    await expect(page.locator('#contact-form')).toHaveAttribute('data-subject', /ai-engineering/);
    await page.locator('.headline a[href="#contact"]').click();
    await expect(page.locator('#contact')).toBeInViewport();
  });
}

test('desktop navigation, project deep link and return to contact', async ({ page }) => {
  await page.goto('/');
  for (const section of sections) {
    await page.locator(`header a[href$="#${section}"]`).filter({ visible: true }).click();
    await expect(page).toHaveURL(new RegExp('#' + section + '$'));
    await expect(page.locator('#' + section)).toBeInViewport();
  }
  await page.getByRole('link', { name: /view case study/i }).click();
  await expect(page).toHaveURL(/\/work\/mavlayev-academy\/$/);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Mavlayev/i);
  await expect(page.locator('a[href^="https://imbarber.com"]').first()).toBeVisible();
  await page.locator('header a[href$="#contact"]').filter({ visible: true }).click();
  await expect(page.locator('#contact')).toBeInViewport();
});

test('mobile navigation supports keyboard, dismissal and reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const menu = page.getByRole('button', { name: /menu/i });
  await menu.press('Enter');
  const work = page.locator('header a[href$="#work"]').filter({ visible: true });
  await expect(work).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(menu).toBeFocused();
  await menu.click();
  await work.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#work')).toBeInViewport();
  await page
    .getByRole('link', { name: /start a project/i })
    .first()
    .click();
  await expect(page.locator('#contact')).toBeInViewport();
});

test('core content and direct email work without JavaScript', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ javaScriptEnabled: false, baseURL });
  try {
    await page.goto('/');
    for (const section of sections) {
      await expect(page.locator('#' + section)).toBeVisible();
    }
    await expect(page.locator('#contact a[href^="mailto:"]').first()).toBeVisible();
    await page.getByRole('link', { name: /view case study/i }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Mavlayev/i);
  } finally {
    await page.close();
  }
});

test('a missing URL returns a 404 page with a link home', async ({ page }) => {
  const response = await page.goto('/missing-page-for-test/');
  expect(response?.status()).toBe(404);
  await expect(page.locator('a[href="/"]').first()).toBeVisible();
});
