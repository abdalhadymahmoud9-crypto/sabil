import test from 'node:test';
import assert from 'node:assert/strict';
import { generateWithFailover, PROD, type Chunk, type StartFn } from '../failover.js';

const caps = { initCapMs: 200, firstChunkCapMs: 200, chunkCapMs: 200, deadlineMs: 5000 };

function streamOf(chunks: Chunk[], delayMs = 0): AsyncIterable<Chunk> {
  return {
    async *[Symbol.asyncIterator]() {
      for (const c of chunks) {
        if (delayMs) await new Promise(r => setTimeout(r, delayMs));
        yield c;
      }
    },
  };
}

test('first model answers: text returned, no second attempt', async () => {
  const seen: string[] = [];
  const start: StartFn = async (model) => { seen.push(model); return streamOf([{ text: 'أهلاً ' }, { text: 'بك' }]); };
  const r = await generateWithFailover({ models: ['a', 'b'], start, ...caps });
  assert.equal(r.text, 'أهلاً بك');
  assert.equal(r.model, 'a');
  assert.deepEqual(seen, ['a']);
  assert.equal(r.attempts[0].outcome, 'ok');
});

test('a failing model falls through to the next one and is aborted', async () => {
  const aborted: Record<string, boolean> = {};
  const start: StartFn = async (model, signal) => {
    if (model === 'bad') { signal.addEventListener('abort', () => { aborted.bad = true; }); throw Object.assign(new Error('boom'), { status: 'ERR_500' }); }
    return streamOf([{ text: 'من الموديل التاني' }]);
  };
  const r = await generateWithFailover({ models: ['bad', 'good'], start, ...caps });
  assert.equal(r.text, 'من الموديل التاني');
  assert.equal(r.model, 'good');
  assert.equal(r.attempts[0].outcome, 'ERR_500');
  assert.equal(aborted.bad, true);
});

test('an empty answer counts as a failed attempt, not a result', async () => {
  const start: StartFn = async (model) => streamOf(model === 'quiet' ? [{ text: '   ' }] : [{ text: 'نص' }]);
  const r = await generateWithFailover({ models: ['quiet', 'loud'], start, ...caps });
  assert.equal(r.text, 'نص');
  assert.equal(r.attempts[0].outcome, 'empty');
});

test('a hung model hits the init cap and the next model answers', async () => {
  const t0 = Date.now();
  const start: StartFn = async (model) => {
    if (model === 'hang') return { [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }) } as AsyncIterable<Chunk>;
    return streamOf([{ text: 'بعد المهلة' }]);
  };
  const r = await generateWithFailover({ models: ['hang', 'ok'], start, ...caps });
  assert.equal(r.text, 'بعد المهلة');
  assert.equal(r.attempts[0].outcome, 'CHUNK_TIMEOUT');
  assert.ok(Date.now() - t0 < 3000, 'should not wait for the hung model');
});

test('a stall between chunks is capped too', async () => {
  const start: StartFn = async (model) => {
    if (model === 'stall') return streamOf([{ text: 'أول' }], 0) as AsyncIterable<Chunk>;
    return streamOf([{ text: 'تاني' }]);
  };
  // 'stall' yields once then never again
  const stalling: StartFn = async (model) => model === 'stall'
    ? ({ [Symbol.asyncIterator]: () => { let n = 0; return { next: () => (n++ === 0 ? Promise.resolve({ done: false, value: { text: 'أول' } }) : new Promise(() => {})) }; } } as AsyncIterable<Chunk>)
    : start(model, new AbortController().signal);
  const r = await generateWithFailover({ models: ['stall', 'ok'], start: stalling, ...caps });
  assert.equal(r.text, 'تاني');
  assert.equal(r.attempts[0].outcome, 'CHUNK_TIMEOUT');
});

test('the deadline stops further attempts and returns no text', async () => {
  const seen: string[] = [];
  const start: StartFn = async (model) => { seen.push(model); throw new Error('down'); };
  const r = await generateWithFailover({ models: ['a', 'b', 'c'], start, ...caps, deadlineMs: 0 });
  assert.equal(r.text, null);
  assert.deepEqual(seen, []);
});

test('shouldStop cuts the queue short', async () => {
  const seen: string[] = [];
  const start: StartFn = async (model) => { seen.push(model); throw new Error('down'); };
  const r = await generateWithFailover({ models: ['a', 'b', 'c'], start, ...caps, shouldStop: () => seen.length >= 1 });
  assert.equal(r.text, null);
  assert.deepEqual(seen, ['a']);
});

test('every attempt is reported for diagnostics', async () => {
  const attempts: any[] = [];
  const start: StartFn = async () => { throw new Error('x'); };
  await generateWithFailover({ models: ['a', 'b'], start, ...caps, onAttempt: a => attempts.push(a) });
  assert.equal(attempts.length, 2);
  assert.deepEqual(attempts.map(a => a.model), ['a', 'b']);
});

test('production caps are the documented ones', () => {
  assert.equal(PROD.initCapMs, 6000);
  assert.equal(PROD.firstChunkCapMs, 8000);
  assert.equal(PROD.chunkCapMs, 20000);
  assert.equal(PROD.deadlineMs, 120000);
});
