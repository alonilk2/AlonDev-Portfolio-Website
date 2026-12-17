# Alon Barenboim · [alondev.com](https://www.alondev.com/)

An English portfolio for people commissioning custom software. Astro generates the home page, each case study and the 404 page as static HTML. Navigation and email work without JavaScript.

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

The tests start a preview on port 4328. To test an existing preview or deployment, set BASE_URL to its origin before running npm test. The contact test intercepts EmailJS and blocks all other outgoing submissions. It does not prove inbox delivery.

## Content and media

- Add each case study to src/content/work as Markdown. Use the Mavlayev entry as a template. Its filename sets the URL under /work/. Add the matching local images in src/assets.
- The academy photo comes from [the client site](https://imbarber.com/assets/images/IMG_2174-min.jpg). The other images capture its [live interface](https://imbarber.com/). They document this project only.
- Manrope and Instrument Serif are bundled locally. Their licenses are in public.
- The public EmailJS browser configuration in Contact.astro reuses the original template. Map fullname, email, subject and content in EmailJS. Keep private credentials out of the client. There is no server-side storage here.

## Publishing

The Portfolio workflow checks pull requests and builds on master. Only master deploys the verified dist artifact to GitHub Pages. The canonical origin is https://www.alondev.com/ and the Pages custom domain must match it.

For a normal rollback, revert the release on master and check the deployment. For emergency recovery of the pre-redesign version, the previous website2 branch at 39a7d0d3f518297a1a18f68edf95acf0cda33d58 retains the old published files. Restore Pages publishing from its root and confirm the domain and HTTPS. Check the home page, case study, 404 and contact fallback after a release.
