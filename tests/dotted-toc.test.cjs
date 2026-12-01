const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const pages = require('./fixtures/supplementary-2026-pages.json');

function parser() {
  const ctx = { window: {}, console: { log() {}, warn() {} },
    document: { getElementById: () => null },
    fetch: () => { throw new Error('Dotted TOCs must not call AI'); } };
  vm.createContext(ctx);
  const source = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
  vm.runInContext(source.slice(0, source.indexOf('function renderQuestionList')), ctx);
  return ctx;
}

test('reads budget explanation overview and department TOCs in an excerpt', async () => {
  const ctx = parser();
  const input = [
    ['Ⅰ 세입예산 5 Ⅱ 세출예산 79 가 . 본청 81 1) 공보관 83 CONTENTS 목 차'],
    ['Ⅱ 세출예산 79 나 . 직속기관 1021 CONTENTS 목 차'],
    ['Ⅰ 세입예산'],
    ['목 차 □ 보통교부금 ··· 9', 7],
    ['보통교부금', 9],
    ['Ⅱ 세출예산'],
    ['가 . 본 청'],
    ['공보관'],
    ['목 차 □ 교육공보활동지원 ··· 86 □ 교육소통활동지원 ··· 89', 85],
    ['교육공보활동지원', 86],
    ['사업 내역', 87]
  ];
  ctx.extractAllPagesText = async () => input.map(([text, printedPage], i) => ({ text, printedPage, pageNum: i + 1 }));
  vm.runInContext("geminiApiKey = 'verification-key'", ctx);
  await ctx.parseUploadedPdf({ numPages: input.length }, 'budget.pdf', true);
  assert.equal(vm.runInContext('currentDocumentType', ctx), 'receipt');
  const rows = Array.from(vm.runInContext('currentItems', ctx));
  assert.deepEqual(Array.from(vm.runInContext('tocPages', ctx)), [1, 2, 4, 9]);
  assert.deepEqual(rows.map(row => row.title), ['세입예산', '보통교부금', '세출예산', '본청', '공보관', '교육공보활동지원']);
  assert.deepEqual(rows.map(row => row.startPdfPage), [3, 5, 6, 7, 8, 10]);
  assert.deepEqual(rows.map(row => row.endPdfPage), [3, 5, 6, 7, 8, 11]);
  assert.deepEqual(rows.map(ctx.sidebarButtonLabel), [5, 9, 79, 81, 83, 86]);
  vm.runInContext("currentDepartment = '공보관'", ctx);
  assert.deepEqual(Array.from(ctx.getSidebarItems(), row => row.id), [83, 86]);
});

test('splits the supplementary budget PDF by leader-dot TOC pages, with or without an AI key', async () => {
  for (const key of ['', 'verification-key']) {
    const ctx = parser();
    vm.runInContext(`geminiApiKey = ${JSON.stringify(key)}`, ctx);
    // Replay PDF.js text order and misplaced footer coordinates from the real PDF.
    const doc = { numPages: pages.length, getPage: async p => ({
      getViewport: () => ({ width: 595, height: 842 }),
      getTextContent: async () => ({ items: [{ str: pages[p - 1].text, transform: [1, 0, 0, 1, 100, 238] }] })
    }) };
    await ctx.parseUploadedPdf(doc, 'supplementary.pdf', true);
    assert.equal(vm.runInContext('currentDocumentType', ctx), 'questions');
    const rows = vm.runInContext('currentItems', ctx);
    assert.deepEqual(Array.from(vm.runInContext('tocPages', ctx)), [3]);
    assert.deepEqual(Array.from(rows, r => r.startPdfPage), [4, 5, 6, 9, 11, 12, 14, 15]);
    assert.deepEqual(Array.from(rows, r => r.endPdfPage), [4, 5, 8, 10, 11, 13, 14, 15]);
    assert.deepEqual(Array.from(rows, r => r.docPage), ['1', '2', '3~5', '6~7', '8', '9~10', '11', '12']);
    assert.deepEqual(Array.from(rows, r => r.category.replace(/\s/g, '')),
      ['특수학급신증설', '특수학급신증설', '제천산업고,동성고', '제천산업고,동성고', '통학버스', '조직관리팀', '조직관리팀', '조직관리팀']);
    rows.forEach((row, i) => {
      assert.equal(row.id, i + 1);
      assert.equal(row.team, i < 5 ? '학생배치팀' : '조직관리팀');
      assert.doesNotMatch(row.title, /[·.…]{3,}|◈|□/);
      assert.equal(row.settle + row.explain + row.attach + row.opinion, '');
    });
    assert.match(rows[2].title, /^제천산업고/);
    assert.equal(rows[2].pageCount, 3); // Includes both reference pages.
    assert.match(rows[5].title, /^교육문화복합시설/);
  }
});

