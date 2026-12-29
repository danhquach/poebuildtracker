import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StateExporter } from '../../src/main/stateExporter';

describe('StateExporter', () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-14T09:00:00Z') }));
  afterEach(() => vi.useRealTimers());

  it('a burst of changes is one write, stamped with the write time in UTC', () => {
    const write = vi.fn();
    const e = new StateExporter(() => ({ a: 1 }), write);
    e.schedule();
    vi.advanceTimersByTime(400);
    e.schedule();
    vi.advanceTimersByTime(100);
    expect(write.mock.calls).toEqual([[{ a: 1, exportedAt: '2026-12-14T09:00:00.500Z' }]]);
    vi.advanceTimersByTime(5000);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('writes again only when the state changed', () => {
    let a = 1;
    const write = vi.fn();
    const e = new StateExporter(() => ({ a }), write);
    e.flush();
    e.flush();
    expect(write).toHaveBeenCalledTimes(1);
    a = 2;
    e.flush();
    expect(write).toHaveBeenCalledTimes(2);
  });

  it('a failed write is tried again', () => {
    const write = vi.fn().mockImplementationOnce(() => { throw new Error('EPERM'); });
    const e = new StateExporter(() => ({ a: 1 }), write);
    e.flush();
    vi.advanceTimersByTime(2000);
    expect(write).toHaveBeenCalledTimes(2);
  });

  it("a state that can't be built writes nothing and doesn't throw", () => {
    const write = vi.fn();
    const e = new StateExporter(() => { throw new RangeError(); }, write);
    e.flush();
    vi.advanceTimersByTime(5000);
    expect(write).not.toHaveBeenCalled();
  });
});
