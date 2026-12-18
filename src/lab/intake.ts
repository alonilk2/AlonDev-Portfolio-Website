type Result = {
  goal: string;
  audience: string;
  questions: string[];
  mvp: string[];
  future: string[];
  architecture: string[];
  timeline: string[];
  risks: string[];
  proposal: string;
  reply: string;
  task: string;
  agenda: string[];
  estimate: {
    rate: number;
    hours: [number, number];
    cost: [number, number];
    weeks: [number, number];
    lines: { label: string; min: number; max: number }[];
    note: string;
  };
  meta: { model: string; tokens: number; ms: number };
};

const groups = ['mvp', 'future', 'architecture', 'timeline', 'risks', 'agenda'] as const;
const number = new Intl.NumberFormat('en-US');
const range = ([min, max]: number[], unit = '') =>
  unit + number.format(min) + (min === max ? '' : '–' + unit + number.format(max));

function download(content: string, type: string, filename: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type: type + ';charset=utf-8' }));
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

// Fold UTF-8 content lines by octet count, including the continuation space (RFC 5545).
function foldLine(line: string) {
  const encoder = new TextEncoder();
  let bytes = 0,
    output = '';
  for (const character of line) {
    const width = encoder.encode(character).length;
    if (bytes + width > 75) {
      output += '\r\n ';
      bytes = 1;
    }
    output += character;
    bytes += width;
  }
  return output;
}
const dateStamp = (date: Date) =>
  date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
const calendarText = (text: string) => text.replace(/[\\;,]/g, '\\$&').replace(/\r\n|\r|\n/g, '\\n');

