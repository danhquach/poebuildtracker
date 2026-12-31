import type { MapEdge, MapNode, TreeArt, TreeMap } from '../core/treeMap';
import { Pictures, fetchPicture } from './treeArt';
import type { PassivesView } from './view';

/** How a node is drawn. `todo`: in the stage and not taken, or not known to be. */
export type NodeStatus = 'taken' | 'todo' | 'next' | 'gap' | 'offGuide' | 'refund' | 'ahead' | 'link';

export const STATUS_TEXT: Record<NodeStatus, string> = {
  taken: 'taken', todo: 'to take', next: 'take next', gap: 'to connect (not in the guide)', offGuide: 'off the guide, refund it',
  refund: 'to refund, the guide drops it by this stage', ahead: 'taken early, for a later stage', link: 'taken, connects guide nodes',
};

/** Every node the map highlights, with its status. */
export function nodeStatuses(p: PassivesView): Map<string, NodeStatus> {
  const out = new Map<string, NodeStatus>(p.stage.map((id) => [id, 'todo']));
  const taken = new Set(p.taken);
  for (const id of p.stage) if (taken.has(id)) out.set(id, 'taken');
  // 'next' last: those nodes are in 'missing' or 'gap' too.
  for (const status of ['gap', 'link', 'ahead', 'refund', 'offGuide', 'next'] as const)
    for (const row of p.lists.find((l) => l.status === status)?.rows ?? []) for (const id of row.ids) out.set(id, status);
  return out;
}

/** What the screen shows: the tree point at its centre, and pixels per tree unit. */
export interface Camera { x: number; y: number; scale: number }
export const MIN_SCALE = 0.012;
export const MAX_SCALE = 0.8;
/** From this zoom on the game's art is drawn; further out it would be too small to read. */
export const ART_SCALE = 0.13;
const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

/** Zooms with the tree point under (px, py) staying put; the pixel is relative to the screen's centre. */
export function zoomAt(c: Camera, factor: number, px = 0, py = 0): Camera {
  const scale = clamp(c.scale * factor, MIN_SCALE, MAX_SCALE);
  return { x: c.x + px / c.scale - px / scale, y: c.y + py / c.scale - py / scale, scale };
}

/** Shows all the points if they stay readable at that zoom, else zooms in on the first one. */
export function frame(points: { x: number; y: number }[], width: number, height: number): Camera {
  if (!points.length) return { x: 0, y: 0, scale: MIN_SCALE * 2 };
  const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
  const [x1, x2, y1, y2] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min(width / (x2 - x1 + 1600), height / (y2 - y1 + 1600));
  if (scale < 0.12) return { x: points[0]!.x, y: points[0]!.y, scale: 0.26 };
  return { x: (x1 + x2) / 2, y: (y1 + y2) / 2, scale: Math.min(scale, 0.32) };
}

/** What the map opens on: the next nodes (the class tree's before the ascendancy's), else the path. */
export function homePoints(map: TreeMap, status: Map<string, NodeStatus>): MapNode[] {
  const on = (test: (s: NodeStatus) => boolean) => map.nodes.filter((n) => { const s = status.get(n.id); return s && test(s); });
  const next = on((s) => s === 'next');
  const main = next.filter((n) => !n.asc);
  if (next.length) return main.length ? main : next;
  const path = on(() => true);
  return path.some((n) => !n.asc) ? path.filter((n) => !n.asc) : path;
}

const RADIUS = { small: 26, jewel: 38, notable: 42, keystone: 56 };
/** With the game's art: half the size of the frame and of the icon in it, as Path of Building draws them. */
const ART_SIZE = { small: [54, 37], jewel: [76, 76], notable: [80, 54], keystone: [120, 82] } as const;
const ASCENDANCY_SIZE = { small: [80, 37], jewel: [80, 80], notable: [100, 54], keystone: [120, 82] } as const;
const START_SIZE = [50, 37] as const;
const EMBLEM_SIZE = 190;
const artSize = (n: MapNode) => (n.asc ? (n.start ? START_SIZE : ASCENDANCY_SIZE[n.kind ?? 'small']) : ART_SIZE[n.kind ?? 'small']);

/** The frame a node gets: the game's own for taken, free to take next, and the rest. */
export function frameState(s: NodeStatus | undefined): 0 | 1 | 2 {
  return isTaken(s) ? 2 : s === 'next' ? 1 : 0;
}

