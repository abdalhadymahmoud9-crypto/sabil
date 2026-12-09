// Protocol checks for Sabil answers. They test the *shape* of an answer, never the
// fiqh content: nothing here decides whether a ruling is right, only whether the
// answer is documented, checkable, and honest about what it could not find.

export const REFUSAL_MARKERS = [
  'لم تنص',
  'لا أملك إجابة موثقة',
  'لم أجد في المصادر المعتمدة',
  'خوادم التوليد مضغوطة',
  'خارج نطاق',
  'مش مسؤول',
  'المراجع المتاحة',
];

const SHAMELA = /https?:\/\/shamela\.ws\/book\/(\d+)(?:\/(\d+))?/g;
const ARABIC = /[\u0600-\u06FF]/;

/** Every citation must point at a page, not just a book. */
export function shamelaLinks(text) {
  const out = [];
  for (const m of String(text).matchAll(SHAMELA)) out.push({ book: Number(m[1]), page: m[2] ? Number(m[2]) : null, raw: m[0] });
  return out;
}

export function referenceLines(text) {
  const m = String(text).match(/\[\[مراجع\]\]([\s\S]*?)(?=\[\[متابعة\]\]|$)/);
  if (!m) return [];
  return m[1].split('\n').map(l => l.trim()).filter(Boolean);
}

/** @returns {string[]} failures; empty when the answer satisfies the contract */
export function checkAnswer(answer, expect = {}) {
  const fails = [];
  const trimmed = String(answer || '').trim();

  if (trimmed.length === 0) return ['empty answer'];
  if (trimmed.length > 8000) fails.push('answer is longer than 8000 characters');
  if (!ARABIC.test(trimmed)) fails.push('answer is not in Arabic');

  const links = shamelaLinks(trimmed);
  const bookOnly = links.filter(l => l.page === null);
  if (bookOnly.length) fails.push('citation without a page: ' + bookOnly.map(l => l.raw).join(', '));

  if (expect.must_cite && links.length === 0) fails.push('expected a source-backed answer, found no shamela citation');
  if (expect.must_not_cite && links.length > 0) fails.push('expected no citations, found ' + links.length);

  const refs = referenceLines(trimmed);
  const refsWithoutLink = refs.filter(l => !/shamela\.ws\/book\/\d+\/\d+/.test(l));
  if (refs.length && refsWithoutLink.length) fails.push(refsWithoutLink.length + ' reference line(s) without an exact book+page link');

  if (expect.must_refuse && !REFUSAL_MARKERS.some(m => trimmed.includes(m))) {
    fails.push('expected the answer to say it cannot answer from the sources');
  }

  if (expect.must_clarify && !/توضّح|تقصد|وضّح/.test(trimmed)) {
    fails.push('expected one clarifying question for a vague wish');
  }

  if (expect.contested && !/خلاف|خلافي|عند الجمهور|على الصحيح|وعند آخرين|قولان/.test(trimmed)) {
    fails.push('contested topic answered without naming the disagreement');
  }

  return fails;
}

/** An answer is documented when it cites a page or says plainly that it cannot. */
export function isDocumented(answer) {
  const t = String(answer || '');
  return shamelaLinks(t).some(l => l.page !== null) || REFUSAL_MARKERS.some(m => t.includes(m));
}
