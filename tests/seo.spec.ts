import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const site = 'https://www.alondev.com';

test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await page.route('**/*', (route) => {
    const req = route.request();
    if (req.method() === 'GET' && new URL(req.url()).origin === origin) return route.continue();
    return route.abort();
  });
});

test('sitemap pages have unique metadata, translated counterparts and working internal links', async ({
  page,
  request,
  baseURL,
}) => {
  test.setTimeout(90_000);
  const xml = await readFile('dist/sitemap-0.xml', 'utf8');
  const urls = await page.evaluate((source) => {
    const sitemap = new DOMParser().parseFromString(source, 'application/xml');
    return Array.from(sitemap.querySelectorAll('url > loc'), (node) => node.textContent.trim());
  }, xml);
  const paths = urls.map((loc) => {
    const { pathname } = new URL(loc);
    expect(loc).toBe(site + pathname);
    return pathname;
  });
  expect(new Set(paths).size).toBe(paths.length);
  for (const prefix of ['', '/he']) {
    for (const route of [
      '/',
      '/ai-engineering/',
      '/lab/',
      '/lab/intake/',
      '/insights/',
      '/tools/',
      '/work/mavlayev-academy/',
    ]) {
      expect(paths).toContain(prefix + route);
    }
    // Keep coverage as new services, guides and tools are added.
    for (const [section, minimum] of Object.entries({ services: 6, insights: 12, tools: 3 })) {
      const pattern = new RegExp('^' + prefix + '/' + section + '/[^/]+/$');
      expect(
        paths.filter((path) => pattern.test(path)).length,
        prefix + '/' + section,
      ).toBeGreaterThanOrEqual(minimum);
    }
  }

  const titles = new Map<string, string>();
  const descriptions = new Map<string, string>();
  const ids = new Map<string, Set<string>>();
  const links = new Map<string, string>();
  const cards = new Set<string>();
  const preview = new URL(baseURL!).origin;

  async function checkPage(path: string) {
    const response = await request.get(preview + path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(200);
    // Parse the initial HTML without running its scripts or visiting links in the document.
    const info = await page.evaluate(
      (html) => {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const attrs = (selector: string, key: string) =>
          Array.from(doc.querySelectorAll(selector), (element) => element.getAttribute(key)!.trim());
        return {
          lang: doc.documentElement.lang,
          dir: doc.documentElement.dir,
          title: doc.title.trim(),
          descriptions: attrs('meta[name="description"]', 'content'),
          canonical: attrs('link[rel="canonical"]', 'href'),
          alternates: Array.from(doc.querySelectorAll('link[rel="alternate"][hreflang]'), (node) => [
            node.getAttribute('hreflang'),
            node.getAttribute('href'),
          ]),
          robots: attrs('meta[name="robots"]', 'content').join(','),
          headings: Array.from(doc.querySelectorAll('h1'), (h) => h.textContent.trim()),
          card: attrs('meta[property="og:image"]', 'content')[0],
          schema: Array.from(doc.querySelectorAll('script[type="application/ld+json"]')).flatMap((s) =>
            JSON.parse(s.textContent)['@graph'].map((entity: Record<string, string>) => entity['@type']),
          ),
          ids: attrs('[id]', 'id'),
          links: attrs('a[href]', 'href'),
        };
      },
      await response.text(),
    );

    const hebrew = path.startsWith('/he/');
    const englishPath = hebrew ? path.slice(3) : path;
    const english = site + englishPath;
    const translated = '/he' + englishPath;
    expect(paths, path).toContain(hebrew ? englishPath : translated);
    expect(info.lang, path).toBe(hebrew ? 'he' : 'en');
    expect(info.dir, path).toBe(hebrew ? 'rtl' : 'ltr');
    expect(info.canonical, path).toEqual([site + path]);
    expect(info.alternates, path).toHaveLength(3);
    expect(Object.fromEntries(info.alternates), path).toEqual({
      en: english,
      he: site + translated,
      'x-default': english,
    });
    expect(info.robots, path).not.toMatch(/\b(noindex|none)\b/i);
    const language = hebrew ? /[א-ת]/ : /[a-z]/i;
    expect(info.headings, path).toEqual([expect.stringMatching(language)]);
    expect(info.descriptions, path).toEqual([expect.stringMatching(language)]);
    expect(info.title, path).toMatch(language);
    const card = new URL(info.card);
    expect(card.origin, path).toBe(site);
    expect(cards.has(card.pathname), 'Duplicate social image ' + path).toBe(false);
    cards.add(card.pathname);
    const header = await readFile('dist' + card.pathname);
    expect(header.toString('ascii', 1, 4)).toBe('PNG');
    expect([header.readUInt32BE(16), header.readUInt32BE(20)]).toEqual([1200, 630]);
    expect(info.schema).toEqual(expect.arrayContaining(['Person', 'WebSite']));
    if (englishPath !== '/') expect(info.schema).toContain('BreadcrumbList');
    if (englishPath.startsWith('/services/') || englishPath === '/ai-engineering/') {
      expect(info.schema).toContain('Service');
    }
    if (/^\/insights\/.+/.test(englishPath)) expect(info.schema).toContain('Article');
    if (englishPath.startsWith('/work/')) expect(info.schema).toContain('CreativeWork');
    const description = info.descriptions[0];
    expect(titles.get(info.title), 'Duplicate title on ' + path).toBeUndefined();
    expect(descriptions.get(description), 'Duplicate description on ' + path).toBeUndefined();
    titles.set(info.title, path);
    descriptions.set(description, path);
    ids.set(path, new Set(info.ids));
    for (const href of info.links) {
      const link = new URL(href, site + path);
      if (link.origin === site || link.origin === preview) links.set(link.pathname + link.hash, path);
    }
  }

  for (let i = 0; i < paths.length; i += 4) await Promise.all(paths.slice(i, i + 4).map(checkPage));
  for (const [href, from] of links) {
    const { pathname, hash } = new URL(href, site);
    const target = ids.get(pathname);
    expect(target, 'Missing page ' + href + ' linked from ' + from).toBeDefined();
    if (hash)
      expect(target, 'Missing anchor ' + href + ' linked from ' + from).toContain(
        decodeURIComponent(hash.slice(1)),
      );
  }
});

for (const path of ['/he/', '/he/ai-engineering/', '/he/services/custom-software/']) {
  test('mobile Hebrew content is readable and accessible on ' + path, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toBeVisible();
    await expect(heading).toContainText(/[א-ת]/);
    await expect(page.locator('html')).toHaveCSS('direction', 'rtl');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(violations.map(({ id, nodes }) => ({ id, elements: nodes.map((node) => node.target) }))).toEqual(
      [],
    );
  });
}

test('language toggle follows the page and section, and works without JavaScript', async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto('/#services');
  const toggle = page.locator('header .language-switch');
  await expect(toggle).toHaveAttribute('href', '/he/#services');
  await toggle.click();
  await expect(page).toHaveURL(/\/he\/#services$/);
  await expect(page.locator('#services')).toBeInViewport();
  await page.goto('/ai-engineering/#agents');
  await expect(toggle).toHaveAttribute('href', '/he/ai-engineering/#agents');
  await toggle.click();
  await expect(page).toHaveURL(/\/he\/ai-engineering\/#agents$/);
  await expect(page.locator('#agents')).toBeInViewport();
  await page.goto('/he/tools/project-estimator/');
  await toggle.click();
  await expect(page).toHaveURL(/\.com\/tools\/project-estimator\/$|:\d+\/tools\/project-estimator\/$/);
  const plain = await browser.newPage({ javaScriptEnabled: false, baseURL });
  try {
    await plain.goto('/he/insights/course-registration/');
    await plain.locator('header .language-switch').click();
    expect(new URL(plain.url()).pathname).toBe('/insights/course-registration/');
  } finally {
    await plain.close();
  }
});