const COLOR = { bg: '#0b0a08', line: '#3a322a', node: '#4d4338', taken: '#86b86f', todo: '#f4ead2', next: '#ffd257', gap: '#f4ead2', offGuide: '#ff6a52', refund: '#e0aa48', ahead: '#8fb4ff', link: '#86b86f' };
/** Drawn in this order, so what to do lies on top. */
const ORDER: NodeStatus[] = ['ahead', 'taken', 'link', 'todo', 'gap', 'refund', 'offGuide', 'next'];
const isTaken = (s: NodeStatus | undefined) => s === 'taken' || s === 'link' || s === 'ahead' || s === 'refund' || s === 'offGuide';

export class TreeMapView {
  private map: TreeMap | undefined;
  private status = new Map<string, NodeStatus>();
  private camera: Camera | undefined;
  private selected: string | undefined;
  private queued = false;
  /** Where labels are this time, so a label that would cover another is left out. */
  private labels: { x: number; y: number; w: number }[] = [];
  private readonly byId = new Map<string, MapNode>();
  private shown: MapNode[] = [];
  private lines: MapEdge[] = [];
  private art: TreeArt | undefined;
  private readonly pictures = new Pictures(fetchPicture, () => this.redraw());

  /** `onSelect`: the node under the pointer or picked by key; undefined for none. */
  constructor(private readonly canvas: HTMLCanvasElement, private readonly onSelect: (text: string | undefined) => void) {
    new ResizeObserver(() => this.redraw()).observe(canvas);
    this.listen();
  }

  setMap(map: TreeMap) {
    this.map = map;
    this.byId.clear();
    for (const n of map.nodes) this.byId.set(n.id, n);
    this.update(this.status);
  }

  /** The game's pictures: drawn as they arrive, on the same view. */
  setArt(art: TreeArt) {
    this.art = art;
    this.redraw();
  }

  /** New statuses, with the zoom and position left alone. */
  update(status: Map<string, NodeStatus>) {
    this.status = status;
    if (!this.map) return;
    // Every ascendancy has its own small tree out there: only those in play are drawn.
    const ascendancies = new Set([...status.keys()].map((id) => this.byId.get(id)?.asc));
    const visible = (n: MapNode) => !n.asc || ascendancies.has(n.asc);
    this.shown = this.map.nodes.filter(visible);
    this.lines = this.map.edges.filter(([a]) => visible(this.map!.nodes[a]!));
    this.describe();
    this.redraw();
  }

  /** Back to the character's next nodes. */
  home() {
    if (!this.map || !this.canvas.clientWidth) return;
    this.camera = frame(homePoints(this.map, this.status), this.canvas.clientWidth, this.canvas.clientHeight);
    this.redraw();
  }

  zoom(factor: number) {
    if (this.camera) this.camera = zoomAt(this.camera, factor);
    this.redraw();
  }

  has(id: string) {
    return this.byId.has(id);
  }

  /** Selects a node and brings it to the middle. */
  show(id: string) {
    const n = this.byId.get(id);
    if (!n) return;
    this.camera = { x: n.x, y: n.y, scale: Math.max(this.camera?.scale ?? 0, 0.2) };
    this.select(id);
  }

  select(id: string | undefined) {
    if (id === this.selected) return;
    this.selected = id;
    this.describe();
    this.redraw();
  }

  private describe() {
    const n = this.selected === undefined ? undefined : this.byId.get(this.selected);
    const s = n && this.status.get(n.id);
    this.onSelect(n && `${n.name}: ${n.start ? 'start' : s ? STATUS_TEXT[s] : 'not in this stage'}`);
  }

