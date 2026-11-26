const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
function parser() {
  const ctx = { window: {}, console: { log() {}, warn() {} } };
  vm.createContext(ctx);
  vm.runInContext(source.slice(0, source.indexOf('// 3. AI-BASED PARSER')), ctx);
  return ctx;
}

// Text order and spacing from the 20261026 PDF's three-column TOC.
const titles = [
  '( 가칭 ) 내곡 4 초 설립 사유 및 계획은 ?',
  '( 가칭 ) 내곡 4 초 재원 확보 계획은 ?',
  '( 가칭 ) 내곡 4 초 기부채납 용지 취득금액 산출은 ?',
  '( 가칭 ) 내곡 4 초 신설전 임시배치계획은 ?',
  '현재 석성초 통학구역 학생들 통학구역은 ?',
  '투자심사 승인 여부는 ?',
  '( 중기 ) ( 가칭 ) 송절초 설립 사유 및 계획은 ?',
  '( 중기 ) ( 가칭 ) 송산초 설립 사유 및 계획은 ?',
  '( 중기 ) ( 가칭 ) 복대유 설립 사유 및 계획은 ?',
  '( 중기 ) ( 가칭 ) 중부권 공립 특수학교 신설 제출 사유는 ?'
];
const officers = [...Array(8).fill('김남희'), '강은해', '구영모'];
const toc = '예상질의 ․ 답변 목록 번호 예 상 질 의 · 답 변 담당자 ' +
  titles.map((title, i) => `${i + 1} ${title} ${officers[i]}`).join(' ');

test('extracts titles and officers without inventing page numbers', () => {
  const ctx = parser();
  const pages = [{ pageNum: 1, text: '표지' }, { pageNum: 2, text: toc }];
  const rows = ctx.parseQuestionsHeuristic(pages, ctx.analyzeDocumentStructure(pages));
  assert.equal(rows.length, 10);
  rows.forEach((row, i) => {
    assert.equal(row.id, i + 1);
    assert.equal(row.title, titles[i]);
    assert.equal(row.officer, officers[i]);
    assert.equal(row.docPage, '');
    assert.equal(row.startPdfPage, null);
  });
});

test('maps first question including continuation and matches 중기 body headings', () => {
  const ctx = parser();
  const starts = [3, 5, 6, 7, 8, 9, 10, 11, 12, 13];
  const pages = Array.from({ length: 14 }, (_, i) => ({ pageNum: i + 1, text: '※ 향후 추진 일정 및 학생배치계획 자료' }));
  pages[0].text = '공유재산심의회 예상질의';
  pages[1].text = toc;
  starts.forEach((p, i) => {
    const title = i === 1 ? '재원 확보 계획은?' : titles[i].replace('( 중기 ) ', '');
    pages[p - 1].text = `질의요지 ${title} 답변내용 ○ 학교 설립 사업을 추진함`;
  });
  vm.runInContext('pdfToPrintedMap = Object.fromEntries(Array.from({length:12}, (_,i)=>[i+3,i+2]))', ctx);
  const { rows } = ctx.locateQuestionsByContent(ctx.parseOfficerToc(pages, { tocPages: [2] }), { numPages: 14 }, pages, [2]);
  rows.forEach((row, i) => assert.equal(row.startPdfPage, starts[i]));
  assert.equal(rows[0].endPdfPage, 4);
  assert.equal(rows[0].docPage, '2~3');
  assert.equal(rows[9].endPdfPage, 14);
});

test('leaves other layouts and incomplete officer tables to existing parsers', () => {
  const ctx = parser();
  for (const text of ['순 질의 목록 페이지 비고 1 설립 계획은? 2', toc + ' 알 수 없는 행']) {
    assert.equal(ctx.parseOfficerToc([{ pageNum: 1, text }], { tocPages: [1] }).length, 0);
  }
});

test('parses all 47 audit rows with multiple or missing question marks and original numbering', () => {
  const ctx = parser();
  const tocPages = require('./fixtures/audit-2026-toc.json');
  const starts = [4,7,10,12,14,17,19,20,22,25,27,29,30,32,34,39,41,50,51,52,54,55,57,58,60,62,65,66,67,71,74,76,83,85,87,88,91,92,93,102,103,106,107,109,111,116,118];
  vm.runInContext('pdfToPrintedMap = Object.fromEntries(Array.from({length:120}, (_,i)=>[i+1,i+1]))', ctx);
  const rows = ctx.parseQuestionsHeuristic(tocPages, ctx.analyzeDocumentStructure(tocPages));
  assert.equal(rows.length, 47);
  const pages = Array.from({ length: 120 }, (_, i) => tocPages[i] || { pageNum: i + 1, text: '본문 자료' });
  const { rows: located } = ctx.locateQuestionsByContent(rows, {numPages:120}, pages, [1,2,3]);
  located.forEach((row, i) => {
    assert.equal(row.id, i + 1);
    assert.equal(row.startPdfPage, starts[i]);
    assert.equal(row.endPdfPage, i < 46 ? starts[i + 1] - 1 : 120);
  });
  assert.match(located[5].title, /^2028/);
  assert.match(located[8].title, /^9 월/);
  assert.match(located[17].title, /^2025\. 12/);
  assert.equal((located[24].title.match(/\?/g) || []).length, 2);
  assert.match(located[31].title, /관련$/);
  assert.match(located[32].title, /^1 년간/);
  assert.match(located[34].title, /^위촉위원의/);
  assert.equal(located[0].officer, '박진희 의원');
  assert.equal(located[0].category, '서면질의');
  assert.equal(located[32].team, '조직관리팀');
});

