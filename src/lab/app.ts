import { renderMap } from './geo';
import { renderTimeline, element } from './timeline';
import type { State, Assignment, Plan, Incident, View, Policy, Scenario } from './types';

type Trace = { tool: string; input: unknown; output: unknown; ms: number };
type Option = Plan & {
  drafts: { jobId: string; message: string }[];
  charges: Record<string, number>;
  solverStatus: string;
};
type Result = {
  workers: State['workers'];
  jobs: State['jobs'];
  trace: Trace[];
  events: Incident[];
  policy: Policy;
  ms: number;
  run: string;
  plans: Option[];
  recovery?: { covered: number; cost: number; policy: Policy };
  usage: { model: string | null; tokens: number };
};
type Board = { state: State & { travel: number }; scenarios: Scenario[]; modelReady?: boolean };
const he = document.documentElement.lang === 'he',
  lang = he ? 'he' : 'en';
const t = (en: string, il: string) => (he ? il : en);
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => $<HTMLButtonElement>(id);
const input = (id: string) => $<HTMLInputElement>(id);
const report = $<HTMLTextAreaElement>('report');
const clock = (m: number) => [Math.floor(m / 60), m % 60].map((n) => String(n).padStart(2, '0')).join(':');
const title = (id: string) =>
  ({
    balanced: t('Balanced', 'מאוזן'),
    economy: t('Cost focus', 'דגש על עלות'),
    service: t('Service focus', 'דגש על שירות'),
  })[id] || id;
const labels: Record<string, string> = {
  read_incident: t('Read incident', 'קליטת האירוע'),
  interpret_incident: t('Interpret message', 'פירוש ההודעה'),
  revise_policy: t('Revise constraints', 'עדכון אילוצים'),
  restore_preview: t('Recheck saved alternative', 'אימות חוזר של החלופה השמורה'),
  get_schedule: t('Load commitments', 'טעינת היומן'),
  get_customer_history: t('Check booking', 'בדיקת הביקור'),
  check_inventory: t('Check stock', 'בדיקת מלאי'),
  find_available_workers: t('Match skills', 'התאמת הסמכות'),
  calculate_route: t('Estimate travel', 'אומדן נסיעות'),
  optimize_schedule: t('Optimize routes', 'חישוב מסלולים'),
  verify_plan: t('Verify constraints', 'אימות האילוצים'),
  estimate_cost: t('Calculate charges', 'חישוב עלות'),
  draft_message: t('Draft update', 'הכנת טיוטה'),
  request_approval: t('Request review', 'בקשת אישור'),
  update_schedule: t('Apply to sandbox', 'עדכון יומן ההדגמה'),
  verify_execution: t('Check schedule', 'אימות הביצוע'),
};
const errors: Record<string, string> = {
  busy: t('Planner busy. Try again shortly.', 'המנוע עסוק. אפשר לנסות שוב בעוד רגע.'),
  incident: t(
    'Which worker, visit or incident? Try “Noa is sick” or select a scenario.',
    'איזה אירוע קרה ולמי? נסו לכתוב ״נועה חולה״ או לבחור תרחיש.',
  ),
  worker: t('Include a name from the team schedule.', 'ציינו שם מהצוות המוצג בלוח.'),
  job: t('Which visit? Include its ID, such as J05.', 'איזה ביקור? ציינו קוד, לדוגמה J05.'),
  minutes: t('Add a downtown delay of 1–60 minutes.', 'ציינו עיכוב בעיר התחתית בין דקה לשעה.'),
  budget: t('Specify a whole amount up to ₪2,000.', 'ציינו תקציב בשקלים שלמים עד 2,000 ₪.'),
  unavailable: t(
    'Local model unavailable. Choose a preset or restart the review server.',
    'המודל המקומי לא זמין. בחרו תרחיש מוכן או הפעילו מחדש את שרת הבדיקה.',
  ),
  stale: t('Run the planner again for a fresh approval.', 'יש לתכנן שוב כדי לקבל הצעה עדכנית לאישור.'),
  planning: t(
    'No verified plan returned. Check the connection and try again.',
    'לא התקבלה הצעה מאומתת. בדקו את החיבור ונסו שוב.',
  ),
};
let board: Board,
  result: Result | null = null,
  pick = 0,
  old = false,
  offline = false,
  applied = false,
  busy = false;
let selected: string | null = null;
let active = new Set<string>();
let cleanup: (() => void)[] = [];
const map = $('map-panel'),
  timeline = $('timeline');
