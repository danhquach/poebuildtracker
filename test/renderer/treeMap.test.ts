import { describe, expect, it } from 'vitest';
import { Pictures } from '../../src/renderer/treeArt';
import { MAX_SCALE, MIN_SCALE, frame, frameState, homePoints, nodeStatuses, zoomAt } from '../../src/renderer/treeMap';
import type { PassiveListView, PassivesView } from '../../src/renderer/view';

const list = (status: PassiveListView['status'], ...ids: string[]): PassiveListView => ({ status, title: '', hint: '', count: ids.length, rows: [{ ids }] });
const view = (o: Partial<PassivesView>): PassivesView => ({ compared: true, incomplete: false, lists: [], stage: [], taken: [], ...o });

describe('nodeStatuses', () => {
  it('gives each node one status; next beats to take and to connect', () => {
    const p = view({ stage: ['a', 'b', 'c'], taken: ['a', 'x', 'y', 'z', 'w'], lists: [list('next', 'b', 'g'), list('offGuide', 'x'), list('refund', 'y'), list('missing', 'b', 'c'), list('gap', 'g', 'h'), list('link', 'z'), list('ahead', 'w')] });
    expect(Object.fromEntries(nodeStatuses(p))).toEqual({ a: 'taken', b: 'next', c: 'todo', g: 'next', h: 'gap', x: 'offGuide', y: 'refund', z: 'link', w: 'ahead' });
  });
});

describe('camera', () => {
  it('keeps the point under the pointer when zooming, within limits', () => {
    const c = { x: 100, y: -50, scale: 0.1 };
    const z = zoomAt(c, 2, 200, 80);
    expect(z.scale).toBeCloseTo(0.2);
    expect(z.x + 200 / z.scale).toBeCloseTo(c.x + 200 / c.scale);
    expect(z.y + 80 / z.scale).toBeCloseTo(c.y + 80 / c.scale);
    expect(zoomAt(c, 1e6).scale).toBe(MAX_SCALE);
    expect(zoomAt(c, 1e-6).scale).toBe(MIN_SCALE);
  });

  it('frames points that fit, and goes to the first one when they are too far apart', () => {
    expect(frame([{ x: 0, y: 0 }, { x: 1000, y: 200 }], 900, 600)).toMatchObject({ x: 500, y: 100 });
    expect(frame([{ x: 0, y: 0 }, { x: 20000, y: 0 }], 900, 600)).toMatchObject({ x: 0, y: 0 });
    expect(frame([], 900, 600).scale).toBeGreaterThan(0);
  });

  it("opens on the class tree's next nodes, then the ascendancy's, then the path", () => {
    const map = { nodes: [{ id: 'a', name: '', x: 0, y: 0 }, { id: 'b', name: '', x: 1, y: 0 }, { id: 'm', name: '', x: 9, y: 9, asc: 'Witch3' }], edges: [] };
    const ids = (s: [string, 'taken' | 'next' | 'todo'][]) => homePoints(map, new Map(s)).map((n) => n.id);
    expect(ids([['a', 'taken'], ['b', 'next'], ['m', 'next']])).toEqual(['b']);
    expect(ids([['a', 'taken'], ['m', 'next']])).toEqual(['m']);
    expect(ids([['a', 'taken'], ['b', 'todo'], ['m', 'todo']])).toEqual(['a', 'b']);
  });
});

describe('pictures', () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it('fetches what a draw asked for once, and says when it is there', async () => {
    const asked: number[] = [];
    let changes = 0;
    const p = new Pictures(async (n) => { asked.push(n); return `picture ${n}`; }, () => changes++);
    expect(p.get(1)).toBeUndefined();
    p.load();
    p.get(1);
    p.load();
    await settle();
    expect([p.get(1), asked, changes]).toEqual(['picture 1', [1], 1]);
  });

  it('leaves out one that cannot be read, and does not ask again', async () => {
    let asked = 0;
    const p = new Pictures<string>(async () => { asked++; throw new Error('damaged'); }, () => {});
    for (let draw = 0; draw < 3; draw++) {
      expect(p.get(1)).toBeUndefined();
      p.load();
      await settle();
    }
    expect(asked).toBe(1);
  });

  it('asks for a few at a time, and forgets what has gone out of view', async () => {
    const asked: number[] = [];
    const done: (() => void)[] = [];
    const p = new Pictures((n) => { asked.push(n); return new Promise<string>((r) => done.push(() => r('ok'))); }, () => {});
    for (let n = 0; n < 20; n++) p.get(n);
    p.load();
    expect(asked).toEqual([0, 1, 2, 3, 4, 5]);
    done.forEach((d) => d());
    await settle();
    p.get(50);
    p.load();
    expect(asked.slice(6)).toEqual([50]);
  });

  it('frames taken nodes as taken, also those that are a mistake', () => {
    expect(([undefined, 'todo', 'gap', 'next', 'taken', 'link', 'ahead', 'offGuide', 'refund'] as const).map(frameState)).toEqual([0, 0, 0, 1, 2, 2, 2, 2, 2]);
  });
});
