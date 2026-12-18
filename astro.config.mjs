import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://www.alondev.com',
  trailingSlash: 'always',
  i18n: {
    locales: ['en', 'he'],
    defaultLocale: 'en',
    routing: { prefixDefaultLocale: false, redirectToDefaultLocale: false },
  },
  integrations: [sitemap()],
  devToolbar: { enabled: false },
});
