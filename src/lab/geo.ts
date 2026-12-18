import { dispatchModel, element, setInfo } from './timeline';
import type { View } from './types';

// haifa.svg is an offline Web Mercator map, covering z12 tiles x2443..2449, y1651..1653.
const project = ({ lat, lng }: { lat: number; lng: number }) => ({
  x: (4096 * (lng + 180)) / 360 - 2443,
  y: 2048 * (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) - 1651,
});
type Point = { x: number; y: number };
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const places: [number, number, string, string, number?][] = [
  [32.819, 34.9984, 'Haifa', 'חיפה'],
  [32.849, 35.004, 'Haifa Bay', 'מפרץ חיפה'],
  [32.81, 35.119, 'Kiryat Ata', 'קריית אתא'],
  [32.771, 35.042, 'Nesher', 'נשר'],
  [32.762, 34.971, 'Tirat Carmel', 'טירת כרמל'],
  [32.846, 35.07, 'Kiryat Yam', 'קריית ים'],
  [32.748, 35.031, 'Mount Carmel', 'הר הכרמל'],
  [32.835, 34.979, 'Bat Galim', 'בת גלים', 1.5],
  [32.826, 35.086, 'Kiryat Bialik', 'קריית ביאליק', 1.5],
  [32.787, 35.0189, 'Neve Sha’anan', 'נווה שאנן', 1.5],
  [32.792, 34.983, 'Carmel', 'כרמל', 1.5],
  [32.811, 34.997, 'Hadar', 'הדר', 2.3],
  [32.831, 35.057, 'Kiryat Haim', 'קריית חיים', 2.3],
  [32.836, 35.075, 'Kiryat Motzkin', 'קריית מוצקין', 2.3],
  [32.82, 34.997, 'Downtown', 'עיר תחתית', 3.2],
  [32.812, 34.962, 'Neve David', 'נווה דוד', 3.2],
];

type Marker = {
  id: string;
  workerId?: string;
  color: string;
  summary: string[];
  button: HTMLButtonElement;
  origin: Point;
  point: Point;
  offset: Point;
};

// Preserve the true geographic anchor, spreading nearby touch targets instead of hiding calls.
function declutter(markers: Marker[], scale: number) {
  for (const m of markers) m.offset = { x: 0, y: 0 };
  for (let pass = 0; pass < 28; pass++) {
    let changed = false;
    for (let i = 0; i < markers.length; i++)
      for (let j = 0; j < i; j++) {
        const a = markers[i],
          b = markers[j];
        const dx = (a.origin.x - b.origin.x) * scale + a.offset.x - b.offset.x;
        const dy = (a.origin.y - b.origin.y) * scale + a.offset.y - b.offset.y;
        const d = Math.hypot(dx, dy);
        const overlap = 26 + 2 * Number(a.workerId === a.id) + 2 * Number(b.workerId === b.id) - d;
        if (overlap < 0.1) continue;
        const x = (overlap / 2) * (d > 0 ? dx / d : 1),
          y = (overlap / 2) * (d > 0 ? dy / d : 0);
        a.offset.x += x;
        a.offset.y += y;
        b.offset.x -= x;
        b.offset.y -= y;
        changed = true;
      }
    if (!changed) break;
  }
}

