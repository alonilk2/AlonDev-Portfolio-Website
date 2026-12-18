import { expect, test } from '@playwright/test';

test('Hebrew headline uses a single bold typeface without spilling into the next column', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/he/');
  await page.evaluate(() => document.fonts.ready);
  const accent = page.locator('.hero h1 em');
  await expect(accent).toHaveCSS('font-family', /Heebo/);
  await expect(accent).toHaveCSS('font-weight', '800');
  await expect(accent).toHaveCSS('font-style', 'normal');

  for (const width of [320, 390, 520, 521, 820, 821, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const fits = await accent.evaluate((el) => {
      const bounds = el.closest('h1')!.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      return Array.from(range.getClientRects()).every(
        (line) => line.left >= bounds.left - 1 && line.right <= bounds.right + 1,
      );
    });
    expect(fits, 'Headline fits at ' + width + 'px').toBe(true);
  }

  await page.goto('/');
  await expect(accent).toHaveCSS('font-family', /Instrument Serif/);
  await expect(accent).toHaveCSS('font-style', 'italic');
});