const num = (v: number) => String(v);
const policy = (): Policy => ({
  budget: input('cap').valueAsNumber,
  allowMoves: input('moves').checked,
  allowOvertime: input('overtime').checked,
});
const planner = $<HTMLFormElement>('incident');
function inform(msg: string, error = false, id = 'announce') {
  const target = $(id);
  target.dataset.error = String(error);
  target.textContent = msg;
}
function select(id: string | null) {
  selected = id;
  for (const panel of [map, timeline]) panel.dispatchEvent(new CustomEvent('job-select', { detail: id }));
}

function view() {
  button('approve').disabled = old || busy || applied;
  if (result) {
    $('gate').textContent = applied
      ? t('Applied to the demo board', 'השיבוץ נשמר ביומן ההדגמה')
      : offline
        ? t('Saved plan · preview only', 'תוכנית שמורה לצפייה')
        : old
          ? t('Switch to Proposed to approve changes.', 'חזרו לתצוגת ההצעה כדי לאשר את השינוי.')
          : result.plans[pick].unassigned.length
            ? t('Unassigned visits go to manual review', 'קריאות ללא שיבוץ יועברו לטיפול ידני')
            : t('Verified · awaiting approval', 'השיבוץ נבדק וממתין לאישור');
  }
  cleanup.forEach((fn) => fn());
  const current = !old ? result : null,
    start = board.state,
    plan = current?.plans[pick];
  const data = current ?? start;
  const model: View = {
    he,
    workers: data.workers,
    jobs: data.jobs,
    before: start.assignments,
    after: plan?.assignments ?? start.assignments,
    selected,
    select,
  };
  const counts = [
    [t('Visits covered', 'ביקורים משובצים'), model.after.length + ' / ' + data.jobs.length],
    [t('On duty', 'במשמרת'), num(data.workers.filter((w) => !w.absent).length)],
    [t('Extra cost', 'עלות נוספת'), '₪' + (plan?.cost ?? 0)],
    [t('Travel · min', 'נסיעה בדקות'), num(plan?.travel ?? start.travel)],
  ];
  $('metrics').replaceChildren(
    ...counts.map(([k, v]) => {
      const el = element('div', '');
      const value = element('strong', '', v);
      value.dir = 'ltr';
      value.style.textAlign = he ? 'right' : 'left';
      el.append(element('small', '', k), value);
      return el;
    }),
  );
  $('day-status').textContent = !current
    ? t('Original shift', 'יומן מקורי')
    : applied
      ? t('Approved · sandbox', 'אושר בהדמיה')
      : title(plan!.id);
  $('compare').hidden = !result;
  button('before').setAttribute('aria-pressed', String(old));
  button('after').setAttribute('aria-pressed', String(!old));
  button('after').textContent = applied ? t('Approved', 'אחרי אישור') : t('Proposed', 'הצעה');
  cleanup = [renderMap(map, model), renderTimeline(timeline, model)];
}
function clearProposal() {
  result = null;
  pick = 0;
  old = false;
  applied = false;
  selected = null;
  $('proposal').hidden = true;
  $('steps').replaceChildren();
  $('trace-summary').textContent = '';
  inform('');
  inform('', false, 'receipt');
  input('followup').value = '';
  view();
}
function step(row: Trace) {
  const line = element('details', 'o-tool');
  const summary = element('summary', '', labels[row.tool] + ' · ' + row.tool + ' · ' + row.ms + ' ms');
  const info = element('pre', '', JSON.stringify({ input: row.input, output: row.output }, null, 2));
  line.append(summary, info);
  $('steps').append(line);
  const n = $('steps').childElementCount;
  $('trace-summary').textContent = t(n + ' calls', 'פעולות שבוצעו · ' + n);
  if (busy) inform(labels[row.tool] + '…');
}
function describe(event: Incident) {
  const who = board.state.workers.find((w) => w.id === event.workerId)?.name[lang];
  switch (event.type) {
    case 'absence':
      return t(who + ' out', 'היעדרות של ' + who);
    case 'cancel':
      return t('Cancel ', 'ביטול ') + event.jobId?.toUpperCase();
    case 'inventory':
      return t(who + ' out of stock', 'חוסר בציוד אצל ' + who);
    case 'urgent':
      return t('Urgent fiber repair', 'תיקון סיב דחוף');
    case 'traffic':
      return t('Traffic +' + event.minutes + ' min', 'עיכוב של ' + event.minutes + ' דקות');
  }
}
function showPlan() {
  if (!result) return;
  const data = result,
    plan = data.plans[pick],
    original = board.state;
  $('proposal').hidden = false;
  $('interpreted').textContent = [
    ...data.events.map(describe),
    t('Budget ₪', 'תקציב ₪') + data.policy.budget,
    data.policy.allowMoves ? t('Moves allowed', 'מותר להזיז תורים') : t('Fixed bookings', 'תורים נעולים'),
    data.policy.allowOvertime
      ? t('Overtime allowed', 'שעות נוספות מותרות')
      : t('No overtime', 'ללא שעות נוספות'),
  ].join(' · ');
  $('plan-timing').textContent =
    (offline ? t('Replay', 'הקלטה') : t('Run', 'הרצה')) +
    ' · ' +
    (data.ms / 1000).toFixed(2) +
    's · ' +
    (data.usage.model
      ? data.usage.model + ' · ' + data.usage.tokens + t(' tokens', ' טוקנים')
      : t('Structured input', 'קלט מובנה')) +
    t(' · No API fees', ' · ללא חיוב חיצוני');
  $('choices').replaceChildren(
    ...data.plans.map((plan, i) => {
      const el = element('button', '');
      el.setAttribute('aria-pressed', String(i === pick));
      el.disabled = applied || busy;
      el.append(
        element('strong', '', title(plan.id) + ' · ₪' + plan.cost),
        element(
          'span',
          '',
          t(
            plan.assignments.length + ' covered, ' + plan.unassigned.length + ' open',
            'שובצו ' + plan.assignments.length + ' · ממתינות ' + plan.unassigned.length,
          ),
        ),
        element(
          'small',
          '',
          t(
            plan.changed + ' moved · ' + plan.travel + ' min travel · ' + plan.overtime + ' min OT',
            'שינויים ' + plan.changed + ' · נסיעה ' + plan.travel + ' דק׳ · נוספות ' + plan.overtime + ' דק׳',
          ),
        ),
      );
      el.onclick = () => {
        pick = i;
        old = false;
        inform('', false, 'receipt');
        showPlan();
        $('choices').querySelectorAll('button')[i].focus({ preventScroll: true });
      };
      return el;
    }),
  );
  const suggestion = data.recovery;
  const recovery = $('recovery');
  recovery.hidden = !suggestion || applied || offline || suggestion.covered <= plan.assignments.length;
  if (suggestion && !recovery.hidden) {
    const { budget, allowMoves, allowOvertime } = suggestion.policy;
    const conditions = [
      ...(allowMoves && !data.policy.allowMoves ? [t('move bookings', 'הזזת תורים')] : []),
      ...(allowOvertime && !data.policy.allowOvertime ? [t('allow overtime', 'שעות נוספות')] : []),
      ...(budget > data.policy.budget ? [t('budget of ₪', 'תקציב של ₪') + budget] : []),
    ];
    const note = element(
      'p',
      '',
      t(
        'A separate check covered ' + suggestion.covered + ' visits for ₪' + suggestion.cost + '. Requires ',
        'בבדיקה נפרדת נמצא שיבוץ ל־' +
          suggestion.covered +
          ' ביקורים בעלות ₪' +
          suggestion.cost +
          '. נדרש שינוי באילוצים — ',
      ) + conditions.join(' · '),
    );
    const tryIt = element('button', 'o-plain', t('Preview these limits', 'בדיקת ההצעה החלופית'));
    tryIt.onclick = () => {
      void submit(true, suggestion.policy);
    };
    recovery.replaceChildren(note, tryIt);
  }
  const summary = $('changes');
  const charges = plan.charges;
  summary.replaceChildren(
    element(
      'p',
      'o-charges',
      t('Changes', 'שינויים') +
        ' ₪' +
        charges.changes +
        ' · ' +
        t('Dispatch', 'שיגור') +
        ' ₪' +
        charges.dispatch +
        ' · ' +
        t('Extra travel', 'תוספת נסיעה') +
        ' ₪' +
        charges.travel +
        ' · ' +
        t('Overtime', 'שעות נוספות') +
        ' ₪' +
        charges.overtime,
    ),
  );
  const assign = (a: Assignment) =>
    data.workers.find((w) => w.id === a.workerId)?.name[lang] + ' · ' + clock(a.start);
  const jobs = [...data.jobs, ...original.jobs.filter((j) => !data.jobs.some((v) => v.id === j.id))];
  const rows = [];
  for (const job of jobs) {
    const b = original.assignments.find((a) => a.jobId === job.id),
      a = plan.assignments.find((a) => a.jobId === job.id);
    if (a && b && b.start === a.start && b.workerId === a.workerId) continue;
    const gap = plan.unassigned.find((g) => g.jobId === job.id);
    const row = element('button', 'o-line');
    row.disabled = !a && !gap;
    row.append(
      element('b', '', job.title[lang] + ' · ' + job.id.toUpperCase() + ' · ' + job.area[lang]),
      element('span', '', b ? t('Was ', 'קודם ') + assign(b) : t('New visit', 'ביקור חדש')),
      element(
        'span',
        gap ? 'o-alert' : '',
        a ? t('Now ', 'כעת ') + assign(a) : (gap?.reason[lang] ?? t('Cancelled', 'בוטל')),
      ),
    );
    row.onclick = () => {
      if (old) {
        old = false;
        view();
      }
      select(job.id);
      map.scrollIntoView({ block: 'center' });
    };
    if (gap) rows.unshift(row);
    else rows.push(row);
  }
  summary.append(...rows);
  $('drafts').hidden = !plan.drafts.length;
  $('drafts')
    .querySelector('div')!
    .replaceChildren(...plan.drafts.map((draft) => element('p', '', draft.message)));
  button('approve').hidden = offline || applied;
  $('revision').hidden = applied || offline || !board.modelReady;
  view();
}
function lock(value: boolean) {
  busy = value;
  for (const control of document.querySelectorAll<HTMLInputElement | HTMLButtonElement>(
    '#incident input, #incident button, #incident textarea, #proposal button, #followup,#reset-day',
  ))
    control.disabled = value;
  if (!busy) {
    for (const id of ['cap', 'moves', 'overtime']) input(id).disabled = offline;
    report.readOnly = offline;
    button('solve').disabled = !report.value.trim();
  }
  $('progress').hidden = !value;
  $('solve-text').textContent = value
    ? t('Working…', 'בעבודה…')
    : offline
      ? t('View recorded plan', 'הצגת תוכנית שמורה')
      : t('Plan routes', 'תכנון השיבוץ');
}
function setPreset() {
  report.value = board.scenarios
    .filter((s) => active.has(s.id))
    .map((s) => s.message[lang])
    .join(' ');
  for (const chip of document.querySelectorAll<HTMLButtonElement>('#examples button'))
    chip.setAttribute('aria-pressed', String(active.has(chip.value)));
  $('source-note').textContent = offline
    ? t('Recorded run • fixed inputs', 'תוצאה שמורה עם קלט קבוע')
    : active.size
      ? t('Edit the message to run the local model.', 'ערכו את ההודעה כדי להפעיל את המודל המקומי.')
      : t('Free text · local model · fictional data only', 'טקסט חופשי · מודל מקומי · פרטים בדויים בלבד');
  button('solve').disabled = !report.value.trim();
}
function reset() {
  planner.reset();
  active = new Set(['absence']);
  setPreset();
  lock(false);
  clearProposal();
}
const post = (name: string, data: unknown) =>
  fetch('/api/' + name, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(90000),
  });
