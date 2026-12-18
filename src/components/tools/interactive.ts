const currency = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'ILS',
  maximumFractionDigits: 0,
});
export const money = (value: number) => currency.format(value);
const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
export const number = (value: number) => decimal.format(value);

interface ToolContext {
  form: HTMLFormElement;
  panel: HTMLElement;
  he: boolean;
  output: (name: string, value: string) => void;
}

export function bindTool(id: string, update: (context: ToolContext) => string) {
  const root = document.getElementById(id);
  if (!root) return;
  const he = root.dataset.lang === 'he';
  const form = root.querySelector('form')!;
  const panel = root.querySelector<HTMLElement>('.tool-panel')!;
  const feedback = panel.querySelector<HTMLElement>('[data-feedback]')!;
  const output = (name: string, value: string) => {
    panel.querySelector<HTMLElement>(`[data-value="${name}"]`)!.textContent = value;
  };
  const fields = form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    'input[required], textarea[required]',
  );
  const refresh = () => {
    feedback.textContent = '';
    for (const field of fields) {
      field.setCustomValidity(
        field.value && !field.value.trim() ? (he ? 'נא למלא את השדה.' : 'Please enter a value.') : '',
      );
    }
    return update({ form, panel, he, output });
  };

  form.addEventListener('input', refresh);
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('reset', () => requestAnimationFrame(refresh));
  panel.querySelector('[data-download]')?.addEventListener('click', () => {
    const brief = refresh();
    if (!form.reportValidity() || !brief) return;
    const href = URL.createObjectURL(new Blob(['\uFEFF', brief], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = href;
    link.download = `project-brief-${he ? 'he' : 'en'}.txt`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(href), 30000);
  });

  let previous = '';
  panel.querySelector('[data-prefill]')!.addEventListener('click', () => {
    const draft = refresh();
    if (!form.reportValidity() || !draft) return;
    const message = document.querySelector<HTMLTextAreaElement>('#contact-message');
    if (!message || message.closest('[hidden]') || message.readOnly) {
      feedback.textContent = he
        ? 'טופס הפנייה אינו זמין כרגע. אפשר לנסות שוב או לפנות בדוא״ל.'
        : 'The form is currently unavailable. Please try again or email me.';
      return;
    }
    // Only replace a previous draft that the visitor has left intact.
    const typed =
      previous && message.value.endsWith(previous)
        ? message.value.slice(0, -previous.length).trimEnd()
        : message.value.trimEnd();
    const next = [typed, draft].filter(Boolean).join('\n\n');
    if (message.maxLength >= 0 && next.length > message.maxLength) {
      feedback.textContent = he
        ? 'ההודעה ארוכה מדי. יש לקצר את הטקסט שכבר בטופס ולנסות שוב.'
        : 'Please shorten the existing message in the contact form and try again.';
      return;
    }
    previous = draft;
    message.value = next;
    message.dispatchEvent(new Event('input', { bubbles: true }));
    message.rows = Math.max(message.rows, 8);
    message.focus({ preventScroll: true });
    message.setSelectionRange(0, 0);
    message.scrollTop = 0;
    message.scrollIntoView({ block: 'center' });
  });
  form.querySelector('fieldset')!.disabled = false;
  refresh();
  panel.querySelectorAll('button').forEach((button) => {
    button.disabled = false;
  });
}
