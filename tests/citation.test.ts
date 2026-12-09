import test from 'node:test';
import assert from 'node:assert/strict';

process.env.VERCEL = '1'; // importing the app must not start a listener
const S = await import('../server.js');

type Src = { book_id: number; page_id: number; text: string; citationMarkdown: string };

const ZAD: Src = {
  book_id: 9766,
  page_id: 42,
  text: 'وشروط الصلاة تسعة: الإسلام، والعقل، والتمييز، ورفع الحدث، وإزالة النجس، وستر العورة، ودخول الوقت، واستقبال القبلة، والنية.',
  citationMarkdown: '[زاد المستقنع (المكتبة الشاملة) - ج1 ص42](https://shamela.ws/book/9766/42)',
};
const BUKHARI: Src = {
  book_id: 735,
  page_id: 1,
  text: 'حدثنا الحميدي عبد الله بن الزبير قال حدثنا سفيان قال حدثنا يحيى بن سعيد الأنصاري قال أخبرني محمد بن إبراهيم التيمي أنه سمع علقمة بن وقاص الليثي يقول سمعت عمر بن الخطاب رضي الله عنه على المنبر قال سمعت رسول الله صلى الله عليه وسلم يقول إنما الأعمال بالنيات.',
  citationMarkdown: '[صحيح البخاري (المكتبة الشاملة) - ج1 ص1](https://shamela.ws/book/735/1)',
};
const SOURCES = [ZAD, BUKHARI];

test('normalizeArabic folds hamza, ta marbuta, alef maqsura and drops diacritics', () => {
  assert.equal(S.normalizeArabic('إِنَّ الصَّلَاةَ'), 'ان الصلاه');
  assert.equal(S.normalizeArabic('إلى هدى'), 'الي هدي');
  assert.equal(S.normalizeArabic('  أَحْمَدُ  '), 'احمد');
});

test('a reference card backed by a retrieved passage, with its exact link, is kept', () => {
  const answer = [
    'الصلاة لها شروط معلومة في كتب الفقه.',
    '',
    '[[مراجع]]',
    '- المتن: زاد المستقنع | النص: وشروط الصلاة تسعة: الإسلام، والعقل، والتمييز | الموضع: كتاب الصلاة - https://shamela.ws/book/9766/42',
  ].join('\n');
  const r = S.validateAnswerCitations(answer, SOURCES);
  assert.equal(r.droppedCards, 0);
  assert.equal(r.verifiedUnits, 1);
  assert.equal(r.hadCitations, true);
  assert.ok(r.text.includes('زاد المستقنع'));
});

test('a card with no shamela link is dropped: a citation must be checkable', () => {
  const answer = '[[مراجع]]\n- المتن: زاد المستقنع | النص: وشروط الصلاة تسعة: الإسلام، والعقل، والتمييز | الموضع: كتاب الصلاة';
  const r = S.validateAnswerCitations(answer, SOURCES);
  assert.equal(r.droppedCards, 1);
  assert.equal(r.verifiedUnits, 0);
  assert.equal(r.text.includes('[[مراجع]]'), false, 'empty references section is removed entirely');
});

test('a card pointing at the right book but the wrong page is dropped', () => {
  const answer = '[[مراجع]]\n- المتن: زاد المستقنع | النص: وشروط الصلاة تسعة: الإسلام، والعقل، والتمييز | الموضع: https://shamela.ws/book/9766/43';
  const r = S.validateAnswerCitations(answer, SOURCES);
  assert.equal(r.droppedCards, 1);
  assert.equal(r.verifiedUnits, 0);
});

test('a card whose quoted text is not in the retrieved passage is dropped (paraphrase is not a quote)', () => {
  const answer = '[[مراجع]]\n- المتن: زاد المستقنع | النص: وشروط الصلاة عشرة أركان معلومة عند الفقهاء | الموضع: https://shamela.ws/book/9766/42';
  const r = S.validateAnswerCitations(answer, SOURCES);
  assert.equal(r.droppedCards, 1);
});

test('a card naming a book that was never retrieved is dropped', () => {
  const answer = '[[مراجع]]\n- المتن: صحيح مسلم | النص: وشروط الصلاة تسعة: الإسلام، والعقل، والتمييز | الموضع: https://shamela.ws/book/9766/42';
  const r = S.validateAnswerCitations(answer, SOURCES);
  assert.equal(r.droppedCards, 1);
});

