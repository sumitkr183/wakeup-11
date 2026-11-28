// Run with: npm test
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import {
  clearOutbox,
  dropLastQueued,
  enqueueEvent,
  flushOutbox,
  isInFlight,
  mergeEvents,
  queuedEvents,
  waitForFlush,
} from './score-outbox.ts';
import type { CricketEvent } from './scoring-engine.ts';

// Node has no localStorage: a tiny in-memory one.
const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

const ev = (seq: number, runs = 1, innings: 1 | 2 = 1): CricketEvent => ({ innings, seq, kind: 'ball', payload: { runs } });
const M = 'match-1';

describe('mergeEvents', () => {
  it('adds queued events the server lacks, in order', () => {
    const merged = mergeEvents([ev(1), ev(2)], [ev(3), ev(1, 2, 2)]);
    assert.deepEqual(
      merged.map((e) => `${e.innings}:${e.seq}`),
      ['1:1', '1:2', '1:3', '2:1'],
    );
  });

  it("keeps the server's copy when both have the seq", () => {
    const merged = mergeEvents([ev(1, 4)], [ev(1, 6)]);
    assert.equal(merged.length, 1);
    assert.deepEqual(merged[0].payload, { runs: 4 });
  });
});

describe('outbox', () => {
  beforeEach(() => clearOutbox(M));

  it('persists, drops the last one, and keeps a stable snapshot', () => {
    enqueueEvent(M, ev(1));
    enqueueEvent(M, ev(2));
    const snap = queuedEvents(M);
    assert.equal(queuedEvents(M), snap);
    dropLastQueued(M);
    assert.deepEqual(queuedEvents(M), [ev(1)]);
    assert.ok(store.get('wakeup11.cricketOutbox.' + M));
  });

  it('sends in order and empties on success', async () => {
    enqueueEvent(M, ev(1));
    enqueueEvent(M, ev(2));
    const sent: number[] = [];
    const result = await flushOutbox(M, async (e) => {
      sent.push(e.seq);
      return { error: null };
    });
    assert.deepEqual(sent, [1, 2]);
    assert.deepEqual(result, { status: 'synced' });
    assert.equal(queuedEvents(M).length, 0);
  });

  it('keeps everything when offline', async () => {
    enqueueEvent(M, ev(1));
    enqueueEvent(M, ev(2));
    const result = await flushOutbox(M, async () => ({ error: new Error('Network request failed') }));
    assert.deepEqual(result, { status: 'offline', pending: 2 });
    assert.equal(queuedEvents(M).length, 2);
  });

  it('drops the queue when the server refuses for good', async () => {
    enqueueEvent(M, ev(1));
    enqueueEvent(M, ev(2));
    let calls = 0;
    const result = await flushOutbox(M, async () => {
      calls += 1;
      return calls === 1 ? { error: null } : { error: { message: 'seq_conflict' } };
    });
    assert.equal(result.status, 'rejected');
    assert.equal(result.status === 'rejected' && result.dropped, 1);
    assert.equal(queuedEvents(M).length, 0);
  });

  it('reports the ball being sent, and waitForFlush resolves when the send ends', async () => {
    enqueueEvent(M, ev(1, 4));
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const run = flushOutbox(M, async () => {
      await gate;
      return { error: null };
    });
    assert.equal(isInFlight(M, ev(1, 4)), true);
    assert.equal(isInFlight(M, ev(1, 6)), false, 'same seq, different ball');
    let waited = false;
    const wait = waitForFlush(M).then(() => (waited = true));
    await Promise.resolve();
    assert.equal(waited, false);
    release();
    await run;
    await wait;
    assert.equal(isInFlight(M, ev(1, 4)), false);
    assert.equal(queuedEvents(M).length, 0);
  });

  it('keeps a different ball that took the same seq while the first was sending', async () => {
    enqueueEvent(M, ev(1, 4));
    const run = flushOutbox(M, async (e) => {
      if (e.payload && (e.payload as { runs: number }).runs === 4) {
        // Meanwhile the queue was replaced by a new ball with the same seq.
        clearOutbox(M);
        enqueueEvent(M, ev(1, 6));
        return { error: null };
      }
      return { error: new Error('Network request failed') };
    });
    await run;
    assert.deepEqual(queuedEvents(M), [ev(1, 6)]);
  });
});
