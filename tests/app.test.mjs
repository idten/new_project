import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const MENUS_KEY = 'mealRoulette.menus.v1';

// 페이지를 새로 연다. 모션 줄이기를 켜 두면 돌림판이 애니메이션 없이 바로 멈춘다.
function openPage(storage = {}) {
  const { window } = new JSDOM(html, {
    url: 'https://meal-roulette.test/',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(w) {
      w.matchMedia = query => ({ matches: query.includes('reduced-motion'), media: query, addEventListener() {}, removeEventListener() {} });
      w.localStorage.clear();
      for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
    },
  });
  const $ = s => window.document.querySelector(s);
  return { window, $ };
}

function addMenu({ window, $ }, name, cat = '한식') {
  $('#fName').value = name;
  $('#fCat').value = cat;
  $('#addForm').dispatchEvent(new window.Event('submit', { cancelable: true }));
}

test('카테고리 하나만 켜고 돌리면 그 카테고리의 메뉴가 나온다', () => {
  const page = openPage();
  const { $ } = page;
  $('#cats [data-cat="전체"]').click(); // 전체 끄기
  $('#cats [data-cat="중식"]').click();
  assert.equal($('#cnt').textContent, '후보 7개');

  $('#spin').click();

  assert.equal($('#result .badge').textContent, '중식');
  assert.ok($('#result .rn').textContent.length > 0);
});

test('"이걸로 먹을게요"로 확정한 메뉴는 다음 후보에서 빠진다', () => {
  const { $ } = openPage();
  $('#spin').click();
  const picked = $('#result .rn').textContent;

  $('#eat').click();

  assert.equal($('#cnt').textContent, '후보 41개');
  assert.ok($('#recent').textContent.includes(picked));
});

test('메뉴를 추가하면 목록에 보이고 브라우저에 저장된다', () => {
  const page = openPage();
  addMenu(page, '부대찌개');

  assert.equal(page.$('#mcount').textContent, '43개');
  assert.match(page.$('#mstatus').textContent, /부대찌개/);
  const saved = JSON.parse(page.window.localStorage.getItem(MENUS_KEY));
  assert.ok(saved.some(m => m.name === '부대찌개' && m.cat === '한식'));
});

test('메뉴를 지운 뒤 되돌리기를 누르면 원래 자리로 돌아온다', () => {
  const { $ } = openPage();
  const first = $('#groups .tag').textContent;

  $('#groups [data-del]').click();
  assert.equal($('#mcount').textContent, '41개');

  $('#undo').click();
  assert.equal($('#mcount').textContent, '42개');
  assert.equal($('#groups .tag').textContent, first);
});

test('띄어쓰기만 다른 같은 이름의 메뉴는 추가되지 않는다', () => {
  const page = openPage();
  addMenu(page, '김치 찌개');

  assert.equal(page.$('#mcount').textContent, '42개');
  assert.ok(page.$('#mstatus').classList.contains('err'));
});

test('메뉴 이름의 HTML은 실행되지 않고 글자 그대로 보인다', () => {
  const page = openPage();
  addMenu(page, '<img src=x>');

  assert.equal(page.$('#groups img'), null);
  assert.equal(page.$('#mstatus img'), null);
  assert.match(page.$('#groups').textContent, /<img src=x>/);
});

test('저장된 메뉴 데이터가 깨져 있으면 기본 메뉴 42개로 시작한다', () => {
  const { $ } = openPage({ [MENUS_KEY]: '{not json' });
  assert.equal($('#mcount').textContent, '42개');
});
