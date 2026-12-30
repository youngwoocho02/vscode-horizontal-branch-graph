import type { Revision } from './history';

export interface Layout {
  rows: Revision[];
  main?: string;
  selected?: string;
  base?: string;
  current?: string;
  highlight?: string;
  matches?: Set<string>;
  pins: string[];
}

interface Span {
  name: string;
  first: number;
  last: number;
}

function packBranches({ rows, pins, main }: Layout) {
  const spansByFirstCommit = new Map<string, Span>();
  rows.forEach(({ branch }, index) => {
    const span = spansByFirstCommit.get(branch);
    if (span) span.last = index;
    else spansByFirstCommit.set(branch, { name: branch, first: index, last: index });
  });
  const pinned: Span[][] = [];
  for (const name of pins) {
    const span = spansByFirstCommit.get(name);
    if (span) pinned.push([span]);
    spansByFirstCommit.delete(name);
  }
  const shared: Span[][] = [];
  for (const span of spansByFirstCommit.values()) {
    const lane = shared.find(parts => parts.at(-1)!.last < span.first);
    if (lane) lane.push(span);
    else shared.push([span]);
  }
  const workspace = shared.findIndex(parts => parts.some(span => span.name === main));
  if (workspace > 0) shared.unshift(...shared.splice(workspace, 1));
  return pinned.concat(shared);
}

function svg(name: string, attrs: Record<string, string | number>) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

const viewport = document.querySelector('section')!;
const canvas = document.querySelector<HTMLElement>('#canvas')!;
const map = document.querySelector<HTMLCanvasElement>('#map')!;
const links = svg('svg', { class: 'links' });
const dates = document.createElement('div');
const lanes = document.createElement('div');
const dots = document.createElement('div');
dots.id = 'dots';
dates.id = 'dates';
lanes.id = 'lanes';
canvas.append(links, dots, lanes, dates);

