// Run after npm run build. Rebuild to publish the new static cards.
import { chromium } from 'playwright';
import { globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');
const files = globSync('**/index.html', { cwd: dist }).sort();
if (!files.length) throw new Error('Build the site before generating share images.');

const data = (path, type) =>
  'data:' + type + ';base64,' + readFileSync(resolve(root, path)).toString('base64');
const font = (name) => data('node_modules/@fontsource' + name + '.woff2', 'font/woff2');
const logo = data('public/ab.svg', 'image/svg+xml');
const academyPhoto = data('src/assets/class.jpg', 'image/jpeg');
const styles = `
  @font-face {font-family:Manrope;src:url(${font('-variable/manrope/files/manrope-latin-wght-normal')});font-weight:200 800}
  @font-face {font-family:Instrument;src:url(${font('/instrument-serif/files/instrument-serif-latin-400-italic')});font-style:italic}
  @font-face {font-family:Heebo;src:url(${font('-variable/heebo/files/heebo-hebrew-wght-normal')});font-weight:100 900}
  @font-face {font-family:Frank;src:url(${font('/frank-ruhl-libre/files/frank-ruhl-libre-hebrew-700-normal')});font-weight:700}
  :root{--ink:#101010;--paper:#f8f7f2;--blue:#253dff;--line:#c2c2b9}
  body{margin:0;color:var(--ink);background:var(--paper);font-family:Manrope,Heebo,sans-serif;letter-spacing:-.045em;padding:0 58px}
  header,footer{display:flex;align-items:center;justify-content:space-between}
  header{height:116px;font-weight:800;font-size:34px;letter-spacing:-.055em;border-bottom:2px solid var(--line)}
  header strong{display:flex;align-items:center;gap:20px}
  header img{width:80px}
  header span{font-size:29px;color:var(--blue);font-weight:650;letter-spacing:-.04em}
  main{height:403px;display:grid;grid-template-columns:minmax(0,1fr) 338px;align-items:center;gap:42px}
  h1{font-weight:800;line-height:1.034;letter-spacing:-.055em;text-wrap:balance;margin:0}
  em{font:italic 1.105em/.95 Instrument,serif;letter-spacing:-.025em;color:var(--blue)}
  main svg,main img{width:338px;height:338px;display:block}
  main img{object-fit:cover;object-position:50% 80%;filter:grayscale(1) contrast(1.11)}
  footer{height:107px;font-weight:650;font-size:31px;letter-spacing:-.037em;border-top:2px solid var(--line)}
  footer svg{width:48px;height:48px}
  :lang(he) :is(header,footer,h1){letter-spacing:normal}
  :lang(he) h1{line-height:1.09}
  :lang(he) em{font:700 1.075em/1.04 Frank,Manrope,serif;letter-spacing:-.02em}
  :lang(he) footer svg{transform:scaleX(-1)}
`;
const labels = {
  home: ['AI-native product engineer', 'פיתוח מוצרי תוכנה מבוססי AI'],
  'ai-engineering': ['AI engineering', 'פיתוח מערכות AI'],
  lab: ['Interactive AI Lab', 'מעבדת בינה מלאכותית'],
  work: ['Selected work', 'פרויקט לקוח'],
  services: ['Development services', 'שירותי פיתוח'],
  insights: ['Guides for founders and teams', 'מדריכים ליזמים ולעסקים'],
  tools: ['Project planning tools', 'כלים לתכנון פרויקט'],
};

// Sibling language versions share the same geometric motif.
function motif(section, slug) {
  if (slug === 'work/mavlayev-academy') return `<img alt="" src="${academyPhoto}">`;
  const seed = [...slug].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0);
  const repeat = (n, shape) => Array.from({ length: n }, (_, i) => shape(i, n)).join('');
  const outline = 'fill="var(--paper)" stroke="currentColor" stroke-width="7"';
  const serviceMarks = {
    'services/web-development': repeat(
      4,
      (i) => `<g transform="translate(${21 + i * 28} ${38 + i * 29})">
       <rect width="233" height="195" rx="17" ${outline}/><path stroke="currentColor" stroke-width="7" d="M0 46h233"/>
       <circle cx="25" cy="24" r="6"/><circle cx="45" cy="24" r="6"/><circle cx="65" cy="24" r="6"/>
      </g>`,
    ),
    'services/app-development': repeat(
      4,
      (i) => `<g transform="rotate(${i * 17 - 25.5} 180 261)">
      <rect x="106" y="43" width="148" height="256" rx="23" ${outline}/>
      <rect x="156" y="60" width="48" height="9" rx="5"/><rect x="148" y="278" width="64" height="6" rx="3"/>
      </g>`,
    ),
    'services/automation': repeat(
      8,
      (i) =>
        `<rect x="170" y="20" width="133" height="156" rx="65" transform="rotate(${i * 45} 180 180)" ${outline}/>`,
    ),
    'services/saas-development': repeat(
      7,
      (i) => `<ellipse cx="180" cy="${91 + i * 29}" rx="147" ry="66" ${outline}/>`,
    ),
    'services/mvp-development': repeat(
      7,
      (i) =>
        `<path d="M 26 97 h 156 L 320 274 H 164 Z" transform="translate(${i * 7 - 18} ${53 - i * 19})" ${outline}/>`,
    ),
  };
  const art = {
    'ai-engineering': repeat(
      11,
      (i) =>
        `<rect x="102" y="41" width="156" height="278" rx="78" transform="rotate(${i * 16.36} 180 180)" fill="none" stroke="currentColor" stroke-width="6"/>`,
    ),
    lab:
      slug === 'lab/intake'
        ? repeat(
            5,
            (i) =>
              `<g transform="rotate(${i * 12 - 24} 178 256)"><rect x="85" y="42" width="190" height="254" rx="14" ${outline}/><path d="M120 100h62m-62 46h120m-120 32h120m-120 32h84" stroke="currentColor" stroke-width="8"/></g>`,
          )
        : `<path d="M42 256 H118 Q180 256 180 194 V154 Q180 92 242 92 H318 M42 92 H90 Q126 92 144 124 L216 248 Q234 280 270 280 H318" fill="none" stroke="currentColor" stroke-width="12"/>
          <circle cx="42" cy="92" r="23"/><circle cx="42" cy="256" r="23"/><circle cx="318" cy="280" r="23"/><circle cx="318" cy="92" r="23"/><circle cx="180" cy="186" r="34" fill="var(--paper)" stroke="currentColor" stroke-width="11"/>`,
    home: repeat(
      12,
      (i) =>
        `<ellipse cx="180" cy="180" rx="50" ry="166" transform="rotate(${i * 15} 180 180)" fill="none" stroke="currentColor" stroke-width="6"/>`,
    ),
    services:
      serviceMarks[slug] ??
      repeat(
        5 + (seed % 4),
        (i, n) =>
          `<path transform="translate(0 ${(i * 147) / (n - 1)})" d="M 180 18 L 342 106 L 180 194 L 18 106 Z" fill="var(--paper)" stroke="currentColor" stroke-width="7" />`,
      ),
    insights: repeat(
      8 + (seed % 7),
      (i, n) =>
        `<rect x="108" y="40" rx="9" width="144" height="212" transform="rotate(${(i / (n - 1) - 0.5) * (90 + (seed % 46))} 180 204)" fill="var(--paper)" stroke="currentColor" stroke-width="6"/>`,
    ),
    tools: repeat(
      12 + (seed % 10),
      (i, n) =>
        `<rect x="161" y="12" width="${240 / n}" height="${72 + (seed % 44)}" transform="rotate(${(i * 360) / n} 180 180)"/>`,
    ),
  };
  return `<svg viewBox="0 0 360 360" style="color:var(--blue);fill:currentColor">${art[section] || art.home}</svg>`;
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 630 },
    offline: true,
    serviceWorkers: 'block',
  });
  await page.route(/^https?:/, (route) => route.abort());
  await page.setContent(`<!doctype html><html><head><style>${styles}</style></head><body>
    <header><strong><img alt="" src="${logo}"><b></b></strong><span dir="ltr">alondev.com</span></header>
    <main><h1></h1><aside></aside></main>
    <footer><span></span><svg viewBox="0 0 48 48" stroke="var(--blue)" fill="none" stroke-width="4"><path d="M6 42L41 7M7 7H41V41"/></svg></footer>
  </body></html>`);
  await page.evaluate(async () => {
    await Promise.all(
      ['800 90px Manrope', 'italic 90px Instrument', '800 90px Heebo', '700 90px Frank'].map((f) =>
        document.fonts.load(f),
      ),
    );
    await document.fonts.ready;
  });

  for (const file of files) {
    const path = file.replaceAll('\\', '/').replace(/index\.html$/, '');
    const he = path.startsWith('he/');
    const lang = he ? 'he' : 'en';
    const slug = path.replace(/^he\//, '').replace(/\/$/, '') || 'home';
    if (slug === '404') continue;
    const category = slug.split('/')[0];
    const label = labels[category]?.[+he] ?? labels.home[+he];
    const html = readFileSync(join(dist, file), 'utf8');
    const drawn = await page.evaluate(
      async ({ lang, html, graphic, label }) => {
        const source = new DOMParser().parseFromString(html, 'text/html');
        if (source.querySelector('meta[name="robots"]')?.content.includes('noindex')) return false;
        const heading = source.querySelector('main h1');
        heading?.querySelectorAll('br').forEach((node) => node.replaceWith(' '));
        const title = (
          heading?.textContent ||
          source.querySelector('meta[property="og:title"]')?.content ||
          source.title
        ).trim();
        const words = title.replaceAll('-', '‑').split(/\s+/);
        const he = lang === 'he';
        document.documentElement.lang = lang;
        document.documentElement.dir = he ? 'rtl' : 'ltr';
        document.querySelector('header b').textContent = he ? 'אלון ברנבוים' : 'Alon Barenboim';
        document.querySelector('footer span').textContent = label;
        document.querySelector('aside').innerHTML = graphic;
        const accent = document.createElement('em');
        const emphasis = heading?.querySelector('em')?.textContent.trim();
        const count =
          emphasis && title.endsWith(emphasis)
            ? emphasis.split(/\s+/).length
            : Math.max(1, Math.round(words.length / 3));
        const h1 = document.querySelector('h1');
        accent.textContent = words.splice(-count).join(' ');
        h1.replaceChildren(words.length ? words.join(' ') + ' ' : '', accent);
        await Promise.all([...document.images].map((image) => image.decode()));
        for (let size = 112; size >= 44; size -= 2) {
          h1.style.fontSize = size + 'px';
          if (h1.offsetHeight <= 341 && h1.scrollWidth <= h1.clientWidth + 1) return true;
        }
        throw new Error('Social heading overflows its frame: ' + title);
      },
      { lang, html, graphic: motif(category, slug), label },
    );
    if (!drawn) continue;
    const output = join(root, 'public', 'share', lang, slug + '.png');
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, await page.screenshot());
    console.log(`/share/${lang}/${slug}.png`);
  }
} finally {
  await browser.close();
}