test('inline shamela links survive only when they point at a retrieved page', () => {
  const kept = S.validateAnswerCitations('انظر [زاد المستقنع](https://shamela.ws/book/9766/42) في شروط الصلاة.', SOURCES);
  assert.ok(kept.text.includes('https://shamela.ws/book/9766/42'));
  assert.equal(kept.droppedLinks, 0);

  const dropped = S.validateAnswerCitations('انظر [زاد المستقنع](https://shamela.ws/book/9766/999) في شروط الصلاة.', SOURCES);
  assert.equal(dropped.droppedLinks, 1);
  assert.equal(dropped.text.includes('shamela.ws'), false);
  assert.ok(dropped.text.includes('زاد المستقنع'), 'the label stays, the unverifiable link does not');
});

test('an unverified quotation in the model prose is removed, a verified one is kept', () => {
  const good = 'قال: «وشروط الصلاة تسعة: الإسلام، والعقل، والتمييز».';
  const r1 = S.validateAnswerCitations(good, SOURCES);
  assert.equal(r1.removedSpans, 0);
  assert.ok(r1.text.includes('وشروط الصلاة تسعة'));

  const bad = 'قال: «لا تصح الصلاة إلا بطهور معتبر عند الفقهاء جميعا».';
  const r2 = S.validateAnswerCitations(bad, SOURCES);
  assert.equal(r2.removedSpans, 1);
  assert.ok(r2.text.includes('(حُذف مقطع لم يتحقق من مصدره)'));
  assert.equal(r2.text.includes('إلا بطهور معتبر'), false);
});

test('an ayah in brackets that is not in the retrieved text is removed too', () => {
  const r = S.validateAnswerCitations('قال تعالى: ﴿إِنَّ الصَّلَاةَ كَانَتْ عَلَى الْمُؤْمِنِينَ كِتَابًا مَوْقُوتًا﴾ في سورة النساء.', SOURCES);
  assert.equal(r.removedSpans, 1);
  assert.equal(r.text.includes('كتابا موقوتا'), false);
});

test('short quoted words are left alone: the check is for load-bearing spans', () => {
  const r = S.validateAnswerCitations('هذا يسمى «النية» عندهم.', SOURCES);
  assert.equal(r.removedSpans, 0);
  assert.equal(r.hadCitations, false);
});

test('quotes inside the references block are not re-checked twice', () => {
  const answer = 'الجواب مختصر.\n\n[[مراجع]]\n- المتن: صحيح البخاري | النص: إنما الأعمال بالنيات | الموضع: https://shamela.ws/book/735/1';
  const r = S.validateAnswerCitations(answer, SOURCES);
  assert.equal(r.removedSpans, 0);
  assert.equal(r.verifiedUnits, 1);
  assert.ok(r.text.includes('[[مراجع]]'));
});

test('consensus claims in the model prose get an explicit qualifier', () => {
  const r = S.qualifyConsensusClaims('أجمع أهل العلم على أن الصلاة واجبة.\nوهذا معلوم.');
  assert.equal(r.qualified, 1);
  assert.ok(r.text.includes('لم يُتحقق من نصّ المصدر'));
});

test('quoted consensus claims and reference lines are not annotated', () => {
  const quoted = S.qualifyConsensusClaims('نقل صاحب الكتاب قول من قال: «أجمع أهل العلم» فقط.');
  assert.equal(quoted.qualified, 0);
  const refs = S.qualifyConsensusClaims('[[مراجع]]\n- المتن: كذا | النص: أجمع أهل العلم | الموضع: https://shamela.ws/book/1/2');
  assert.equal(refs.qualified, 0);
});

test('attribution to a book that was not retrieved is stripped', () => {
  const r = S.stripUnsupportedAttributions('الحكم كذا (كما في صحيح مسلم) وهو معروف.', SOURCES);
  assert.equal(r.removed, 1);
  assert.equal(r.text.includes('صحيح مسلم'), false);
});

test('attribution to a retrieved book is left as it is', () => {
  const r = S.stripUnsupportedAttributions('الحكم كذا (كما في زاد المستقنع).', SOURCES);
  assert.equal(r.removed, 0);
  assert.ok(r.text.includes('زاد المستقنع'));
});

test('contested topics are detected deterministically', () => {
  assert.equal(S.isContestedTopic('ما حكم الزواج من امرأة لا تصلي؟'), true);
  assert.equal(S.isContestedTopic('حكم تارك الصلاة'), true);
  assert.equal(S.isContestedTopic('ما حكم صلاة المسافر؟'), false);
});