async function submit(revise: boolean, revisedPolicy?: Policy) {
  if (busy || !planner.reportValidity()) return;
  const prior = revise ? result : null;
  const message = revisedPolicy
    ? ''
    : revise
      ? input('followup').value.trim()
      : active.size
        ? ''
        : report.value.trim();
  const scenarios = revise ? [] : Array.from(active);
  if (!revise) clearProposal();
  lock(true);
  $('steps').replaceChildren();
  inform(
    message
      ? t('Reading your message locally…', 'מפענח את ההודעה במחשב…')
      : t('Checking the schedule…', 'בודק את היומן…'),
  );
  if (revise) inform(t('Planning with the new constraints…', 'מחשב מחדש לפי השינוי…'), false, 'receipt');
  let next: Result | undefined;
  try {
    if (offline) {
      next = await (await fetch('/lab-data/' + scenarios[0] + '-' + lang + '.json')).json();
      next!.trace.forEach(step);
    } else {
      const response = await post('plan', {
        lang,
        message,
        scenarios,
        policy: revisedPolicy ?? policy(),
        previous: prior?.run,
      });
      if (!response.ok || !response.body)
        throw Error(response.status === 429 ? 'busy' : response.status === 410 ? 'stale' : 'planning');
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const packets = buffer.split('\n\n');
        buffer = packets.pop()!;
        for (const packet of packets) {
          const [event, payload] = packet.split('\n');
          const data = JSON.parse(payload.slice(6));
          if (event === 'event: failure') throw Error(data);
          if (event === 'event: step') step(data);
          if (event === 'event: result') next = data;
        }
      }
    }
    if (!next?.plans?.length) throw Error('planning');
    result = next;
    pick = 0;
    old = false;
    applied = false;
    selected = null;
    input('cap').value = String(next.policy.budget);
    input('moves').checked = next.policy.allowMoves;
    input('overtime').checked = next.policy.allowOvertime;
    input('followup').value = '';
    inform(t('Schedule checked. Review the options below.', 'השיבוץ נבדק. החלופות מוצגות בהמשך.'));
    inform('', false, 'receipt');
    lock(false);
    showPlan();
    $('plan-title').focus({ preventScroll: true });
    $('proposal').scrollIntoView({ block: 'start' });
  } catch (error) {
    lock(false);
    const msg = errors[(error as Error).message] || errors.planning;
    inform(msg, true);
    if (prior) {
      $('steps').replaceChildren();
      prior.trace.forEach(step);
      inform(msg, true, 'receipt');
      showPlan();
    }
  }
}
button('approve').onclick = async () => {
  if (!result || applied || busy || offline || old) return;
  const plan = result.plans[pick];
  lock(true);
  try {
    const start = performance.now();
    const response = await post('approve', { run: result.run, plan: plan.id, confirm: true });
    if (!response.ok) throw Error('stale');
    const data = await response.json();
    if (JSON.stringify(data.board.assignments) !== JSON.stringify(plan.assignments)) throw Error('planning');
    applied = true;
    old = false;
    step({
      tool: 'update_schedule',
      input: { plan: plan.id },
      output: { ref: data.ref, assigned: data.board.assignments.length },
      ms: Math.round(performance.now() - start),
    });
    step({
      tool: 'verify_execution',
      input: { ref: data.ref },
      output: { matches: true, handoffs: data.handoffs, sent: data.sent },
      ms: 0,
    });
    inform(
      t('Confirmed', 'האישור התקבל') +
        ' · ' +
        data.ref +
        ' · ' +
        t('Drafts', 'טיוטות') +
        ' ' +
        data.drafts.length +
        ' · ' +
        t('Manual review', 'לטיפול ידני') +
        ' ' +
        data.handoffs.length,
      false,
      'receipt',
    );
    inform(t('Simulation complete.', 'ההדמיה הושלמה.'));
  } catch (err) {
    inform(errors[(err as Error).message] || errors.planning, true, 'receipt');
  } finally {
    lock(false);
    showPlan();
  }
};
async function boot() {
  try {
    const response = await fetch('/api/lab', { signal: AbortSignal.timeout(3500) });
    if (!response.ok) throw Error();
    board = await response.json();
    if (!board.state) throw Error();
  } catch {
    offline = true;
    $('recording').hidden = false;
    board = await (await fetch('/lab-data/board.json')).json();
  }
  $('mode').textContent = offline
    ? t('Recorded demo', 'הדגמה מוקלטת')
    : board.modelReady
      ? t('Local AI connected', 'מודל מקומי מחובר')
      : t('Optimizer connected', 'מנוע שיבוץ מחובר');
  $('mode').dataset.ready = String(!offline);
  for (const scenario of board.scenarios) {
    const chip = element('button', '', '');
    chip.type = 'button';
    chip.value = scenario.id;
    chip.textContent = scenario.title[lang];
    chip.setAttribute('aria-pressed', 'false');
    chip.onclick = () => {
      if (offline) active.clear();
      if (active.has(chip.value)) active.delete(chip.value);
      else active.add(chip.value);
      setPreset();
      clearProposal();
    };
    $('examples').append(chip);
  }
  report.addEventListener('input', () => {
    active.clear();
    for (const el of $('examples').querySelectorAll('button')) el.setAttribute('aria-pressed', 'false');
    $('source-note').textContent = t(
      'Free text · local model · fictional data only',
      'טקסט חופשי · מודל מקומי · פרטים בדויים בלבד',
    );
    button('solve').disabled = !report.value.trim();
    if (result) clearProposal();
  });
  for (const id of ['moves', 'cap', 'overtime'])
    input(id).oninput = () => {
      if (result) clearProposal();
    };
  button('before').onclick = () => {
    old = true;
    view();
  };
  button('after').onclick = () => {
    old = false;
    view();
  };
  button('reset-day').onclick = reset;
  planner.onsubmit = (e) => {
    e.preventDefault();
    void submit(false);
  };
  $('revision').onsubmit = (e) => {
    e.preventDefault();
    void submit(true);
  };
  reset();
}
void boot().catch(() => inform(errors.planning, true));