test('carries headings over TOC pages and accepts titles without question marks', () => {
  const ctx = parser();
  const input = [
    { pageNum: 1, text: '목차 ◈ 학생배치팀 □ 통학버스 1. 첫 사업 현황 ··· 1' },
    { pageNum: 2, text: '목차 2. 2026년 사업 계획 ... 3 ◈ 조직관리팀 3. 다음 사업 계획 …… 5' }
  ];
  const rows = ctx.parseQuestionsHeuristic(input, { tocPages: [1, 2] });
  assert.deepEqual(Array.from(rows, r => r.category), ['통학버스', '통학버스', '조직관리팀']);
  assert.deepEqual(Array.from(rows, r => r.title), ['첫 사업 현황', '2026년 사업 계획', '다음 사업 계획']);
  assert.deepEqual(Array.from(rows, r => r.docPage), ['1', '3', '5']);
});

test('preserves headings when teams restart dotted TOC numbers and a row has no leader', async () => {
  const ctx = parser();
  vm.runInContext('geminiApiKey = "key"', ctx);
  ctx.extractAllPagesText = async () => [
    { pageNum: 1, text: '목차 ◈ 학생배치팀 □ 특수학급신증설 1. 증설 지원 사유는? ··· 1 □ 적정규모학교 2. 소규모학교 혁신 사업의 목적과 주요 내용은? ··· 3' },
    { pageNum: 2, text: '◈ 조직관리팀 1. 조직개편 예산 편성 사유는? ··· 5 ◈ 적정규모학교육성기금 1. 교특회계전출금 편성 사유는? 7 2. 기금 운용 계획은? ··· 8' }
  ];
  const input = await ctx.extractAllPagesText();
  const rows = ctx.parseDottedToc(input, ctx.analyzeDocumentStructure(input));
  assert.deepEqual(Array.from(rows, row => row.docPage), ['1', '3', '5', '7', '8']);
  let requests = 0;
  ctx.fetch = async () => { requests++; throw new Error('Unexpected Gemini request'); };
  await ctx.parseUploadedPdf({ numPages: 2 }, 'budget.pdf');
  const items = Array.from(vm.runInContext('currentItems', ctx));
  assert.deepEqual(items.map(item => item.id), [1, 2, 3, 4, 5]);
  assert.deepEqual(items.map(ctx.sidebarButtonLabel), [1, 2, 1, 1, 2]);
  assert.deepEqual(items.map(item => item.category), [
    '특수학급신증설', '적정규모학교', '조직관리팀', '적정규모학교육성기금', '적정규모학교육성기금'
  ]);
  assert.equal(items[1].title, '소규모학교 혁신 사업의 목적과 주요 내용은?');
  assert.equal(items[3].title, '교특회계전출금 편성 사유는?');
  vm.runInContext("currentListOrder = 'number'", ctx);
  const sorted = Array.from(ctx.getSidebarItems());
  assert.deepEqual(sorted.map(ctx.sidebarButtonLabel), [1, 1, 1, 2, 2]);
  assert.deepEqual(sorted.map(item => item.id), [1, 3, 4, 2, 5]);
  assert.equal(requests, 0);
});

test('leaves existing table layouts and incomplete leader rows to existing parsers', () => {
  const ctx = parser();
  for (const text of [
    '순 질의 목록 페이지 비고 1 설립 계획은? 2',
    '번호 예상질의·답변 담당자 1 설립 계획은? 김남희',
    '목차 ◈ 학생배치팀 1. 첫 질문은? ··· 1 2. 누락된 쪽수 ···',
    '목차 ◈ 학생배치팀 1. 첫 질문은? ··· 1 3. 누락된 번호 ··· 3'
  ]) {
    assert.equal(ctx.parseDottedToc([{ pageNum: 1, text }], { tocPages: [1] }).length, 0);
  }
});

test('tries four-column TOCs before Gemini and preserves the minimum row count', async () => {
  for (const [key, success, count, expected, expectedRequests] of [
    ['key', true, 5, '표', 0], ['key', true, 4, 'AI', 1], ['key', false, 4, '1쪽 내용', 3],
    ['', false, 5, '표', 0], ['', false, 4, '1쪽 내용', 0]
  ]) {
    const ctx = parser();
    vm.runInContext('geminiApiKey = ' + JSON.stringify(key), ctx);
    ctx.extractAllPagesText = async () => [{pageNum:1, text:'순 질의 목록 페이지'}];
    ctx.parseTableToc = () => Array.from({length:count}, (_, i) => ({id:i + 1, title:'표'}));
    let requests = 0;
    ctx.fetch = async () => {
      requests++;
      return {ok:success, json:async () => ({candidates:[{content:{parts:[{text:'[{"title":"AI"}]'}]}}]})};
    };
    await ctx.parseUploadedPdf({numPages:1}, 'table.pdf');
    assert.equal(vm.runInContext('currentItems[0].title', ctx), expected);
    assert.equal(requests, expectedRequests);
  }
});