export function renderMap(container: HTMLElement, view: View): () => void {
  const { routes, calls, tr } = dispatchModel(view);
  const shell = element('div', 'dispatch-map');
  const map = element('div', 'dispatch-viewport');
  map.tabIndex = 0;
  map.dir = 'ltr';
  map.setAttribute('role', 'region');
  map.setAttribute(
    'aria-label',
    tr(
      'Haifa service map. Use arrow keys to pan, + and − to zoom, Home to fit.',
      'מפת שירות באזור חיפה. ניתן לנוע בחצים, לשנות קנה מידה בפלוס ומינוס ולחזור לתצוגה המלאה במקש הבית.',
    ),
  );
  const background = element('img', 'dispatch-base');
  background.src = '/lab/haifa.svg';
  background.alt = '';
  background.draggable = false;
  const lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  lines.setAttribute('aria-hidden', 'true');
  const controls = element('div', 'dispatch-controls');
  const scaleBar = element('span', 'dispatch-scale');
  const info = element('div', 'dispatch-info map-info');
  info.dir = view.he ? 'rtl' : 'ltr';
  info.hidden = true;
  const attribution = element('div', 'dispatch-credit');
  attribution.dir = 'ltr';
  attribution.innerHTML =
    '<a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a> · <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener" title="SRTM data courtesy of the U.S. Geological Survey via Mapzen">USGS</a>';
  const labels = places.map(([lat, lng, en, he, min = 1], i) => ({
    origin: project({ lat, lng }),
    min,
    label: element('span', 'dispatch-place' + (i === 0 ? ' is-city' : i === 1 ? ' is-bay' : ''), tr(en, he)),
    halfWidth: 0,
  }));
  map.append(background, ...labels.map((l) => l.label), lines, controls, info, scaleBar, attribution);
  const markers: Marker[] = [];
  let zoom = 1,
    unit = 1,
    width = 0,
    height = 0,
    offsetX = 0,
    offsetY = 0;
  let pinned = view.selected,
    hover: string | null = null;
  let showRoutes = true;
  function marker(
    item: { id: string; lat: number; lng: number },
    workerId: string | undefined,
    label: string,
    color: string,
    summary: string[],
    state = '',
  ) {
    const button = element('button', 'dispatch-pin ' + state, label);
    button.type = 'button';
    button.style.setProperty('--route', color);
    button.setAttribute('aria-label', summary.join(', '));
    if (item.id === workerId) button.dataset.worker = item.id;
    else button.dataset.job = item.id;
    const m = {
      button,
      id: item.id,
      workerId,
      summary,
      color,
      origin: project(item),
      point: { x: 0, y: 0 },
      offset: { x: 0, y: 0 },
    };
    markers.push(m);
    button.onpointerenter = (e) => {
      if (e.pointerType === 'mouse' && !pointers.size) {
        hover = item.id;
        highlight();
      }
    };
    button.onpointerleave = () => {
      hover = null;
      highlight();
    };
    button.onfocus = () => {
      if (button.matches(':focus-visible')) {
        hover = item.id;
        reveal(m);
      }
    };
    button.onblur = () => {
      hover = null;
      highlight();
    };
    button.onclick = () => {
      const next = pinned === item.id ? null : item.id;
      hover = null;
      if (item.id === workerId) {
        if (view.selected !== null || pinned !== null) view.select(null);
        pinned = next;
        highlight();
      } else view.select(next);
    };
    map.append(button);
  }
  for (const r of routes)
    marker(
      r.worker,
      r.worker.id,
      r.initials,
      r.color,
      r.summary,
      'is-worker' + (r.worker.absent ? ' is-absent' : ''),
    );
  for (const c of calls)
    marker(
      c.job,
      c.assignment?.workerId,
      c.number,
      c.color,
      c.summary,
      [
        !c.assignment ? 'is-unassigned' : '',
        c.job.priority >= 3 ? 'is-urgent' : '',
        c.changed ? 'is-changed' : '',
      ].join(' '),
    );
  const lookup = new Map(markers.map((m) => [m.id, m]));
  const paths = routes.map((r) => {
    const line = document.createElementNS(lines.namespaceURI!, 'polyline');
    line.setAttribute('stroke', r.color);
    lines.append(line);
    return {
      line,
      id: r.worker.id,
      stops: [r.worker.id, ...r.stops.map((c) => c.job.id)].map((id) => lookup.get(id)!),
    };
  });
  const anchors = document.createElementNS(lines.namespaceURI!, 'path');
  anchors.setAttribute('class', 'dispatch-leaders');
  lines.append(anchors);

  const x = markers.map((m) => m.origin.x),
    y = markers.map((m) => m.origin.y);
  const cx = (Math.max(...x) + Math.min(...x)) / 2,
    cy = (Math.max(...y) + Math.min(...y)) / 2;
  const projectPoint = ({ x, y }: Point) => ({ x: x * unit * zoom + offsetX, y: y * unit * zoom + offsetY });
  function highlight() {
    const active = lookup.get(hover ?? pinned ?? '');
    const route = active?.workerId;
    for (const m of markers) {
      m.button.classList.toggle('is-active', m === active);
      m.button.classList.toggle('is-dim', !!active && m !== active && (!route || route !== m.workerId));
      m.button.setAttribute('aria-pressed', String(m.id === pinned));
    }
    for (const p of paths) {
      p.line.setAttribute('opacity', route === p.id ? '1' : showRoutes ? (active ? '.12' : '.60') : '0');
      p.line.setAttribute('stroke-width', route === p.id ? '3' : '2');
    }
    if (
      !active ||
      active.point.x < 0 ||
      active.point.x > width ||
      active.point.y < 0 ||
      active.point.y > height
    ) {
      info.hidden = true;
      return;
    }
    info.hidden = false;
    if (info.dataset.marker !== active.id) {
      info.dataset.marker = active.id;
      setInfo(info, active.summary, active.color);
    }
    const { x, y } = active.point;
    const compact = width <= 550;
    info.style.left =
      clamp(
        x - info.offsetWidth / 2,
        !compact && y < height / 2 + 68 ? 54 : 6,
        width - info.offsetWidth - 6,
      ) + 'px';
    info.style.top =
      clamp(
        y > info.offsetHeight + (compact ? 72 : 23) || y > height / 2 ? y - info.offsetHeight - 22 : y + 22,
        5,
        height - info.offsetHeight - 6,
      ) + 'px';
  }
  function draw() {
    const scale = unit * zoom;
    offsetX = clamp(offsetX, width - 7 * scale, 0);
    offsetY = clamp(offsetY, height - 3 * scale, 0);
    background.style.width = 7 * scale + 'px';
    background.style.height = 3 * scale + 'px';
    background.style.transform = `translate(${offsetX}px,${offsetY}px)`;
    let leaders = '';
    for (const m of markers) {
      const a = projectPoint(m.origin);
      m.point = { x: a.x + m.offset.x, y: a.y + m.offset.y };
      m.button.style.left = m.point.x + 'px';
      m.button.style.top = m.point.y + 'px';
      if (distance(a, m.point) > 11) leaders += `M${a.x} ${a.y}l${m.offset.x} ${m.offset.y}`;
    }
    anchors.setAttribute('d', leaders);
    for (const p of paths)
      p.line.setAttribute('points', p.stops.map((m) => `${m.point.x},${m.point.y}`).join(' '));
    // Try nearby anchors for place names, never cutting words off under pins or at the edges.
    const blocked = markers.map((m) => ({ ...m.point, w: 16, h: 16 }));
    blocked.push(width <= 550 ? { x: 78, y: 25, w: 80, h: 22 } : { x: 25, y: 78, w: 22, h: 80 }, {
      x: 48,
      y: height - 22,
      w: 44,
      h: 12,
    });
    for (const { origin, label, min, halfWidth: w } of labels) {
      const p = projectPoint(origin);
      label.hidden = true;
      if (zoom < min) continue;
      const h = 10;
      for (const [dx, dy] of [
        [0, 0],
        [0, 27],
        [0, -27],
        [w + 20, 0],
        [-w - 20, 0],
        [0, 45],
        [0, -45],
        [-w - 10, -30],
        [w + 10, -30],
        [-w - 10, 30],
        [w + 10, 30],
        [w + 42, 0],
        [-w - 42, 0],
        [0, -58],
        [10, -66],
        [w + 42, 20],
      ]) {
        const x = p.x + dx,
          y = p.y + dy;
        if (x < w + 4 || x > width - w - 4 || y < 13 || y > height - 30) continue;
        if (blocked.some((b) => Math.abs(x - b.x) < w + b.w && Math.abs(y - b.y) < h + b.h)) continue;
        blocked.push({ x, y, w, h });
        label.hidden = false;
        label.style.left = x + 'px';
        label.style.top = y + 'px';
        break;
      }
    }
    const km = [5, 2, 1, 0.5, 0.25].find((d) => (d * scale) / 8.22 < 85) ?? 0.25;
    scaleBar.style.width = (km * scale) / 8.22 + 'px';
    scaleBar.textContent = km >= 1 ? km + tr(' km', ' ק״מ') : km * 1000 + tr(' m', ' מ׳');
    minus.disabled = zoom <= 0.81 || Math.abs(scale - Math.max(width / 7, height / 3)) < 0.001;
    plus.disabled = zoom >= 5;
    highlight();
  }
  function reveal(m: Marker) {
    const underControls =
      width <= 550 ? m.point.x < 166 && m.point.y < 62 : m.point.x < 62 && m.point.y < 166;
    if (
      underControls ||
      m.point.x < 24 ||
      m.point.x > width - 24 ||
      m.point.y < 24 ||
      m.point.y > height - 36
    ) {
      offsetX += width / 2 - m.point.x;
      offsetY += height / 2 - m.point.y;
      draw();
    } else highlight();
  }
  function fit() {
    width = map.clientWidth;
    height = map.clientHeight;
    if (!width || !height) return;
    for (const l of labels) l.label.hidden = false;
    for (const l of labels) l.halfWidth = l.label.offsetWidth / 2 + 3;
    unit = Math.max(
      width / 7,
      height / 3,
      Math.min(
        (width - 84) / Math.max(1, Math.max(...x) - Math.min(...x)),
        (height - 78) / Math.max(1, Math.max(...y) - Math.min(...y)),
      ),
    );
    zoom = 1;
    offsetX = width / 2 - cx * unit;
    offsetY = height / 2 - cy * unit - 4;
    declutter(markers, unit);
    draw();
  }
  function scaleAt(factor: number, x = width / 2, y = height / 2) {
    const target = clamp(zoom * factor, Math.max(0.81, width / (unit * 7), height / (unit * 3)), 5);
    offsetX = x - ((x - offsetX) * target) / zoom;
    offsetY = y - ((y - offsetY) * target) / zoom;
    zoom = target;
    declutter(markers, unit * zoom);
    draw();
  }
  function control(name: string, icon: string, handler: () => void) {
    const button = element('button', '');
    button.type = 'button';
    button.title = name;
    button.setAttribute('aria-label', name);
    button.innerHTML = `<svg viewBox="0 0 24 24" width="17" height="17" stroke="currentColor" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icon}"/></svg>`;
    button.onclick = handler;
    controls.append(button);
    return button;
  }
  const plus = control(tr('Zoom in', 'הגדלת המפה'), 'M5 12H19M12 5V19', () => scaleAt(1.4));
  const minus = control(tr('Zoom out', 'הקטנת המפה'), 'M5 12H19', () => scaleAt(1 / 1.4));
  control(
    tr('Fit all locations', 'הצגת כל המיקומים'),
    'M8 3H3V8M16 3H21V8M3 16V21H8M16 21H21V16M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
    fit,
  );
  const toggle = control(
    tr('Show connections', 'הצגת קווי שיבוץ'),
    'M8 7h9a5 5 0 0 1 0 10H8M3 7a2.5 2.5 0 1 1 5 0a2.5 2.5 0 0 1-5 0M3 17a2.5 2.5 0 1 1 5 0a2.5 2.5 0 0 1-5 0',
    () => {
      showRoutes = !showRoutes;
      toggle.setAttribute('aria-pressed', String(showRoutes));
      highlight();
    },
  );
  toggle.setAttribute('aria-pressed', 'true');
  // Only capture map gestures. The page remains scrollable with an unmodified mouse wheel.
  const pointers = new Map<number, Point>();
  let dragged = false;
  function clearPin() {
    pinned = hover = null;
    highlight();
    view.select(null);
  }
  map.onpointerdown = (e) => {
    if (e.button !== 0 || (e.target as Element).closest('button, a')) return;
    dragged = pointers.size > 0;
    hover = null;
    map.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  map.onpointermove = (e) => {
    const prior = pointers.get(e.pointerId);
    if (!prior) return;
    const current = { x: e.clientX, y: e.clientY };
    if (!dragged && distance(prior, current) < 3) return;
    dragged = true;
    const other = [...pointers.values()].find((p) => p !== prior);
    pointers.set(e.pointerId, current);
    if (other) {
      const rect = map.getBoundingClientRect();
      scaleAt(
        distance(current, other) / Math.max(1, distance(prior, other)),
        other.x - rect.left,
        other.y - rect.top,
      );
    } else {
      offsetX += current.x - prior.x;
      offsetY += current.y - prior.y;
      draw();
    }
  };
  map.onpointerup = (e) => {
    if (pointers.delete(e.pointerId) && !dragged && pinned) clearPin();
  };
  map.onlostpointercapture = (e) => {
    pointers.delete(e.pointerId);
  };
  map.onwheel = (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const rect = map.getBoundingClientRect();
    scaleAt(Math.exp(clamp(-e.deltaY * 0.005, -0.4, 0.4)), e.clientX - rect.left, e.clientY - rect.top);
  };
  map.onkeydown = (e) => {
    if (e.key === 'Escape') {
      clearPin();
      return;
    }
    switch (e.key) {
      case 'ArrowLeft':
        offsetX += 48;
        break;
      case 'ArrowRight':
        offsetX -= 48;
        break;
      case 'ArrowUp':
        offsetY += 48;
        break;
      case 'ArrowDown':
        offsetY -= 48;
        break;
      case 'Home':
        fit();
        break;
      case '+':
      case '=':
        scaleAt(1.4);
        break;
      case '-':
        scaleAt(1 / 1.4);
        break;
      default:
        return;
    }
    e.preventDefault();
    draw();
  };
  const key = element('div', 'dispatch-legend');
  key.append(
    element('span', 'key-worker', tr('Technician', 'טכנאי')),
    element('span', 'key-job', tr('Service call', 'קריאה')),
    element('span', 'key-change', tr('Changed', 'שינוי')),
    element('span', 'key-urgent', tr('Urgent', 'דחוף')),
  );
  if (calls.some((c) => !c.assignment))
    key.append(element('span', 'key-unassigned', tr('Unassigned', 'ללא שיבוץ')));
  shell.append(map, key);
  container.replaceChildren(shell);
  fit();
  const resize = new ResizeObserver(fit);
  resize.observe(map);
  function onSelect(e: Event) {
    pinned = (e as CustomEvent<string | null>).detail;
    hover = null;
    const selected = pinned && lookup.get(pinned);
    if (selected) reveal(selected);
    else highlight();
  }
  container.addEventListener('job-select', onSelect);
  return () => {
    resize.disconnect();
    container.removeEventListener('job-select', onSelect);
    shell.remove();
  };
}