export function chart(choose: (item: Revision, compare: boolean) => void, open: () => void,
  branch: (name: string) => void, saveZoom: (spacing: number) => void, spacing: number) {
  let layout: Layout;
  const points = new Map<string, { x: number; y: number; branch: string }>();
  const visible = new Map<string, HTMLButtonElement>();
  const width = () => viewport.clientWidth;
  const compact = () => spacing < 70;
  const rowHeight = () => compact() ? 66 : spacing >= 155 ? 132 : 108;
  const padding = () => Math.max(40, spacing / 2);
  const xAt = (i: number) => padding() + i * spacing;
  const indexAt = (x: number) => (x - padding()) / spacing;
  let graphWidth = 0;
  let graphHeight = 0;

  function focus(id?: string) {
    const point = id && points.get(id);
    if (point) viewport.scrollTo(point.x - width() / 2, point.y - viewport.clientHeight / 2);
  }

  function adjacent(item: Revision, direction: number) {
    const point = points.get(item.id);
    if (!point) return;
    const y = point.y + direction * rowHeight();
    let nearest: Revision | undefined;
    let distance = Infinity;
    for (const candidate of layout.rows) {
      const next = points.get(candidate.id)!;
      if (next.y === y && Math.abs(point.x - next.x) < distance) {
        nearest = candidate;
        distance = Math.abs(point.x - next.x);
      }
    }
    return nearest;
  }

  function dot(item: Revision) {
    const node = document.createElement('button');
    node.className = 'dot';
    node.tabIndex = -1;
    node.dataset.id = item.id;
    const point = points.get(item.id)!;
    node.style.left = point.x + 'px';
    node.style.top = point.y + 'px';
    node.style.width = Math.max(12, spacing - 4) + 'px';
    node.title = [item.displayId, item.subject, item.author, item.branch, ...(item.badges ?? [])].join('\n');
    node.setAttribute('aria-label', node.title);
    const initials = item.author.split('@')[0].split(/[ ._-]+/).map(s => s[0]).join('').slice(0, 2).toUpperCase();
    const hue = Array.from(item.author).reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 0);
    const line = (name: string, text: string) => {
      const el = document.createElement('span');
      el.className = name;
      el.textContent = text;
      node.append(el);
      return el;
    };
    const current = item.id === layout.current;
    node.classList.toggle('current', current);
    line('avatar', compact() ? '' : initials || '·').style.backgroundColor = 'hsl(' + hue + ' 49% 35%)';
    if (!compact() || current) line('code', current ? (item.displayId.startsWith('cs:') ? 'Workspace' : 'HEAD') : item.displayId);
    if (!compact()) line('caption', item.subject);
    if (spacing >= 155) line('author', item.author.split('@')[0] + ' · ' +
      new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    node.onclick = e => { if (e.detail < 2) choose(item, e.shiftKey); };
    node.ondblclick = open;
    return node;
  }

  const overview = document.createElement('canvas');
  function minimap() {
    const ctx = map.getContext('2d')!;
    const scale = map.width / graphWidth;
    const vertical = map.height / graphHeight;
    ctx.clearRect(0, 0, map.width, map.height);
    if (overview.width && overview.height) ctx.drawImage(overview, 0, 0);
    ctx.fillStyle = '#80bfff29';
    ctx.strokeStyle = '#639bc9';
    const rect = [viewport.scrollLeft * scale, viewport.scrollTop * vertical,
      Math.min(graphWidth, width()) * scale, Math.min(graphHeight, viewport.clientHeight) * vertical] as const;
    ctx.fillRect(...rect);
    ctx.strokeRect(...rect);
    const selected = layout.selected && points.get(layout.selected);
    if (selected) {
      ctx.fillStyle = '#eeae49';
      ctx.fillRect(selected.x * scale - 2, selected.y * vertical - 2, 5, 5);
    }
  }

  function paint() {
    if (!layout) return;
    const start = Math.max(0, Math.floor(indexAt(viewport.scrollLeft)) - 2);
    const end = Math.ceil(indexAt(viewport.scrollLeft + width())) + 2;
    const onScreen = new Set<string>();
    for (const item of layout.rows.slice(start, end)) {
      const y = points.get(item.id)!.y - viewport.scrollTop;
      if (y < -rowHeight() || y > viewport.clientHeight + rowHeight()) continue;
      onScreen.add(item.id);
      let node = visible.get(item.id);
      if (!node) {
        node = dot(item);
        visible.set(item.id, node);
        dots.append(node);
      }
      node.classList.toggle('selected', layout.selected === item.id);
      node.classList.toggle('base', layout.base === item.id);
      node.classList.toggle('dim', !!layout.matches && !layout.matches.has(item.id) ||
        !!layout.highlight && item.branch !== layout.highlight);
    }
    for (const [id, node] of visible) {
      if (onScreen.has(id)) continue;
      node.remove();
      visible.delete(id);
    }
    minimap();
  }

  function draw(next: Layout) {
    layout = next;
    const { rows, highlight } = layout;
    const tracks = packBranches(layout);
    const height = rowHeight();
    const top = Math.max(38, (viewport.clientHeight - tracks.length * height) / 2);
    const lanesY = new Map<string, number>();
    tracks.forEach((parts, index) => {
      for (const span of parts) lanesY.set(span.name, top + (index + .5) * height);
    });
    graphWidth = Math.max(1, width(), xAt(rows.length - 1) + padding());
    graphHeight = Math.max(viewport.clientHeight, top + tracks.length * height + 12);
    canvas.style.width = graphWidth + 'px';
    canvas.style.height = graphHeight + 'px';
    canvas.classList.toggle('compact', compact());
    links.setAttribute('width', String(graphWidth));
    links.setAttribute('height', String(graphHeight));
    links.replaceChildren();
    dates.replaceChildren();
    lanes.replaceChildren();
    visible.clear();
    dots.replaceChildren();
    points.clear();
    let day = '';
    let lastLabel = -Infinity;
    const labelGap = width() * .8;
    const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    rows.forEach((item, index) => {
      const x = xAt(index);
      points.set(item.id, { x, y: lanesY.get(item.branch)!, branch: item.branch });
      const date = Number.isFinite(item.timestamp) ? dateFormat.format(item.timestamp) : '';
      if ((date !== day || x - lastLabel > labelGap) && x - lastLabel >= 106) {
        const stamp = document.createElement('span');
        stamp.textContent = date;
        stamp.style.left = x - padding() + 5 + 'px';
        dates.append(stamp);
        links.append(svg('line', { x1: x - padding(), x2: x - padding(), y1: 0, y2: '100%', class: 'day' }));
        lastLabel = x;
        day = date;
      }
    });
    const leaves = new Map<string, number>();
    for (const name of lanesY.keys()) {
      const leaf = name.split('/').at(-1)!;
      leaves.set(leaf, (leaves.get(leaf) ?? 0) + 1);
    }
    const cap = Math.min(17, spacing * .34);
    const gap = compact() ? 1 : 3;
    for (const parts of tracks) parts.forEach(({ name, first, last }, index) => {
      const y = lanesY.get(name)!;
      const start = xAt(first);
      const end = xAt(last);
      const label = document.createElement('div');
      const left = start - spacing / 2 + gap;
      const right = parts[index + 1] ? xAt(parts[index + 1].first) - spacing / 2 : graphWidth;
      const labelWidth = Math.min(right - left - gap, end - left + Math.max(100, spacing / 2));
      label.style.left = left + 'px';
      label.style.width = labelWidth + 'px';
      label.style.top = y - (compact() ? 34 : 60) + 'px';
      const button = document.createElement('button');
      const leaf = name.split('/').at(-1)!;
      const unique = leaves.get(leaf) === 1;
      const title = (layout.pins.includes(name) ? '★ ' : '') + (unique && !name.includes(': ') ? leaf : name);
      button.textContent = labelWidth < 26 ? Array.from(leaf)[0] : title;
      button.classList.toggle('initial', labelWidth < 26);
      button.setAttribute('aria-label', name);
      button.title = name;
      button.classList.toggle('highlight', name === highlight);
      button.onclick = () => branch(name);
      label.append(button);
      lanes.append(label);
      links.append(svg('rect', { x: start - cap, y: y - 4, width: end - start + cap * 2, height: 8, rx: 4,
        class: 'rail' + (highlight && highlight !== name ? ' dim' : '') }));
    });
    for (const item of rows) {
      const to = points.get(item.id)!;
      item.parentIds.forEach((id, index) => {
        const from = points.get(id);
        if (!from || (from.branch === item.branch && index === 0)) return;
        const mid = (to.x + from.x) / 2;
        const bend = from.y === to.y ? height * .34 : 0;
        const dim = highlight && highlight !== item.branch && highlight !== from.branch;
        links.append(svg('path', { d: `M${from.x} ${from.y} C${mid} ${from.y - bend}, ${mid} ${to.y - bend}, ${to.x} ${to.y}`,
          class: (index === 0 ? 'fork' : 'merge') + (dim ? ' dim' : '') }));
      });
    }
    overview.width = map.width = map.clientWidth;
    overview.height = map.height = map.clientHeight;
    const context = overview.getContext('2d')!;
    context.fillStyle = '#609fd6';
    for (const { x, y } of points.values()) {
      context.fillRect(x * map.width / graphWidth, y * map.height / graphHeight, 3, 3);
    }
    paint();
  }

  function zoom(value: number, mouse?: number) {
    if (!layout) return;
    const anchor = mouse ?? width() / 2;
    const index = indexAt(viewport.scrollLeft + anchor);
    spacing = Math.min(300, Math.max(12, value));
    saveZoom(spacing);
    draw(layout);
    if (mouse === undefined) focus(layout.selected);
    else viewport.scrollLeft = xAt(index) - anchor;
  }

  viewport.onscroll = paint;
  viewport.onwheel = e => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      zoom(spacing * (e.deltaY < 0 ? 1.2 : 1 / 1.2), e.clientX - viewport.getBoundingClientRect().left);
    } else if (viewport.scrollHeight <= viewport.clientHeight && !e.deltaX) {
      e.preventDefault();
      viewport.scrollLeft += e.deltaY;
    }
  };
  viewport.onpointerdown = e => {
    if (!(e.target as Element).closest('button') && e.button === 0) viewport.setPointerCapture(e.pointerId);
  };
  viewport.onpointermove = e => {
    if (viewport.hasPointerCapture(e.pointerId)) viewport.scrollBy(-e.movementX, -e.movementY);
  };
  function jump(e: PointerEvent) {
    viewport.scrollTo(e.offsetX / map.clientWidth * graphWidth - width() / 2,
      e.offsetY / map.clientHeight * graphHeight - viewport.clientHeight / 2);
  }
  map.onpointerdown = e => { map.setPointerCapture(e.pointerId); jump(e); };
  map.onpointermove = e => { if (map.hasPointerCapture(e.pointerId)) jump(e); };
  new ResizeObserver(() => { if (layout) draw(layout); }).observe(viewport);
  document.getElementById('in')!.onclick = () => zoom(spacing * 1.35);
  document.getElementById('out')!.onclick = () => zoom(spacing / 1.35);
  function fit() { if (layout) zoom((width() - 80) / Math.max(1, layout.rows.length)); }
  document.getElementById('fit')!.onclick = fit;
  document.getElementById('fit')!.ondblclick = () => zoom(106);
  return { draw, focus, adjacent, resetZoom: () => zoom(106), update(next: Partial<Layout>) {
    if (layout) { Object.assign(layout, next); paint(); }
  } };
}
