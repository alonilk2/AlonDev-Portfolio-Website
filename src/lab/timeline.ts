import type { View, Assignment, Job } from './types';

// Shared by the route map, the schedule and their accessible descriptions.
const colors = ['#4146dc', '#007968', '#8135b6', '#096a9f', '#a44814', '#a62e6a', '#426124', '#36519e'];
const time = (m: number) => [Math.floor(m / 60), m % 60].map((n) => String(n).padStart(2, '0')).join(':');
export function element<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string) {
  const el = document.createElement(tag);
  el.className = cls;
  if (text) el.textContent = text;
  return el;
}

export function dispatchModel(view: View) {
  const lang: 'he' | 'en' = view.he ? 'he' : 'en';
  const tr = (en: string, he: string) => (view.he ? he : en);
  const byId = (a: Assignment) => view.workers.find((w) => w.id === a.workerId);
  const range = (a: Assignment, j: Job) => `${time(a.start)}–${time(a.start + j.duration)}`;
  const team = view.workers.map((worker, i) => ({
    worker,
    name: worker.name[lang],
    initials: worker.name[lang].includes(' ')
      ? worker.name[lang]
          .split(/\s+/)
          .slice(0, 2)
          .map((w) => w[0])
          .join('')
      : worker.name[lang].slice(0, 1),
    color: worker.absent ? '#62657b' : colors[i % colors.length],
  }));
  const calls = view.jobs.map((job) => {
    const old = view.before.find((a) => a.jobId === job.id);
    const assignment = view.after.find((a) => a.jobId === job.id);
    const owner = team.find((t) => t.worker.id === assignment?.workerId);
    const changed =
      !!assignment && (!old || old.workerId !== assignment.workerId || old.start !== assignment.start);
    const number = job.id.replace(/^j/, '');
    const status = !assignment
      ? tr('Unassigned', 'ללא שיבוץ')
      : job.priority >= 3
        ? tr('Urgent', 'דחופה')
        : changed
          ? tr('Changed', 'שינוי')
          : '';
    const summary = [
      `${job.title[lang]} · #${number}`,
      [job.area[lang], status].filter(Boolean).join(' · '),
      assignment
        ? `${owner?.name} · \u2066${range(assignment, job)}\u2069`
        : `${tr('Window', 'חלון זמן')} · \u2066${time(job.start)}–${time(job.end)}\u2069`,
      [
        `${job.duration} ${tr('min on site', 'דק׳ עבודה')}`,
        assignment && `${assignment.travel} ${tr('min travel', 'דק׳ נסיעה')}`,
      ]
        .filter(Boolean)
        .join(' · '),
      old && (changed || !assignment)
        ? `${tr('Previously', 'קודם')} · ${byId(old)?.name} · \u2066${time(old.start)}\u2069`
        : '',
    ].filter(Boolean);
    return { job, number, owner, assignment, changed, summary, color: owner?.color ?? '#ad2714' };
  });
  const routes = team.map((t) => {
    const stops = calls
      .filter((c) => c.owner === t)
      .sort((a, b) => a.assignment!.start - b.assignment!.start);
    const { worker } = t;
    const summary = [
      t.name,
      worker.absent
        ? tr('Absent', 'היעדרות מהמשמרת')
        : `\u2066${time(worker.shiftStart)}–${time(worker.shiftEnd)}\u2069 · ${stops.length} ${tr('jobs', 'קריאות')}`,
      ...stops.map((c) => `${time(c.assignment!.start)} · ${c.job.area[lang]} · #${c.number}`),
    ];
    return { ...t, stops, summary };
  });
  return { routes, calls, lang, tr };
}

export function setInfo(card: HTMLElement, lines: string[], color: string) {
  card.style.setProperty('--route', color);
  card.replaceChildren(...lines.map((line, i) => element(i === 0 ? 'strong' : 'span', '', line)));
}

