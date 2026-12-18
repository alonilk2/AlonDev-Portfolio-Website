# Alon Barenboim · [AlonDev](https://www.alondev.com/)

[English website](https://www.alondev.com/) · [האתר בעברית](https://www.alondev.com/he/) · [Project tools](https://www.alondev.com/tools/) · [מדריכי פיתוח](https://www.alondev.com/he/insights/)

A bilingual portfolio for founders and businesses commissioning software. The site uses Astro and TypeScript. Each language has a home page, a client project, six service pages, twelve guides, three planning tools, an AI engineering overview and two interactive AI demonstrations.

## AI Lab review

Open [the setup and review guide](orchestra/README.md) for the full local model, dispatch optimizer and project discovery tool. A prepared checkout starts with `npm run review`. The plain static build includes labeled recordings for visitors who do not have the local server.

## Local development

Use Node 24 (24.13 or newer) and npm 11.

```sh
npm ci
npm run dev
```

## Check a release

```sh
npm run check
npm run build
npx playwright install --only-shell chromium
npm test
```

The tests start a preview on port 4328. To test an existing preview or deployment, set BASE_URL to its origin. EmailJS submissions are intercepted and Google Analytics tests use a local stub. These checks do not verify inbox delivery or live analytics reporting.

## Bilingual content

- English routes start at / and Hebrew at /he/. Add matching Markdown entries to en/ and he/ in the work, services or insights collections. Use existing frontmatter as a template. Slugs match across languages. Service and guide order is in src/lib/catalog.ts.
- Every public page has a corresponding social card in public/share. After editing titles or adding pages, run npm run build, node scripts/social.mjs, then npm run build again before testing. Commit the updated cards.
- The academy photo and screenshots illustrate the earlier version of the [client site](https://imbarber.com/). They document this project only.
- Manrope, Instrument Serif, Heebo and Frank Ruhl Libre are bundled locally. Their licenses are in public.

## Contact and measurement

The EmailJS browser configuration in Contact.astro reuses the existing template. The subject identifies the source page, service and language. The direct email link is available without JavaScript. Check the recipient in the provider dashboard when it changes. Keep private credentials out of the client.

Optional GA4 measurement runs only on the production origin after opt-in. Keep enhanced measurement disabled for the web stream to prevent duplicate events. Form content and query strings are excluded from analytics. The planning tools calculate locally. Updating a draft does not submit it.

## Publishing

GitHub Actions checks pull requests and publishes only verified builds from master. The canonical origin is https://www.alondev.com/. Keep the Pages custom domain and HTTPS in place. Revert a release commit to roll back and verify the previous deployment, both language roots, a guide, a calculator, the 404 page and contact fallback.
