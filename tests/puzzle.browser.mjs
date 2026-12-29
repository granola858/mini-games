// 聯想遊戲題目卡的排版回歸測試：各種螢幕寬度下，題目的英文單字不能從中間斷開、
// 也不能超出卡片；擲骰動畫途中閃過的每個題目也一樣。
// 執行：npm run test:puzzle-browser
import assert from 'node:assert/strict';
import { Driver } from '../.claude/skills/run-mini-games/driver.mjs';

const driver = new Driver({ quiet: true });
const gamePath = '/games/puzzle/';
const VIEWPORTS = [
  [320, 640],
  [375, 740],
  [414, 860],
  [740, 375],
  [1280, 800],
];

// 在頁面裡檢查 #categoryDisplay 目前的排版，回傳問題描述（沒問題回傳 null）
// 骰子的傾斜與翻滾是 transform，不影響排版，但會讓逐字的座標失準，量之前先關掉
const CHECK_LAYOUT = `(() => {
  if (!document.getElementById('test-no-tilt')) {
    const s = document.createElement('style');
    s.id = 'test-no-tilt';
    s.textContent = '.die { animation: none !important; rotate: none !important; }';
    document.head.appendChild(s);
  }
  const el = document.getElementById('categoryDisplay');
  const card = el.closest('.card');
  const text = el.textContent;
  const node = el.firstChild;
  if (!node) return null;
  const range = document.createRange();
  let prevTop = null;
  for (let i = 0; i < text.length; i++) {
    range.setStart(node, i);
    range.setEnd(node, i + 1);
    const top = Math.round(range.getBoundingClientRect().top);
    const inWord = /[A-Za-z]/.test(text[i - 1] || '') && /[A-Za-z]/.test(text[i]);
    if (prevTop !== null && top > prevTop + 2 && inWord) return text + ' 從單字中間斷開';
    prevTop = top;
  }
  range.selectNodeContents(el);
  const t = range.getBoundingClientRect();
  const c = card.getBoundingClientRect();
  const cs = getComputedStyle(card);
  const border = parseFloat(cs.borderLeftWidth);
  if (t.left < c.left + border - 0.5 || t.right > c.right - border + 0.5) return text + ' 超出卡片左右';
  return null;
})()`;

async function setViewport(width, height) {
  await driver.s('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 800 });
}

async function loadResult(lang, cat) {
  await driver.eval(`(() => {
    localStorage.setItem('puzzle_prefs_v1', JSON.stringify({ lang: '${lang}', double: false }));
    localStorage.setItem('puzzle_state_v1', JSON.stringify({ lang: '${lang}', double: false, result: { s1: '${lang === 'en' ? 'B' : 'ㄅ'}', s2: null, cat: ${cat} } }));
  })()`);
  await driver.goto(gamePath);
}

function assertNoErrors() {
  assert.deepEqual(driver.errors, [], `頁面出現錯誤：\n${driver.errors.join('\n')}`);
}

try {
  await driver.start();
  await driver.goto(gamePath);
  const categoryCount = 11; // 對應 puzzle.js 的 CATEGORIES

  for (const [w, h] of VIEWPORTS) {
    await setViewport(w, h);
    for (const lang of ['en', 'zh']) {
      const problems = [];
      for (let cat = 0; cat < categoryCount; cat++) {
        await loadResult(lang, cat);
        const problem = await driver.eval(CHECK_LAYOUT);
        if (problem) problems.push(problem);
      }
      assert.deepEqual(problems, [], `${w}×${h}（${lang}）`);
    }
    console.log(`PASS ${w}×${h} 所有題目都沒有斷字或超出卡片`);
  }

  // 擲骰動畫：每次換字都檢查，不能沿用上一題的字級
  await setViewport(320, 640);
  await loadResult('en', 1); // 先停在短題目 Food，動畫裡閃過長題目時最容易出事
  await driver.eval(`(() => {
    window.__rollProblems = [];
    window.__rollTicks = 0;
    new MutationObserver(() => {
      window.__rollTicks++;
      const p = ${CHECK_LAYOUT};
      if (p) window.__rollProblems.push(p);
    }).observe(document.getElementById('categoryDisplay'), { childList: true, characterData: true, subtree: true });
  })()`);
  for (let i = 0; i < 5; i++) {
    await driver.click('#rollBtn');
    await driver.sleep(900);
  }
  const roll = await driver.eval(`({ ticks: window.__rollTicks, problems: [...new Set(window.__rollProblems)] })`);
  assert.ok(roll.ticks > 20, `動畫應該換過很多次字，實際 ${roll.ticks} 次`);
  assert.deepEqual(roll.problems, [], '擲骰動畫途中');
  console.log(`PASS 擲骰動畫 ${roll.ticks} 次換字都沒有斷字`);

  // 轉向：從直式轉成橫式後要重新量
  await setViewport(1280, 800);
  await loadResult('en', 8); // Cartoon characters
  await setViewport(320, 640);
  await driver.sleep(150);
  assert.equal(await driver.eval(CHECK_LAYOUT), null, '視窗變窄後');
  console.log('PASS 視窗變窄後重新調整字級');

  assertNoErrors();
} finally {
  await driver.stop();
}
