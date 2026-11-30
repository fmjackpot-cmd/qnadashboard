const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function viewer() {
  const elements = new Map();
  for (const id of ['sidebar', 'sidebar-backdrop', 'btn-toggle-sidebar', 'pdf-viewport', 'zoom-level']) {
    const classes = new Set();
    elements.set(id, {
      attributes: {}, label: {},
      classList: {
        contains: name => classes.has(name),
        add: name => classes.add(name),
        remove: name => classes.delete(name),
        toggle(name, force = !classes.has(name)) { if (force) classes.add(name); else classes.delete(name); }
      },
      setAttribute(name, value) { this.attributes[name] = value; },
      querySelector() { return this.label; }
    });
  }
  const events = [];
  const context = {
    window: { innerWidth: 1366, addEventListener() {}, dispatchEvent: event => events.push(event) },
    document: { addEventListener() {}, getElementById: id => elements.get(id) },
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } },
    console
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync('app.js', 'utf8'), context);
  vm.runInContext(`
    renderQuestionList = () => {};
    renderQuestionAnswerPage = async () => {};
    renderTocPage = async () => {};
    calcFitScale = async () => 1.8;
    currentPdfDoc = {};
    currentItems = [
      { id: 1, title: 'First', startPdfPage: 1, endPdfPage: 1 },
      { id: 2, title: 'Second', startPdfPage: 2, endPdfPage: 2 }
    ];
    tocPages = [3];
  `, context);
  return { context, elements, events };
}

test('desktop sidebar can hide and reopen; mobile drawer and accessibility follow the viewport', () => {
  const { context, elements } = viewer();
  const sidebar = elements.get('sidebar');
  const button = elements.get('btn-toggle-sidebar');
  context.updateSidebarToggle();
  assert.equal(button.attributes['aria-expanded'], 'true');
  context.toggleSidebar();
  assert.equal(sidebar.classList.contains('collapsed'), true);
  assert.equal(sidebar.inert, true);
  assert.equal(button.label.textContent, '목록 보이기');
  context.toggleSidebar();
  assert.equal(sidebar.inert, false);
  assert.equal(button.attributes['aria-expanded'], 'true');
  context.window.innerWidth = 390;
  context.updateSidebarToggle();
  assert.equal(sidebar.inert, true);
  context.toggleSidebar();
  assert.equal(sidebar.classList.contains('mobile-open'), true);
  assert.equal(elements.get('sidebar-backdrop').classList.contains('active'), true);
  context.closeMobileSidebar();
  assert.equal(sidebar.inert, true);
  context.window.innerWidth = 1366;
  context.updateSidebarToggle();
  assert.equal(sidebar.inert, false);
  assert.equal(button.attributes['aria-expanded'], 'true');
});

test('mobile sidebar touch drag changes only the mobile width and ends on capture loss', () => {
  const { context, elements } = viewer();
  const sidebar = elements.get('sidebar');
  const properties = new Map();
  sidebar.style = { setProperty: (name, value) => properties.set(name, value) };
  sidebar.getBoundingClientRect = () => ({ width: 320 });
  const listeners = {};
  let captured;
  const handle = {
    addEventListener: (name, listener) => { listeners[name] = listener; },
    setPointerCapture: id => { captured = id; },
    classList: sidebar.classList
  };

  context.setupSidebarResizer(handle, true);
  listeners.pointerdown({ pointerId: 1, button: 0, clientX: 330, preventDefault() {} });
  assert.equal(captured, 1);
  listeners.pointermove({ pointerId: 1, clientX: 95 });
  assert.equal(properties.get('--mobile-sidebar-width'), '85px');
  assert.equal(sidebar.style.width, undefined);
  listeners.lostpointercapture({ pointerId: 1 });
  listeners.pointermove({ pointerId: 1, clientX: 200 });
  assert.equal(properties.get('--mobile-sidebar-width'), '85px');
});

test('TOC review displays issues only for an active administrator', () => {
  const { context, elements } = viewer();
  const panel = { open: true };
  const summary = {};
  const counts = {};
  const issues = { replaceChildren(...entries) { this.entries = entries; } };
  elements.set('toc-review', panel);
  elements.set('toc-review-summary', summary);
  elements.set('toc-review-counts', counts);
  elements.set('toc-review-issues', issues);
  context.document.createElement = () => ({});
  vm.runInContext("currentTocReview = { tocCount: 2, bodyCount: 1, issues: ['본문 제목 확인 필요'] };", context);
  context.renderTocReview();
  assert.equal(panel.hidden, true);
  let admin = true;
  context.window.MeetingFiles = { isAdmin: () => admin };
  context.window.DashboardMeeting.updateTocReview();
  assert.equal(panel.hidden, false);
  assert.equal(summary.textContent, '목차 점검 1건');
  assert.match(counts.textContent, /목차 2개.*본문 제목 1개/);
  assert.equal(issues.entries[0].textContent, '본문 제목 확인 필요');
  panel.open = true;
  admin = false;
  context.window.DashboardMeeting.updateTocReview();
  assert.equal(panel.hidden, true);
  assert.equal(panel.open, false);
  admin = true;
  vm.runInContext('currentTocReview = null;', context);
  context.renderTocReview();
  assert.equal(panel.hidden, true);
});

test('PDF starts at 140%, preserves manual zoom across navigation, and still supports fit mode', async () => {
  const { context, elements, events } = viewer();
  const scale = () => vm.runInContext('currentScale', context);
  await context.openQuestion(1);
  assert.equal(scale(), 1.4);
  assert.equal(elements.get('zoom-level').innerText, '140%');
  context.applyZoom(1.55);
  await context.openQuestion(2);
  assert.equal(scale(), 1.55);
  await context.openTocView(true, false);
  assert.equal(scale(), 1.55);
  vm.runInContext("zoomMode = 'fit'", context);
  await context.openQuestion(1, true, false);
  assert.equal(scale(), 1.8);
  await context.openTocView(true, false);
  const before = events.length;
  context.applyZoom(1.4);
  assert.equal(events.length, before, 'local TOC zoom does not broadcast navigation');
  await context.openQuestion(2, true, false);
  assert.equal(scale(), 1.4);
});

test('unresolved questions show a warning without rendering or broadcasting a PDF page', async () => {
  const { context, elements, events } = viewer();
  vm.runInContext(`
    currentItems.push({ id: 3, title: 'Unresolved', locationBasis: 'unresolved', startPdfPage: null });
    renderQuestionAnswerPage = async () => { throw new Error('An unresolved item has no page'); };
  `, context);
  await context.openQuestion(3);
  assert.equal(elements.get('pdf-viewport').textContent, '본문 위치 확인 필요');
  assert.equal(events.length, 0);
  assert.equal(context.window.DashboardMeeting.getTarget().mode, 'toc');
});

test('two-page mode fits locally and restores the previous zoom after TOC navigation', async () => {
  const { context, elements, events } = viewer();
  const button = elements.get('btn-toggle-sidebar');
  elements.set('btn-two-page', button);
  await context.openQuestion(1, true, false);
  await context.toggleTwoPageView();
  assert.equal(button.attributes['aria-pressed'], 'true');
  assert.equal(elements.get('pdf-viewport').classList.contains('two-page'), true);
  assert.equal(elements.get('zoom-level').innerText, '180%');
  await context.openTocView(true, false);
  await context.toggleTwoPageView();
  assert.equal(button.attributes['aria-pressed'], 'false');
  assert.equal(elements.get('zoom-level').innerText, '140%');
  assert.equal(events.length, 0);
});