  private listen() {
    const c = this.canvas;
    let drag: { x: number; y: number } | undefined;
    const at = (e: MouseEvent) => {
      const box = c.getBoundingClientRect();
      return { x: e.clientX - box.left - box.width / 2, y: e.clientY - box.top - box.height / 2 };
    };
    c.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, y: e.clientY };
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', (e) => {
      if (drag && this.camera) {
        this.pan(drag.x - e.clientX, drag.y - e.clientY);
        drag = { x: e.clientX, y: e.clientY };
      } else this.select(this.nearest(at(e)));
    });
    for (const end of ['pointerup', 'pointercancel']) c.addEventListener(end, () => (drag = undefined));
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = at(e);
      if (this.camera) this.camera = zoomAt(this.camera, Math.exp(-e.deltaY * 0.0015), p.x, p.y);
      this.redraw();
    }, { passive: false });
    c.addEventListener('keydown', (e) => {
      const step = 80;
      const keys: Record<string, () => void> = {
        ArrowLeft: () => this.pan(-step, 0), ArrowRight: () => this.pan(step, 0), ArrowUp: () => this.pan(0, -step), ArrowDown: () => this.pan(0, step),
        '+': () => this.zoom(1.3), '=': () => this.zoom(1.3), '-': () => this.zoom(1 / 1.3), Home: () => this.home(),
        n: () => this.step(1), p: () => this.step(-1),
      };
      if (e.ctrlKey || e.metaKey || e.altKey || !Object.hasOwn(keys, e.key)) return;
      e.preventDefault();
      keys[e.key]!();
    });
  }

  private pan(dx: number, dy: number) {
    if (this.camera) this.camera = { ...this.camera, x: this.camera.x + dx / this.camera.scale, y: this.camera.y + dy / this.camera.scale };
    this.redraw();
  }

  /** The next or previous node there is something to do about. */
  private step(by: number) {
    const todo = (['next', 'offGuide', 'refund', 'gap', 'todo'] as const).flatMap((s) => [...this.status].filter(([id, x]) => x === s && this.byId.has(id)).map(([id]) => id));
    if (!todo.length) return;
    const now = this.selected === undefined ? -1 : todo.indexOf(this.selected);
    this.show(todo[now < 0 ? (by > 0 ? 0 : todo.length - 1) : (now + by + todo.length) % todo.length]!);
  }

  private nearest(p: { x: number; y: number }): string | undefined {
    const c = this.camera;
    if (!c) return undefined;
    let best: string | undefined;
    let reach = 1;
    for (const n of this.shown) {
      const d = Math.hypot((n.x - c.x) * c.scale - p.x, (n.y - c.y) * c.scale - p.y) / Math.max(9, this.radius(n) * c.scale + 3);
      if (d < reach) [best, reach] = [n.id, d];
    }
    return best;
  }

  private redraw() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.draw();
    });
  }

  private draw() {
    const { canvas, map } = this;
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    const g = canvas.getContext('2d');
    if (!g || !map || !w || !h) return;
    if (!this.camera) return this.home();
    const { x, y, scale } = this.camera;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = COLOR.bg;
    g.fillRect(0, 0, canvas.width, canvas.height);
    // Tree units from here on; `px` turns screen pixels into them.
    g.setTransform(scale * dpr, 0, 0, scale * dpr, (w / 2 - x * scale) * dpr, (h / 2 - y * scale) * dpr);
    const px = 1 / scale;
    const [halfW, halfH] = [w * px / 2 + 400, h * px / 2 + 400];
    const near = (n: MapNode) => Math.abs(n.x - x) < halfW && Math.abs(n.y - y) < halfH;

    const trace = (edges: MapEdge[]) => {
      g.beginPath();
      for (const [a, b, cx, cy] of edges) {
        const [p, q] = [map.nodes[a]!, map.nodes[b]!];
        if (!near(p) && !near(q)) continue;
        g.moveTo(p.x, p.y);
        if (cx === undefined || cy === undefined) g.lineTo(q.x, q.y);
        else {
          const from = Math.atan2(p.y - cy, p.x - cx);
          const to = Math.atan2(q.y - cy, q.x - cx);
          // The short way round.
          const back = (to - from + 2 * Math.PI) % (2 * Math.PI) > Math.PI;
          g.arc(cx, cy, Math.hypot(p.x - cx, p.y - cy), from, to, back);
        }
      }
    };
    const stroke = (edges: MapEdge[], color: string, width: number, dash: number[] = []) => {
      if (!edges.length) return;
      g.strokeStyle = color;
      g.lineWidth = width * px;
      g.setLineDash(dash.map((d) => d * px));
      trace(edges);
      g.stroke();
      g.setLineDash([]);
    };

    // The rest of the tree, dimmed.
    g.imageSmoothingQuality = 'medium';
    if (this.artOn()) {
      g.globalAlpha = 0.2;
      for (const [ex, ey, picture] of this.art!.emblems) {
        if (Math.abs(ex - x) > halfW || Math.abs(ey - y) > halfH) continue;
        const image = this.pictures.get(picture);
        if (image) g.drawImage(image, ex - EMBLEM_SIZE, ey - EMBLEM_SIZE, 2 * EMBLEM_SIZE, 2 * EMBLEM_SIZE);
      }
      g.globalAlpha = 1;
    }
    stroke(this.lines, COLOR.line, this.artOn() ? 2 : 1);
    const plain: MapNode[] = [];
    for (const n of this.shown) if (!this.status.has(n.id) && near(n) && !this.drawArt(g, n, 0.45)) plain.push(n);
    g.fillStyle = COLOR.node;
    g.beginPath();
    for (const n of plain) {
      const r = Math.max(this.radius(n) * 0.6, 1.3 * px);
      g.moveTo(n.x + r, n.y);
      g.arc(n.x, n.y, r, 0, 2 * Math.PI);
    }
    g.fill();

    // The path: solid where it is taken, dashed where it isn't, on a dark edge so it stands out at any zoom.
    const width = clamp(26 * scale, px > 25 ? 3 : 4, 9);
    const done: MapEdge[] = [];
    const todo: MapEdge[] = [];
    for (const e of this.lines) {
      const [p, q] = [map.nodes[e[0]]!, map.nodes[e[1]]!];
      const [s, t] = [this.status.get(p.id), this.status.get(q.id)];
      if ((!s && !p.start) || (!t && !q.start) || (!s && !t)) continue;
      (isTaken(s ?? 'taken') && isTaken(t ?? 'taken') ? done : todo).push(e);
    }
    stroke([...done, ...todo], '#000', width + 4);
    stroke(done, COLOR.taken, width);
    stroke(todo, COLOR.todo, width, [width * 2, width]);

    this.labels = [];
    const marked = ORDER.flatMap((s) => this.shown.filter((n) => this.status.get(n.id) === s && near(n)));
    for (const n of marked) this.drawNode(g, n, this.status.get(n.id)!, px);
    for (const n of this.shown) if (n.start && near(n) && (n.asc || this.touches(n))) this.label(g, n, 'START', px, COLOR.taken);
    for (const n of marked) if (this.status.get(n.id) === 'next' && n.id !== this.selected) this.label(g, n, n.name, px, COLOR.next);
    const sel = this.selected === undefined ? undefined : this.byId.get(this.selected);
    if (sel) {
      this.labels = [];
      g.strokeStyle = '#fff';
      g.lineWidth = 2.5 * px;
      g.beginPath();
      g.arc(sel.x, sel.y, this.size(sel, px) + 7 * px, 0, 2 * Math.PI);
      g.stroke();
      this.label(g, sel, sel.name, px, '#fff');
    }
    this.pictures.load();
  }

  private artOn(): boolean {
    return !!this.art && !!this.camera && this.camera.scale >= ART_SCALE;
  }

  /** A node's pictures once all of them are there; undefined leaves it plain. */
  private artOf(n: MapNode): { frame: ImageBitmap; icon?: ImageBitmap } | undefined {
    const own = this.artOn() && Object.hasOwn(this.art!.nodes, n.id) ? this.art!.nodes[n.id] : undefined;
    if (!own) return undefined;
    const frame = this.pictures.get(this.art!.frames[own[0]]![frameState(this.status.get(n.id))]);
    const icon = own[1] === undefined ? undefined : this.pictures.get(own[1]);
    if (!frame || (own[1] !== undefined && !icon)) return undefined;
    return { frame, ...(icon ? { icon } : {}) };
  }

  /** `r`: half the size of the frame, when it isn't the game's. */
  private drawArt(g: CanvasRenderingContext2D, n: MapNode, alpha = 1, r?: number): boolean {
    const art = this.artOf(n);
    if (!art) return false;
    const size = artSize(n);
    const frame = r ?? size[0];
    const icon = (frame * size[1]) / size[0];
    // On a dark disc, so the lines don't show through the picture.
    g.fillStyle = COLOR.bg;
    g.beginPath();
    g.arc(n.x, n.y, frame * 0.85, 0, 2 * Math.PI);
    g.fill();
    g.globalAlpha = alpha;
    if (art.icon) g.drawImage(art.icon, n.x - icon, n.y - icon, 2 * icon, 2 * icon);
    g.drawImage(art.frame, n.x - frame, n.y - frame, 2 * frame, 2 * frame);
    g.globalAlpha = 1;
    return true;
  }

  private radius(n: MapNode): number {
    return this.artOf(n) ? artSize(n)[0] : RADIUS[n.kind ?? 'small'];
  }

  private touches(start: MapNode): boolean {
    const i = this.map!.nodes.indexOf(start);
    return this.lines.some(([a, b]) => (a === i && this.status.has(this.map!.nodes[b]!.id)) || (b === i && this.status.has(this.map!.nodes[a]!.id)));
  }

  /** Never too small to tell the shapes apart; smaller when zoomed far out, or they'd cover each other. */
  private size(n: MapNode, px: number) {
    const least = px > 25 && this.status.get(n.id) !== 'next' ? 3.5 : (n.kind ? 9 : 7) + (this.artOn() ? 5 : 0);
    return Math.max(this.radius(n), least * px);
  }

  /** Each status has its own shape and glyph, so it reads without colour. */
  private drawNode(g: CanvasRenderingContext2D, n: MapNode, status: NodeStatus, px: number) {
    const r = this.size(n, px);
    const color = COLOR[status];
    const shape = (k: number) => {
      g.beginPath();
      if (status === 'offGuide' || status === 'refund') g.rect(n.x - r * k, n.y - r * k, 2 * r * k, 2 * r * k);
      else if (status === 'ahead') {
        g.moveTo(n.x, n.y - r * 1.3 * k);
        for (const [dx, dy] of [[1.3, 0], [0, 1.3], [-1.3, 0]] as const) g.lineTo(n.x + dx * r * k, n.y + dy * r * k);
        g.closePath();
      } else g.arc(n.x, n.y, r * k, 0, 2 * Math.PI);
    };
    if (status === 'next') {
      g.fillStyle = 'rgba(255, 210, 87, .28)';
      g.beginPath();
      g.arc(n.x, n.y, r + 11 * px, 0, 2 * Math.PI);
      g.fill();
    }
    const hollow = status === 'todo' || status === 'gap';
    const glyph = { taken: '✓', todo: '', next: '★', gap: '+', offGuide: '✕', refund: '↺', ahead: '»', link: '•' }[status];
    if (this.drawArt(g, n, 1, r)) {
      // The status as an outline and a badge.
      const line = status === 'next' ? 3.5 : 2.5;
      for (const [style, w] of [['#000', line + 2.5], [color, line]] as const) {
        shape(1);
        g.strokeStyle = style;
        g.lineWidth = w * px;
        if (status === 'gap' && style === color) g.setLineDash([5 * px, 4 * px]);
        g.stroke();
        g.setLineDash([]);
      }
      if (glyph) this.badge(g, n.x + r * 0.8, n.y - r * 0.8, clamp(r * 0.36, 7 * px, 11 * px), color, glyph, px);
      return;
    }
    shape(1);
    g.fillStyle = hollow ? COLOR.bg : color;
    g.fill();
    g.strokeStyle = hollow ? color : '#000';
    g.lineWidth = (hollow ? 3 : 1.5) * px;
    if (status === 'gap') g.setLineDash([4 * px, 3 * px]);
    g.stroke();
    g.setLineDash([]);
    if (glyph) this.glyph(g, n.x, n.y, r, hollow ? color : '#14100b', glyph);
  }

  private badge(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, glyph: string, px: number) {
    g.beginPath();
    g.arc(x, y, r, 0, 2 * Math.PI);
    g.fillStyle = color;
    g.fill();
    g.strokeStyle = '#000';
    g.lineWidth = 1.5 * px;
    g.stroke();
    this.glyph(g, x, y, r, '#14100b', glyph);
  }

  private glyph(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, glyph: string) {
    g.fillStyle = color;
    g.font = `700 ${r * 1.5}px 'Segoe UI Symbol', 'Segoe UI', system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(glyph, x, y + r * 0.08);
  }

  private label(g: CanvasRenderingContext2D, n: MapNode, text: string, px: number, color: string) {
    g.font = `600 ${13 * px}px 'Segoe UI', system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'top';
    const y = n.y + this.size(n, px) + 13 * px;
    const w = g.measureText(text).width + 6 * px;
    if (this.labels.some((l) => Math.abs(l.x - n.x) < (l.w + w) / 2 && Math.abs(l.y - y) < 16 * px)) return;
    this.labels.push({ x: n.x, y, w });
    g.lineJoin = 'round';
    g.strokeStyle = '#000';
    g.lineWidth = 4 * px;
    g.strokeText(text, n.x, y);
    g.fillStyle = color;
    g.fillText(text, n.x, y);
  }
}
