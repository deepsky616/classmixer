import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installPrivacyGuard } from '../privacyGuard';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup() {
  const windowTarget = new EventTarget();
  const documentTarget = Object.assign(new EventTarget(), { hidden: false });
  const onMask = vi.fn();
  const dispose = installPrivacyGuard({ windowTarget, documentTarget, onMask });
  return { windowTarget, documentTarget, onMask, dispose };
}

describe('privacy guard lifecycle', () => {
  it.each(['blur', 'pagehide', 'pageshow', 'beforeprint'])('masks on %s, including history restoration', type => {
    const { windowTarget, onMask, dispose } = setup();
    windowTarget.dispatchEvent(new Event(type));
    expect(onMask).toHaveBeenCalledOnce();
    dispose();
  });
  it('masks when hidden without unmasking when visible again', () => {
    const { documentTarget, onMask, dispose } = setup();
    documentTarget.hidden = true;
    documentTarget.dispatchEvent(new Event('visibilitychange'));
    documentTarget.hidden = false;
    documentTarget.dispatchEvent(new Event('visibilitychange'));
    expect(onMask).toHaveBeenCalledOnce();
    dispose();
  });
  it('masks after five minutes of inactivity', () => {
    const { onMask, dispose } = setup();
    vi.advanceTimersByTime(299999);
    expect(onMask).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onMask).toHaveBeenCalledOnce();
    dispose();
  });
  it.each(['pointerdown', 'keydown'])('restarts the idle timer on %s', type => {
    const { documentTarget, onMask, dispose } = setup();
    vi.advanceTimersByTime(200000);
    documentTarget.dispatchEvent(new Event(type));
    vi.advanceTimersByTime(299999);
    expect(onMask).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onMask).toHaveBeenCalledOnce();
    dispose();
  });
  it('removes timers and listeners when the app unmounts', () => {
    const { windowTarget, documentTarget, onMask, dispose } = setup();
    dispose();
    for (const event of ['blur', 'pagehide', 'pageshow', 'beforeprint']) windowTarget.dispatchEvent(new Event(event));
    documentTarget.hidden = true;
    for (const event of ['visibilitychange', 'pointerdown', 'keydown']) documentTarget.dispatchEvent(new Event(event));
    vi.runAllTimers();
    expect(onMask).not.toHaveBeenCalled();
  });
});

