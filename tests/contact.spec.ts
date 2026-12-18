import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const sample = {
  fullname: 'Test Project',
  email: 'project@example.test',
  content: 'A scheduling tool for a small team.',
};

async function mockContact(context: BrowserContext, baseURL: string, failFirst?: Promise<void>) {
  const origin = new URL(baseURL).origin;
  const submissions: unknown[] = [];

  // Fail closed even if the SDK or form endpoint changes, including on a live BASE_URL.
  await context.route('**/*', async (route) => {
    const request = route.request();
    if (request.method() === 'GET' && new URL(request.url()).origin === origin) {
      return route.continue();
    }
    if (request.url() !== 'https://api.emailjs.com/api/v1.0/email/send') {
      return route.abort();
    }
    const headers = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'POST',
      'Access-Control-Allow-Headers': 'Content-Type',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (request.method() !== 'POST') return route.abort();
    submissions.push(request.postDataJSON().template_params);
    if (submissions.length === 1 && failFirst) {
      await failFirst;
      return route.fulfill({ status: 503, headers, body: 'Service unavailable' });
    }
    return route.fulfill({ status: 200, headers, body: 'OK' });
  });
  return submissions;
}

async function contactEvents(page: Page) {
  return page.evaluateHandle(() => {
    const events: string[] = [];
    document.addEventListener('alondev:track', (e) => {
      const name = (e as CustomEvent).detail;
      if (name === 'generate_lead' || name === 'copy_email') events.push(name);
    });
    return events;
  });
}

test('validate locally, prevent duplicate sends and preserve a failed inquiry for retry', async ({
  page,
  context,
  baseURL,
}) => {
  let finishFirst!: () => void;
  const pending = new Promise<void>((resolve) => {
    finishFirst = resolve;
  });
  const submissions = await mockContact(context, baseURL!, pending);

  await page.goto('/#contact');
  const events = await contactEvents(page);
  const form = page.locator('#contact-form');
  const name = form.getByLabel('Your name');
  const email = form.getByLabel('Email address');
  const message = form.getByLabel('Tell me about your project');
  const submit = form.getByRole('button', { name: /send message|sending/i });
  const status = page.locator('#contact-status');
  await submit.click();
  await expect(name).toBeFocused();
  await name.fill(sample.fullname);
  await email.fill('not-an-email');
  await message.fill(sample.content);
  await submit.click();
  await expect(email).toBeFocused();
  expect(submissions).toHaveLength(0);

  await email.fill(sample.email);
  try {
    await submit.click();
    await expect.poll(() => submissions.length).toBe(1);
    await expect(submit).toBeDisabled();
    await email.press('Enter');
    expect(submissions[0]).toMatchObject(sample);
  } finally {
    finishFirst();
  }
  await expect(status).toContainText(/try again/i);
  expect(await events.jsonValue()).toEqual([]);
  await expect(message).toHaveValue(sample.content);
  await expect(email).toHaveValue(sample.email);
  await expect(name).toHaveValue(sample.fullname);
  await submit.click();
  await expect(status).toContainText(/message was sent/i);
  expect(submissions).toHaveLength(2);
  expect(submissions[1]).toEqual(submissions[0]);
  expect(await events.jsonValue()).toEqual(['generate_lead']);
});

test('Hebrew contact sends the static source and service, keeping visitor data out of the subject', async ({
  page,
  context,
  baseURL,
}) => {
  const submissions = await mockContact(context, baseURL!);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value: string) => {
          if (value !== 'alonbarenboim@gmail.com') throw Error('Wrong address');
        },
      },
    }),
  );
  await page.goto('/he/services/custom-software/?ref=sample-only#contact');
  const events = await contactEvents(page);
  await page.getByRole('button', { name: 'העתקת כתובת הדוא״ל' }).click();
  await expect(page.locator('#copy-status')).toContainText('הועתקה');
  const form = page.locator('#contact-form');
  await expect(form).toHaveCSS('direction', 'rtl');
  await form.getByLabel('שם מלא').fill(sample.fullname);
  const email = form.getByLabel('כתובת דוא״ל');
  await expect(email).toHaveCSS('direction', 'ltr');
  await email.fill(sample.email);
  await form.getByLabel('ספרו לי על הפרויקט').fill(sample.content);
  await form.getByRole('button', { name: 'שליחת הודעה' }).click();
  await expect(page.locator('#contact-status')).toHaveText('תודה! ההודעה נשלחה.');
  expect(submissions).toEqual([
    {
      ...sample,
      subject: 'פנייה לפרויקט חדש – AlonDev [he | custom-software] /he/services/custom-software/',
    },
  ]);
  expect(await events.jsonValue()).toEqual(['copy_email', 'generate_lead']);
});