export function renderTimeline(container: HTMLElement, view: View): () => void {
  const { routes, calls, tr, lang } = dispatchModel(view);
  const shell = element('div', 'dispatch-gantt');
  const scroll = element('div', 'gantt-scroll');
  const chart = element('div', 'gantt-chart');
  const details = element('div', 'dispatch-info gantt-info');
  const unavailable = calls.filter((c) => !c.assignment);
  const from =
    60 *
    Math.floor(
      Math.min(450, ...routes.map((r) => r.worker.shiftStart), ...view.after.map((a) => a.start - a.travel)) /
        60,
    );
  const to =
    60 *
    Math.ceil(
      Math.max(
        1110,
        ...routes.map((r) => r.worker.shiftEnd),
        ...calls.map((c) => (c.assignment?.start ?? 0) + c.job.duration),
      ) / 60,
    );
  const hours = (to - from) / 60;
  const pct = (minutes: number) => (100 * minutes) / (to - from) + '%';
  const buttons = new Map<string, HTMLButtonElement>();
  let selected = view.selected;
  let hover: string | null = null;
  let focus: string | null = null;
  scroll.dir = 'ltr';
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute(
    'aria-label',
    tr(
      'Job schedule by technician. Scroll horizontally to see the full day.',
      'לוח קריאות לפי אנשי צוות. אפשר לגלול אופקית כדי לראות את כל היום.',
    ),
  );
  chart.style.setProperty('--hours', String(hours));
  const row = element('div', 'gantt-row gantt-axis');

  const axis = element('div', 'gantt-track');
  for (let h = 0; h <= hours; h++) {
    const tick = element('span', 'gantt-tick', time(from + h * 60));
    tick.style.left = pct(h * 60);
    axis.append(tick);
  }
  row.append(element('span', 'gantt-who', tr('Technician', 'צוות')), axis);
  chart.append(row);

  function showInfo() {
    const id = hover ?? focus ?? selected;
    const call = calls.find((c) => c.job.id === id);
    details.hidden = !call;
    if (!call) return;
    setInfo(details, call.summary, call.color);
    const b = buttons.get(call.job.id)!;
    const point = b.getBoundingClientRect(),
      frame = shell.getBoundingClientRect();
    const top = point.top - frame.top;
    // Keep the popover outside of the inner scrolling region.
    details.style.left = `${Math.max(4, Math.min(frame.width - details.offsetWidth - 4, point.left - frame.left + (point.width - details.offsetWidth) / 2))}px`;
    details.style.top = `${top > details.offsetHeight + 8 ? top - details.offsetHeight - 8 : top + point.height + 8}px`;
  }
  function highlight(id: string | null) {
    selected = id;
    focus = null;
    hover = null;
    for (const [key, button] of buttons) button.setAttribute('aria-pressed', String(id === key));
    const b = id && buttons.get(id);
    if (b && scroll.contains(b)) {
      const point = b.getBoundingClientRect(),
        frame = scroll.getBoundingClientRect();
      const sidebar = row.firstElementChild!.clientWidth;
      if (point.left < frame.left + sidebar || point.right > frame.right)
        scroll.scrollLeft += point.x + point.width / 2 - frame.x - (frame.width + sidebar) / 2;
    }
    showInfo();
  }
  const onSelect = (event: Event) => highlight((event as CustomEvent<string | null>).detail);
  function buttonFor(c: (typeof calls)[number]) {
    const b = element('button', 'gantt-job');
    b.type = 'button';
    b.dir = view.he ? 'rtl' : 'ltr';
    b.dataset.job = c.job.id;
    b.dataset.changed = String(c.changed);
    b.dataset.urgent = String(c.job.priority >= 3);
    b.style.setProperty('--route', c.color);
    b.setAttribute('aria-label', [c.number + ' ' + c.job.area[lang], ...c.summary].join(', '));
    b.append(element('b', '', c.number), ' ', element('span', '', c.job.area[lang]));
    b.onpointerenter = (e) => {
      if (e.pointerType === 'mouse') {
        hover = c.job.id;
        showInfo();
      }
    };
    b.onpointerleave = () => {
      hover = null;
      showInfo();
    };
    b.onfocus = () => {
      if (b.matches(':focus-visible')) {
        focus = c.job.id;
        showInfo();
      }
    };
    b.onblur = () => {
      focus = null;
      showInfo();
    };
    b.onclick = () => view.select(selected === c.job.id ? null : c.job.id);
    buttons.set(c.job.id, b);
    return b;
  }
  for (const r of routes) {
    const line = element('div', 'gantt-row');
    const worker = element('div', 'gantt-who');
    const track = element('div', 'gantt-track');
    worker.dir = view.he ? 'rtl' : 'ltr';
    worker.style.setProperty('--route', r.color);
    worker.append(element('b', '', r.initials), element('span', '', r.name));
    track.style.setProperty('--start', pct(r.worker.shiftStart - from));
    track.style.setProperty('--end', pct(r.worker.shiftEnd - from));
    if (r.worker.absent) {
      track.classList.add('is-absent');
      track.append(element('span', 'gantt-absence', tr('Absent', 'היעדרות')));
    }
    for (const c of r.stops) {
      const a = c.assignment!;
      const travel = element('div', 'gantt-travel');
      travel.style.left = pct(a.start - from - a.travel);
      travel.style.width = pct(a.travel);
      const b = buttonFor(c);
      b.style.left = pct(a.start - from);
      b.style.width = pct(c.job.duration);
      track.append(travel, b);
    }
    line.append(worker, track);
    chart.append(line);
  }
  scroll.append(chart);
  shell.append(scroll);
  if (unavailable.length) {
    const rail = element('div', 'gantt-pending', tr('Unassigned', 'ללא שיבוץ'));
    rail.append(...unavailable.map(buttonFor));
    shell.append(rail);
  }
  const key = element('div', 'dispatch-legend');
  key.append(
    element('span', 'key-work', tr('On site', 'עבודה')),
    element('span', 'key-travel', tr('Travel', 'נסיעה')),
    element('span', 'key-change', tr('Changed', 'שינוי')),
    element('span', 'key-urgent', tr('Urgent', 'דחוף')),
  );
  shell.append(key, details);
  container.replaceChildren(shell);
  scroll.onscroll = () => {
    const current = hover ?? focus ?? selected;
    const button = current && buttons.get(current);
    if (!button) return;
    const point = button.getBoundingClientRect(),
      frame = scroll.getBoundingClientRect();
    if (point.right < frame.left + row.firstElementChild!.clientWidth || point.left > frame.right)
      details.hidden = true;
    else showInfo();
  };
  shell.onkeydown = (e) => {
    if (e.key === 'Escape') {
      hover = focus = null;
      view.select(null);
      showInfo();
    }
  };
  container.addEventListener('job-select', onSelect);
  highlight(selected);
  const resize = new ResizeObserver(showInfo);
  resize.observe(shell);
  return () => {
    resize.disconnect();
    container.removeEventListener('job-select', onSelect);
    shell.remove();
  };
}