test('excerpt mode refuses to answer when no retrieved passage matches the topic', () => {
  const out = S.buildExcerptMode([{ ...ZAD, text: 'باب في البيوع: البيع بشرط الخيار جائز.' }], ['زواج'], 'ما حكم الزواج من امرأة لا تصلي؟');
  assert.ok(out.includes('لن أصوغ فيها حكماً بكلامي'));
  assert.ok(out.includes('لم أجد في المصادر المعتمدة نصاً مطابقاً'));
});

test('excerpt mode shows the source text verbatim with its citation when the passage fits the topic', () => {
  const src = { ...ZAD, text: 'ومن تزوج امرأة لا تصلي فالنكاح صحيح مع الإثم، قاله جماعة من أهل العلم.' };
  const out = S.buildExcerptMode([src], ['زواج', 'صلاه'], 'ما حكم الزواج من امرأة لا تصلي؟');
  assert.ok(out.includes('shamela.ws/book/9766/42'));
  assert.ok(out.includes('فالنكاح صحيح'));
  assert.ok(out.includes('وليست إجابة مُركّبة'));
});

test('excerpt mode fails closed when the question matches no known topic group', () => {
  const src = { ...ZAD, text: 'ومن تزوج امرأة لا تصلي فالنكاح صحيح مع الإثم.' };
  const out = S.buildExcerptMode([src], ['صلاه'], 'ما حكم من صلى إلى غير القبلة ناسياً؟');
  assert.ok(out.includes('لم أجد في المصادر المعتمدة نصاً مطابقاً'));
});

test('extractive fallback never presents a passage as an answer', () => {
  const out = S.buildExtractiveFallback([ZAD], ['صلاه']);
  assert.ok(out.startsWith('لا أملك إجابة موثقة'));
  assert.ok(out.includes('شروط الصلاة تسعة'));
  assert.ok(out.includes('https://shamela.ws/book/9766/42'));
});

test('outage fallback says the model is down and shows only verbatim passages', () => {
  const out = S.buildOutageFallback([ZAD], ['صلاه']);
  assert.ok(out.startsWith('خوادم التوليد مضغوطة'));
  assert.ok(out.includes('شروط الصلاة تسعة'));
});

test('windowAround keeps a short passage whole and centres a long one on the keyword', () => {
  assert.equal(S.windowAround('نص قصير', ['نص']), 'نص قصير');
  const long = 'مقدمة '.repeat(200) + 'وشرط استقبال القبلة معتبر في الصلاة ' + 'خاتمة '.repeat(200);
  const w = S.windowAround(long, ['القبله']);
  assert.ok(w.length <= 520);
  assert.ok(w.includes('استقبال القبلة'));
});

test('relevance filters: loose keeps one stem, strict needs two', () => {
  const other = { ...BUKHARI, text: 'باب في البيوع والمعاملات المالية.' };
  assert.equal(S.filterRelevant([ZAD, other], ['صلاه']).length, 1);
  assert.equal(S.strongRelevant([ZAD, other], ['صلاه']).length, 1);
  assert.equal(S.filterRelevant([ZAD, other], ['صلاة', 'زكاة']).length, 1);
  assert.equal(S.filterRelevant([ZAD, other], []).length, 2, 'no keywords means no filtering');
});

test('Egyptian dialect is expanded to fiqh terms', () => {
  const r = S.dialectExpand('عايز اتجوز');
  assert.equal(r.hit, true);
  assert.ok(r.keywords.includes('زواج'));
  assert.ok(r.keywords.includes('نكاح'));
  assert.equal(S.dialectExpand('ما حكم الصلاة').hit, false);
});

test('off-topic questions are gated out, religious ones are not', () => {
  assert.equal(S.isOutOfScopeQuestion('اكتب لي كود بايثون للفرز', ''), true);
  assert.equal(S.isOutOfScopeQuestion('مين كسب ماتش الاهلي', ''), true);
  assert.equal(S.isOutOfScopeQuestion('ما حكم صلاة المسافر', ''), false);
  assert.equal(S.isOutOfScopeQuestion('ينفع اصلي قاعد', ''), false, 'dialect prayer question is in scope');
  assert.equal(S.isOutOfScopeQuestion('هصلي الجمعة في البيت', ''), false);
});

test('a vague personal wish gets one clarifying question, not a pile of rulings', () => {
  const r = S.vagueWishClarification('عاوز اتجوز', 1);
  assert.ok(r && r.includes('شروط عقد الزواج'));
  assert.equal(S.vagueWishClarification('عاوز اتجوز', 2), null, 'only on the first turn');
  assert.equal(S.vagueWishClarification('ما حكم الصلاة', 1), null);
  assert.equal(S.vagueWishClarification('عايز اتوب', 1)?.includes('ممكن توضّح'), true);
});
