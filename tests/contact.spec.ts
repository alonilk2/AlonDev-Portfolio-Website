import { expect, test } from '@playwright/test';

const sample = {
  fullname: 'Test Project',
  email: 'project@example.test',
  content: 'A scheduling tool for a small team.',
};

test('validate locally, prevent duplicate sends and preserve a failed inquiry for retry', async ({
  page,
  context,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin;
  const submissions: unknown[] = [];
  let finishFirst!: () => void;
  const pending = new Promise<void>((resolve) => {
    finishFirst = resolve;
  });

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
    if (submissions.length === 1) {
      await pending;
      return route.fulfill({ status: 503, headers, body: 'Service unavailable' });
    }
    return route.fulfill({ status: 200, headers, body: 'OK' });
  });

  await page.goto('/#contact');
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
  await expect(message).toHaveValue(sample.content);
  await expect(email).toHaveValue(sample.email);
  await expect(name).toHaveValue(sample.fullname);
  await submit.click();
  await expect(status).toContainText(/message was sent/i);
  expect(submissions).toHaveLength(2);
  expect(submissions[1]).toEqual(submissions[0]);
});