test('asks Gemini only for the numbered gap in a four-column TOC and keeps local rows', async () => {
  const ctx = parser();
  vm.runInContext('geminiApiKey = "key"', ctx);
  ctx.extractAllPagesText = async () => [
    {pageNum:1, text:'순 질의 목록 페이지 비고 1 첫 질문은? 1 2 두 번째 질문은? 2 3 빠진 항목은? — 4 네 번째 질문은? 4 5 다섯째 질문은? 5 6 마지막 질문은? 6'},
    {pageNum:2, text:'본문 자료'}
  ];
  const prompts = [];
  ctx.fetch = async (url, options) => {
    prompts.push(JSON.parse(options.body).contents[0].parts[0].text);
    const text = JSON.stringify([
      {id:2, title:'바뀐 제목'}, {id:3, title:'원문에 없는 제목'}, {id:3, title:'빠진 항목은?'}
    ]);
    return {ok:true, json:async () => ({candidates:[{content:{parts:[{text}]}}]})};
  };
  await ctx.parseUploadedPdf({numPages:2}, 'partial-table.pdf');
  const rows = Array.from(vm.runInContext('currentItems', ctx));
  assert.deepEqual(rows.map(row => row.id), [1, 2, 3, 4, 5, 6]);
  assert.equal(rows[1].title, '두 번째 질문은?');
  assert.equal(rows[2].title, '빠진 항목은?');
  assert.equal(prompts.length, 1);
  assert.match(prompts[0], /대상 번호는 3입니다/);
  assert.doesNotMatch(prompts[0], /본문 자료/);
});

test('keeps a general TOC parsed locally even if a body title is missing', async () => {
  const ctx = parser();
  vm.runInContext('geminiApiKey = "key"', ctx);
  ctx.extractAllPagesText = async () => [
    {pageNum:1, text:'목차\n학교 증축 계획은?\n통학 노선 계획은?'},
    {pageNum:2, text:'【1】 학교 증축 계획은? 【답변】'}
  ];
  let requests = 0;
  ctx.fetch = async () => { requests++; throw new Error('Unexpected Gemini request'); };
  await ctx.parseUploadedPdf({numPages:2}, 'general.pdf');
  const rows = Array.from(vm.runInContext('currentItems', ctx));
  assert.deepEqual(rows.map(row => row.title), ['학교 증축 계획은?', '통학 노선 계획은?']);
  assert.equal(requests, 0);
});

test('invalid grouped layout propagates to the upload loader and keeps the document unready', async () => {
  const ctx = parser();
  const source = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
  vm.runInContext(source.slice(source.indexOf('async function loadPdfBufferNow'), source.indexOf('function processPdfFile')), ctx);
  ctx.pdfjsLib = {getDocument: () => ({promise:Promise.resolve({numPages:1})})};
  ctx.extractAllPagesText = async () => [{pageNum:1, text:'구분 순 제목 구분 쪽수'}];
  ctx.analyzeDocumentStructure = () => ({tocPages:[1]});
  ctx.console.error = () => {};
  const messages = [];
  ctx.alert = message => messages.push(message);
  assert.equal(await ctx.loadPdfBufferNow(new ArrayBuffer(1), 'invalid.pdf'), false);
  assert.match(messages[0], /목차 표의 위치 정보를 읽지 못했습니다/);
  assert.equal(vm.runInContext('meetingDocument.ready', ctx), false);
});

test('numbered contents with empty page cells display only their own question titles', async () => {
  const ctx = parser();
  ctx.extractAllPagesText = async () => [{pageNum:1, text:'목차 ◈ 학생배치팀 □ 연도별 1. 2024년 집행 현황은? ··· 2. 두 번째 사업의 규모는? ··· 3. 다음 사업의 계획은? ··· 2'}];
  ctx.analyzeDocumentStructure = () => ({tocPages:[1]});
  await ctx.parseUploadedPdf({numPages:2}, 'numbered.pdf');
  assert.deepEqual(Array.from(vm.runInContext('currentItems', ctx), row => row.title),
    ['2024년 집행 현황은?', '두 번째 사업의 규모는?', '다음 사업의 계획은?']);
  assert.match(vm.runInContext('currentTocReview.issues[0]', ctx), /원본의 분류와 문항 순번/);
});
