const measurementId = 'G-QC6WZCPE54';
const production = 'https://www.alondev.com';
const storageKey = 'alondev:analytics';
type Choice = 'yes' | 'no' | null;
type EventName =
  | 'page_view'
  | 'view_service'
  | 'view_project'
  | 'start_project'
  | 'switch_language'
  | 'click_email'
  | 'visit_project'
  | 'form_start'
  | 'generate_lead'
  | 'copy_email';

declare global {
  interface Window {
    dataLayer?: IArguments[];
    'ga-disable-G-QC6WZCPE54'?: boolean;
  }
}

// Keep the Google command queue completely absent until consent.
function gtag(..._args: unknown[]) {
  (window.dataLayer ??= []).push(arguments);
}

function readChoice(): Choice {
  try {
    const saved = localStorage.getItem(storageKey);
    return saved === 'yes' || saved === 'no' ? saved : null;
  } catch {
    return null;
  }
}

function googleOrigin() {
  if (!document.referrer) return '';
  try {
    const { origin } = new URL(document.referrer);
    return origin === 'https://www.google.com' || origin === 'https://www.google.co.il' ? origin + '/' : '';
  } catch {
    return '';
  }
}

export function setupAnalytics() {
  const settings = document.querySelector<HTMLButtonElement>('#analytics-settings')!;
  const panel = document.querySelector<HTMLElement>('#analytics-consent')!;
  const accept = document.querySelector<HTMLButtonElement>('#analytics-accept')!;
  const decline = document.querySelector<HTMLButtonElement>('#analytics-decline')!;
  // Only use values written into the static page at build time. A 404 has no canonical.
  const href = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;
  const canonical = href ? new URL(href) : null;
  const activeSite = location.origin === production && canonical?.origin === production;
  const path = canonical?.pathname ?? '/';
  const language = document.documentElement.lang === 'he' ? 'he' : 'en';
  const context = {
    page_location: production + path,
    page_referrer: '',
    page_title: document.querySelector<HTMLMetaElement>('meta[property="og:title"]')?.content ?? 'AlonDev',
    language,
  };
  let choice: Choice = null;
  let initialized = false;
  let started = false;
  let returnFocus = false;

  function track(event: EventName) {
    if (activeSite && choice === 'yes') gtag('event', event, { ...context, send_to: measurementId });
  }

  function enable() {
    if (!activeSite) return;
    context.page_referrer = googleOrigin();
    window['ga-disable-G-QC6WZCPE54'] = false;
    const consent = {
      analytics_storage: 'granted',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    };
    gtag('consent', initialized ? 'update' : 'default', consent);
    if (!initialized) {
      initialized = true;
      gtag('js', new Date());
      gtag('config', measurementId, {
        ...context,
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
        cookie_domain: 'none',
        cookie_flags: 'SameSite=Lax;Secure',
      });
      const script = document.createElement('script');
      script.async = true;
      script.referrerPolicy = 'no-referrer';
      script.src = 'https://www.googletagmanager.com/gtag/js?id=' + measurementId;
      document.head.append(script);
    }
    track('page_view');
    if (/^\/(he\/)?services\/[^/]+\/$/.test(path)) track('view_service');
    if (/^\/(he\/)?work\/[^/]+\/$/.test(path)) track('view_project');
  }

  function applyChoice(next: Choice) {
    const previous = choice;
    choice = next;
    panel.hidden = next !== null;
    settings.setAttribute('aria-expanded', String(!panel.hidden));
    accept.setAttribute('aria-pressed', String(next === 'yes'));
    decline.setAttribute('aria-pressed', String(next === 'no'));
    if (previous === next) return;
    if (next === 'yes') {
      enable();
    } else if (activeSite && previous === 'yes') {
      window['ga-disable-G-QC6WZCPE54'] = true;
      gtag('consent', 'update', { analytics_storage: 'denied' });
      for (const name of ['_ga', '_ga_' + measurementId.slice(2)]) {
        document.cookie = name + '=; Max-Age=0; Path=/; Secure; SameSite=Lax';
      }
    }
  }

  function save(next: 'yes' | 'no') {
    try {
      localStorage.setItem(storageKey, next);
    } catch {
      // Browsers blocking storage can still choose for this page.
    }
    applyChoice(next);
    restoreFocus();
  }

  function restoreFocus() {
    if (returnFocus) settings.focus({ preventScroll: true });
    returnFocus = false;
  }

  // Keep the bottom of the page reachable, even with text zoom or a rotated phone.
  const root = document.documentElement;
  new ResizeObserver(() => {
    root.style.setProperty('--consent-space', panel.hidden ? '0px' : panel.offsetHeight + 8 + 'px');
  }).observe(panel);

  settings.hidden = false;
  settings.setAttribute('aria-controls', panel.id);
  settings.addEventListener('click', () => {
    returnFocus = true;
    panel.hidden = false;
    settings.setAttribute('aria-expanded', 'true');
    (choice === 'yes' ? accept : decline).focus({ preventScroll: true });
  });
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      panel.hidden = true;
      settings.setAttribute('aria-expanded', 'false');
      restoreFocus();
    }
  });
  accept.addEventListener('click', () => save('yes'));
  decline.addEventListener('click', () => save('no'));
  window.addEventListener('storage', (event) => {
    if (event.key === storageKey || event.key === null) applyChoice(readChoice());
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) applyChoice(readChoice());
  });
  applyChoice(readChoice());

  document.addEventListener('click', (event) => {
    if (choice !== 'yes' || !(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>('a[href]');
    if (!link) return;
    if (link.matches('.language-switch')) track('switch_language');
    else if (link.protocol === 'mailto:') track('click_email');
    else if (link.origin === 'https://imbarber.com') track('visit_project');
    else if (link.origin === production && link.hash === '#contact') track('start_project');
  });
  document.querySelector('#contact-form')?.addEventListener('input', () => {
    if (!started && choice === 'yes') {
      started = true;
      track('form_start');
    }
  });
  document.addEventListener('alondev:track', (event) => {
    if (!(event instanceof CustomEvent)) return;
    if (event.detail === 'generate_lead' || event.detail === 'copy_email') track(event.detail);
  });
}
