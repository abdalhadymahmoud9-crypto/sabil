#!/usr/bin/env node
// Sabil evaluation harness.
//
//   node eval/run.mjs --url http://localhost:3000        ask the 30 questions against a live server (needs GEMINI_API_KEY)
//   node eval/run.mjs --url ... --record eval/baseline.json   same, and save the answers
//   node eval/run.mjs --from eval/baseline.json          re-check recorded answers (no key, no network)
//   node eval/run.mjs --selftest                         prove the checks catch bad answers (CI)
//
// It never judges the fiqh of an answer. It judges the contract: cited or refused,
// every citation has a page, vague questions get a question back, contested
// questions name the disagreement.

import { readFileSync } from 'node:fs';
import { checkAnswer, isDocumented } from './checks.mjs';

const args = process.argv.slice(2);
const arg = (name, fallback = null) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const has = (name) => args.includes(name);

const questions = readFileSync(new URL('./questions.jsonl', import.meta.url), 'utf8')
  .split('\n').map(l => l.trim()).filter(Boolean).map(l => JSON.parse(l));

async function askLive(url, question) {
  const res = await fetch(url.replace(/\/$/, '') + '/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: question }], style: 'detailed', madhhab: 'none' }),
  });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const raw = await res.text();
  let text = '';
  for (const line of raw.split('\n')) {
    if (!line.startsWith('data: ')) continue;
    const payload = line.slice(6).trim();
    if (payload === '[DONE]') break;
    try {
      const j = JSON.parse(payload);
      if (j.text) text += j.text;
      if (j.error) throw new Error(j.error);
    } catch (e) {
      if (e instanceof SyntaxError) continue;
      throw e;
    }
  }
  return text;
}

function report(rows) {
  let failed = 0;
  for (const r of rows) {
    const ok = r.fails.length === 0;
    if (!ok) failed++;
    const docs = r.answer ? (isDocumented(r.answer) ? 'documented' : 'UNDOCUMENTED') : 'no answer';
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${r.id.padEnd(7)} ${r.category.padEnd(12)} ${docs}${ok ? '' : '  <- ' + r.fails.join('; ')}`);
  }
  const total = rows.length;
  console.log(`\n${total - failed}/${total} passed`);
  return failed;
}

async function selftest() {
  const fixtures = JSON.parse(readFileSync(new URL('./fixtures.json', import.meta.url), 'utf8'));
  let bad = 0;
  for (const f of fixtures) {
    const fails = checkAnswer(f.answer, f.expect || {});
    const ok = f.shouldPass ? fails.length === 0 : fails.length > 0;
    if (!ok) bad++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${f.name}${ok ? '' : '  <- ' + (fails.join('; ') || 'check did not fire')}`);
  }
  console.log(`\n${fixtures.length - bad}/${fixtures.length} harness self-tests passed`);
  return bad;
}

const from = arg('--from');
const url = arg('--url');
const record = arg('--record');

if (has('--selftest')) {
  process.exit((await selftest()) === 0 ? 0 : 1);
}

if (from) {
  const recorded = JSON.parse(readFileSync(from, 'utf8'));
  const rows = questions.map(q => {
    const answer = recorded[q.id]?.answer ?? '';
    return { id: q.id, category: q.category, answer, fails: answer ? checkAnswer(answer, q.expect) : ['no recorded answer'] };
  });
  process.exit(report(rows) === 0 ? 0 : 1);
}

if (url) {
  const rows = [];
  const saved = {};
  for (const q of questions) {
    let answer = '';
    let fails = [];
    try {
      answer = await askLive(url, q.question);
      fails = checkAnswer(answer, q.expect);
    } catch (e) {
      fails = ['request failed: ' + e.message];
    }
    saved[q.id] = { question: q.question, category: q.category, answer, fails };
    rows.push({ id: q.id, category: q.category, answer, fails });
  }
  if (record) {
    const { writeFileSync } = await import('node:fs');
    writeFileSync(record, JSON.stringify(saved, null, 2));
    console.log('recorded answers to ' + record);
  }
  process.exit(report(rows) === 0 ? 0 : 1);
}

console.log('usage: node eval/run.mjs (--url URL [--record FILE] | --from FILE | --selftest)');
process.exit(2);