export function startIntake() {
  const he = document.documentElement.lang === 'he';
  const lang = he ? 'he' : 'en';
  const t = (english: string, hebrew: string) => (he ? hebrew : english);
  const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById('lp-' + id) as T;
  const input = el<HTMLTextAreaElement>('request');
  const rate = el<HTMLInputElement>('rate');
  const output = el('output');
  const example = el<HTMLButtonElement>('example');
  const retry = el<HTMLButtonElement>('retry');
  const generate = el<HTMLButtonElement>('generate');
  const proposal = el<HTMLTextAreaElement>('proposal');
  const approve = el<HTMLInputElement>('approve');
  const transfer = el<HTMLButtonElement>('transfer');
  const reset = el<HTMLButtonElement>('reset');
  const form = document.querySelector<HTMLFormElement>('#intake-form')!;
  const refine = el<HTMLFormElement>('refine');
  const complete = el('local-task').querySelector('input')!;
  const stage = el<HTMLSelectElement>('stage');
  const when = el<HTMLInputElement>('when');
  const reference = el('reference');
  const errors: Record<string, string> = {
    busy: t('The model is busy. Try again in a moment.', 'המודל עסוק. נסו שוב בעוד רגע.'),
    invalid_input: t('Check the inquiry, answers and rate.', 'בדקו את פרטי הפנייה, התשובות והתעריף.'),
    out_of_scope: t(
      'Describe a software project, website or integration.',
      'תארו פרויקט תוכנה, אתר או חיבור בין מערכות.',
    ),
    unsafe_input: t(
      'Include only the project details and remove instructions to the model.',
      'השאירו רק את פרטי הפרויקט והסירו הוראות למודל.',
    ),
    invalid_output: t(
      'The draft was incomplete. Try a shorter, more specific description.',
      'הטיוטה לא הייתה שלמה. נסו לנסח תיאור קצר וממוקד יותר.',
    ),
    unavailable: t(
      'The local model is unavailable. Retry shortly.',
      'המודל המקומי אינו זמין. נסו שוב בעוד רגע.',
    ),
    sample: t('The recorded example could not load. Try again.', 'טעינת הדוגמה המוקלטת נכשלה. נסו שוב.'),
  };
  let live = false;
  let pending: AbortController | undefined;
  let brief: Result | undefined;
  let answers: string[] = [];
  let previous = '';

  function allowTransfer() {
    transfer.disabled = !approve.checked || !proposal.value.trim() || !!pending;
  }
  function lock(busy: boolean) {
    input.readOnly = rate.readOnly = busy || !live;
    retry.disabled = example.disabled = generate.disabled = busy;
    refine.querySelectorAll('button, textarea').forEach((field) => {
      (field as HTMLButtonElement | HTMLTextAreaElement).disabled = busy;
    });
    output.setAttribute('aria-busy', String(busy));
    allowTransfer();
  }
  function clear() {
    brief = undefined;
    answers = [];
    stage.selectedIndex = 0;
    reference.textContent = '';
    when.value = '';
    when.setCustomValidity('');
    el<HTMLDetailsElement>('meeting').open = false;
    complete.checked = false;
    el('task-status').textContent = '';
    el('local-task').hidden = true;
    for (const id of ['record-goal', 'task', 'goal', 'audience', 'reply', 'questions', 'lines', ...groups])
      el(id).replaceChildren();
    output.hidden = true;
    el('status').textContent = '';
    el('refine-status').textContent = '';
    el('answers').replaceChildren();
    el('feedback').textContent = '';
    el('transfer-status').textContent = '';
    proposal.value = '';
    approve.checked = false;
    allowTransfer();
    input.setCustomValidity('');
  }
  async function detect() {
    lock(true);
    el('mode').textContent = t('Checking model availability…', 'בדיקת זמינות המודל…');
    try {
      const response = await fetch('/api/lab', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
      live = response.ok && (await response.json()).modelReady === true;
    } catch {
      live = false;
    }
    el('mode').textContent = live
      ? t('Local AI model', 'מודל בינה מלאכותית מקומי')
      : t('Recorded example', 'דוגמה מוקלטת');
    el('prompt').textContent = live
      ? t('What would you like to build?', 'מה תרצו לבנות?')
      : t('Sample inquiry', 'פנייה לדוגמה');
    el('hint').textContent = live
      ? t(
          'Use 15–2,500 characters. Enter sample data only and leave out personal details.',
          'הזינו בין 15 ל־2,500 תווים. השתמשו בנתוני דוגמה בלבד וללא פרטים מזהים.',
        )
      : t(
          'This inquiry and rate match a previously recorded run.',
          'הפנייה והתעריף שימשו להפקת האפיון המוקלט.',
        );
    el('disclosure').textContent = live
      ? t(
          'The local model reads your request. A separate calculator estimates the work. Nothing goes to a customer.',
          'המודל המקומי קורא את הבקשה. מחשבון נפרד מעריך את היקף הפיתוח. שום דבר לא נשלח ללקוח.',
        )
      : t(
          'Explore a saved response for this fitness studio. Changing the inquiry or answering follow-up questions requires a connected local model.',
          'כאן תוכלו לעיין בתשובה שנשמרה מראש עבור הסטודיו לכושר. שינוי הפנייה ומענה לשאלות דורשים חיבור למודל המקומי.',
        );
    generate.querySelector('span')!.textContent = live
      ? t('Generate brief', 'הכנת אפיון')
      : t('View recorded brief', 'צפייה באפיון המוקלט');
    example.hidden = !live;
    retry.hidden = live;
    reset.disabled = false;
    lock(false);
  }

  function show(result: Result) {
    if (!reference.textContent) {
      const serial = crypto
        .getRandomValues(new Uint32Array(1))[0]
        .toString(16)
        .toUpperCase()
        .padStart(8, '0');
      reference.textContent = 'DEMO-' + serial;
    }
    el('record-goal').textContent = result.goal;
    for (const field of ['goal', 'audience', 'task', 'reply'] as const) el(field).textContent = result[field];
    for (const group of [...groups, 'questions'] as const) {
      el(group).replaceChildren(
        ...result[group].map((entry) => {
          const item = document.createElement('li');
          item.textContent = entry;
          item.dir = 'auto';
          return item;
        }),
      );
    }
    const { estimate, meta } = result;
    el('meta').textContent =
      (live ? t('Local analysis', 'ניתוח מקומי') : t('Recorded response', 'תשובה מוקלטת')) +
      ' · ' +
      meta.model +
      ' · ' +
      number.format(meta.tokens) +
      t(' tokens', ' אסימונים') +
      ' · ' +
      (meta.ms / 1000).toFixed(1) +
      t(' s', ' שניות');
    el('hours').textContent = range(estimate.hours);
    el('cost').textContent = range(estimate.cost, '₪');
    el('weeks').textContent = range(estimate.weeks);
    el('note').textContent =
      t('Hourly rate', 'תעריף שעתי') + ' ₪' + number.format(estimate.rate) + '. ' + estimate.note;
    el('lines').replaceChildren(
      ...estimate.lines.map(({ label, min, max }) => {
        const row = document.createElement('tr');
        row.insertCell().textContent = label;
        const cell = row.insertCell();
        cell.dir = 'ltr';
        cell.textContent = range([min, max]);
        return row;
      }),
    );
    refine.hidden = !live || answers.length >= 6;
    el('questions').hidden = !refine.hidden;
    el('answers').replaceChildren(
      ...result.questions.map((question) => {
        const label = document.createElement('label');
        label.textContent = question;
        const answer = document.createElement('textarea');
        answer.dir = 'auto';
        answer.rows = 2;
        answer.maxLength = 500 - question.length - 3;
        label.append(answer);
        return label;
      }),
    );
    proposal.value = result.proposal;
    approve.checked = complete.checked = false;
    el('local-task').hidden = true;
    el('create-task').hidden = false;
    for (const id of ['task-status', 'feedback', 'transfer-status']) el(id).textContent = '';
    output.hidden = false;
  }

  async function run(updated: string[] = [], followup = false) {
    if (pending) return;
    const status = el(followup ? 'refine-status' : 'status');
    const controller = new AbortController();
    pending = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(live ? 80000 : 10000)]);
    lock(true);
    status.textContent = live
      ? t(
          'Preparing your brief with the local model. This may take a minute…',
          'המודל המקומי מכין את האפיון. הפעולה עשויה להימשך כדקה…',
        )
      : t('Loading the example…', 'הדוגמה נטענת…');
    try {
      const response = live
        ? await fetch('/api/intake', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal,
            body: JSON.stringify({
              lang,
              text: input.value.trim(),
              rate: rate.valueAsNumber,
              answers: updated,
            }),
          })
        : await fetch('/lab-data/intake-' + lang + '.json', { signal });
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        status.textContent = errors[result.detail] ?? errors[live ? 'unavailable' : 'sample'];
        return;
      }
      answers = updated;
      show(result);
      brief = result;
      status.textContent = '';
    } catch {
      if (!controller.signal.aborted) status.textContent = errors[live ? 'unavailable' : 'sample'];
    } finally {
      if (pending === controller) {
        pending = undefined;
        lock(false);
        if (!output.hidden && !status.textContent) {
          el('title').focus({ preventScroll: true });
          el('title').scrollIntoView({ block: 'start' });
        }
      }
    }
  }

  form.addEventListener('input', clear);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (input.value.trim().length < 15) {
      input.setCustomValidity(t('Add at least 15 characters.', 'הוסיפו לפחות 15 תווים.'));
      input.reportValidity();
      return;
    }
    void run();
  });
  refine.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!live || !brief) return;
    const entries = [...refine.querySelectorAll('textarea')].flatMap((field, i) =>
      field.value.trim() ? [brief!.questions[i] + ' — ' + field.value.trim()] : [],
    );
    if (!entries.length || entries.length + answers.length > 6) {
      el('refine-status').textContent = entries.length
        ? t(
            'You can submit up to six answers across all rounds. Remove a response and try again.',
            'אפשר להזין עד שש תשובות בסך הכול. מחקו תשובה ונסו שוב.',
          )
        : t(
            'Answer at least one question to update the brief.',
            'כדי לעדכן את האפיון, ענו על שאלה אחת לפחות.',
          );
      return;
    }
    void run([...answers, ...entries], true);
  });
  retry.addEventListener('click', () => {
    clear();
    void detect();
  });
  example.addEventListener('click', () => {
    clear();
    input.value = input.dataset.example!;
    input.focus();
  });
  reset.addEventListener('click', () => {
    pending?.abort();
    pending = undefined;
    clear();
    form.reset();
    if (live) input.value = '';
    lock(false);
    input.focus();
  });
  el('create-task').addEventListener('click', () => {
    el('local-task').hidden = false;
    el('create-task').hidden = true;
    el('task-status').textContent = t(
      'Task added to this draft only. A new analysis or reset clears it.',
      'המשימה נוספה לטיוטה בעמוד בלבד. ניתוח חדש או איפוס ימחקו אותה.',
    );
    complete.focus();
  });
  when.addEventListener('input', () => when.setCustomValidity(''));
  el('calendar').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!brief || !when.value) return;
    const start = new Date(when.value);
    // Browsers normalize a nonexistent local time during the spring clock change.
    if (
      !Number.isFinite(start.getTime()) ||
      new Date(start.getTime() - start.getTimezoneOffset() * 60000).toISOString().slice(0, 16) !== when.value
    ) {
      when.setCustomValidity(t('Choose a valid local date and time.', 'בחרו תאריך ושעה מקומיים תקינים.'));
      when.reportValidity();
      return;
    }
    const file = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//AlonDev//LeadPilot//EN',
      'BEGIN:VEVENT',
      'UID:' + reference.textContent + '@alondev.com',
      'DTSTAMP:' + dateStamp(new Date()),
      'DTSTART:' + dateStamp(start),
      'DTEND:' + dateStamp(new Date(start.getTime() + 30 * 60000)),
      'SUMMARY:' + t('Discovery call', 'שיחת היכרות') + ' · ' + reference.textContent,
      'DESCRIPTION:' + calendarText(brief.agenda.join('\n')),
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ]
      .map(foldLine)
      .join('\r\n');
    download(file, 'text/calendar', 'leadpilot-' + reference.textContent + '.ics');
  });
  proposal.addEventListener('input', () => {
    approve.checked = false;
    el('transfer-status').textContent = '';
    allowTransfer();
  });
  approve.addEventListener('change', allowTransfer);
  transfer.addEventListener('click', () => {
    if (!approve.checked || !brief || !proposal.value.trim() || pending) return;
    const message = document.querySelector<HTMLTextAreaElement>('#contact-message')!;
    const feedback = el('transfer-status');
    if (message.readOnly || message.closest('[hidden]')) {
      feedback.textContent = t(
        'The contact form is unavailable. Copy the brief instead.',
        'הטופס אינו זמין כרגע. אפשר להעתיק את האפיון.',
      );
      return;
    }
    const draft = proposal.value.trim();
    const kept =
      previous && message.value.endsWith(previous)
        ? message.value.slice(0, -previous.length).trimEnd()
        : message.value.trimEnd();
    const next = [kept, draft].filter(Boolean).join('\n\n');
    if (next.length > message.maxLength) {
      feedback.textContent = t(
        'Shorten your proposal or the existing message first.',
        'יש לקצר את ההצעה או את ההודעה הקיימת לפני ההעברה.',
      );
      return;
    }
    previous = draft;
    message.value = next;
    message.rows = 8;
    message.dispatchEvent(new Event('input', { bubbles: true }));
    message.focus({ preventScroll: true });
    message.scrollIntoView({ block: 'center' });
    approve.checked = false;
    allowTransfer();
    feedback.textContent = t(
      'Draft added to the form. No message sent.',
      'הטיוטה הועברה לטופס. לא נשלחה הודעה.',
    );
  });

  function markdown(result: Result) {
    const heading = (id: string) => '## ' + el(id).previousElementSibling!.textContent;
    const list = (items: string[]) => items.map((s) => '- ' + s).join('\n');
    const lines = result.estimate.lines.map((row) => row.label + ' — ' + range([row.min, row.max]));
    const task = (el('local-task').hidden ? '' : complete.checked ? '- [x] ' : '- [ ] ') + result.task;
    return [
      '# ' + el('title').textContent,
      el('meta').textContent,
      t('Sample ID', 'מזהה לדוגמה') + ' · ' + reference.textContent,
      t('Pipeline stage', 'שלב הטיפול') + ' · ' + stage.selectedOptions[0].textContent,
      heading('goal'),
      result.goal,
      heading('audience'),
      result.audience,
      ...groups.flatMap((id) => [heading(id), list(result[id])]),
      '## ' + el('followup').querySelector('h3')!.textContent,
      list(result.questions),
      ...(answers.length ? ['## ' + t('Responses', 'תשובות'), list(answers)] : []),
      '## ' + el('estimate').querySelector('h3')!.textContent,
      list(lines),
      ...['hours', 'cost', 'weeks'].map(
        (id) => el(id).previousElementSibling!.textContent + ' — ' + el(id).textContent,
      ),
      el('note').textContent,
      heading('reply'),
      result.reply,
      heading('task'),
      task,
      '## ' + document.querySelector('label[for="lp-proposal"]')!.textContent,
      proposal.value,
    ].join('\n\n');
  }
  el('copy').addEventListener('click', async () => {
    if (!brief) return;
    try {
      await navigator.clipboard.writeText(markdown(brief));
      el('feedback').textContent = t('Brief copied.', 'האפיון הועתק.');
    } catch {
      el('feedback').textContent = t(
        'Copying is unavailable. Download the Markdown file.',
        'ההעתקה אינה זמינה. אפשר להוריד את המסמך.',
      );
    }
  });
  el('download').addEventListener('click', () => {
    if (!brief) return;
    download(markdown(brief), 'text/markdown', 'leadpilot-' + lang + '.md');
  });
  void detect();
}