test('recovers a leading printed footer when PDF coordinates are misplaced', async () => {
  const ctx = parser();
  const page = {
    getViewport: () => ({height:840}),
    getTextContent: async () => ({items: ['-', '25', '-', '본문'].map(str => ({str, transform:[1,0,0,1,200,238]}))})
  };
  const pages = await ctx.extractAllPagesText({numPages:1, getPage:async () => page});
  assert.equal(pages[0].printedPage, 25);
});

test('honors printed page numbers when body text has no matching title', () => {
  const ctx = parser();
  vm.runInContext('pdfToPrintedMap = {2:16,3:17}', ctx);
  const pages = ['목차', '본문 일반 내용 '.repeat(8), '본문 상세 내용 '.repeat(8)].map(text => ({text}));
  const { rows: [row], review } = ctx.locateQuestionsByContent([{id:1, title:'학교 배치 계획', docPage:'17'}], {numPages:3}, pages, [1]);
  assert.deepEqual([row.startPdfPage, row.endPdfPage, row.docPage, row.pageCount], [3,3,'17',1]);
  assert.match(review.issues[0], /인쇄 쪽수로 연결/);
});

test('repairs repeated and stale TOC pages only for unique body headings', () => {
  const ctx = parser();
  vm.runInContext('pdfToPrintedMap = {2:1,3:2,4:3,5:4}', ctx);
  const a = '학교 급식 지원 계획은?', b = '교실 증축 사업 현황은?';
  const pages = ['목차', '질의요지 '+a+' 답변내용 급식 현황', '급식 지원에 대한 계속 답변입니다.', '질의요지 '+b+' 답변내용 증축 계획', '추가 설명 자료'].map(text => ({text}));
  function starts(first, second) {
    const items = [{id:1,title:a,docPage:first},{id:2,title:b,docPage:second}];
    return Array.from(ctx.locateQuestionsByContent(items,{numPages:5},pages,[1]).rows, row => row.startPdfPage);
  }
  assert.deepEqual(starts('1','1'), [2,4]);
  assert.deepEqual(starts('2','4'), [2,4]);
  pages[1].text += ' 질의요지 '+b+' 답변내용';
  assert.deepEqual(starts('1','1'), [2,2]);
  assert.deepEqual(starts('1','4'), [2,null]);
});

test('missing middle heading leaves only its position and the preceding end unknown', () => {
  const ctx = parser();
  const pages = ['목차', '질의요지 시설 현황 답변내용 누락된 제목은 답변에서만 언급됨',
    '참고자료', '질의요지 예산 현황 답변내용 상세', '목차', '질의요지 결산 현황 답변내용 상세']
    .map((text, i) => ({ text, pageNum: i + 1 }));
  const items = ['시설 현황', '누락된 제목', '예산 현황', '결산 현황'].map(title => ({ title }));
  const { rows } = ctx.locateQuestionsByContent(items, { numPages: pages.length }, pages, [1, 5]);
  assert.deepEqual(Array.from(rows, row => [row.startPdfPage, row.endPdfPage]),
    [[2,null], [null,null], [4,4], [6,6]]);
  assert.equal(rows[1].locationBasis, 'unresolved');
});

test('repeated titles keep document order and two different starts may share a PDF page', () => {
  const ctx = parser();
  const pages = ['목차', '질의요지 동일 제목 답변내용 첫 답변',
    '질의요지 동일 제목 답변내용 둘째 답변 질의요지 마지막 제목 답변내용 셋째 답변']
    .map(text => ({ text }));
  const items = ['동일 제목','동일 제목','마지막 제목'].map(title => ({ title }));
  const { rows, review } = ctx.locateQuestionsByContent(items, { numPages: 3 }, pages, [1]);
  assert.deepEqual(Array.from(rows, row => [row.startPdfPage, row.endPdfPage]), [[2,2],[3,3],[3,3]]);
  assert.equal(review.issues.length, 0);
});

test('a duplicated printed footer alone cannot identify a missing heading', () => {
  const ctx = parser();
  const pages = ['목차','본문','첨부'].map((text,i) => ({text, printedPage:i ? 1 : null}));
  const { rows: [row] } = ctx.locateQuestionsByContent([{title:'학교 계획',docPage:'1'}], {numPages:3}, pages, [1]);
  assert.equal(row.tocPrintedPage, '1');
  assert.equal(row.startPdfPage, null);
});

test('repeated TOC page numbers alone cannot put two missing headings on the same page', () => {
  const ctx = parser();
  const pages = [{ text: '목차' }, { text: '본문 자료', printedPage: 1 }];
  const { rows } = ctx.locateQuestionsByContent([
    { title: '학교 계획', docPage: '1' }, { title: '급식 계획', docPage: '1' }
  ], { numPages: 2 }, pages, [1]);
  assert.deepEqual(Array.from(rows, row => row.startPdfPage), [null, null]);
});

test('reviews both directions even when TOC and body heading counts agree', () => {
  const ctx = parser();
  const pages = ['목차', '질의요지 학교 배치 계획 답변내용 본문',
    '【2】 목차에 빠진 질문 【답변】 본문', '일반 참고 자료']
    .map((text, i) => ({ text, pageNum: i + 1 }));
  const { rows, review } = ctx.locateQuestionsByContent(
    [{ title: '학교 배치 계획' }, { title: '본문에 없는 질문' }], { numPages: 4 }, pages, [1]
  );
  assert.deepEqual(Array.from(rows, row => row.startPdfPage), [2, null]);
  assert.deepEqual([review.tocCount, review.bodyCount], [2, 2]);
  assert.equal(review.issues.length, 2);
  assert.match(review.issues[0], /목차 2\. 본문에 없는 질문/);
  assert.match(review.issues[1], /PDF 3쪽: 목차에 빠진 질문/);
});
