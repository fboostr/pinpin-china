// e2e.mjs —— 真实浏览器端到端测试（开发期可选，需本机装有 Chrome）
// 实测：渲染 34 省 + 南海诸岛、拖拽吸附成功、放错被拒、简单档分关推进、整局通关。
// 用法：cd tools && npm install && node e2e.mjs
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import puppeteer from "puppeteer-core";

const __dirname = dirname(fileURLToPath(import.meta.url));
const INDEX = "file://" + resolve(__dirname, "..", "index.html");

const CHROME_CANDIDATES = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
];
const chrome = CHROME_CANDIDATES.find((p) => existsSync(p));
if (!chrome) {
  console.log("⏭  未找到本机 Chrome/Chromium，跳过 e2e（属可选验证）。");
  process.exit(0);
}

let failed = 0;
function check(cond, msg) {
  console.log(`  ${cond ? "✓" : "✗"} ${msg}`);
  if (!cond) failed++;
}

// 拖一块（全国省份或分省地市）到它在棋盘上的正确位置；centroid 同时从两套数据里找
async function dragProvince(page, id) {
  const piece = await page.$(`.piece[data-id="${id}"]`);
  if (!piece) throw new Error("托盘里找不到拼块 " + id);
  await piece.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = await piece.boundingBox();
  const target = await page.evaluate((pid) => {
    let item = (window.MAP_DATA?.provinces || []).find((x) => x.id === pid);
    if (!item) {
      for (const p of Object.values(window.PROVINCE_PUZZLES || {})) {
        const f = p.pieces.find((x) => x.id === pid);
        if (f) { item = f; break; }
      }
    }
    const board = document.getElementById("board");
    const pt = board.createSVGPoint();
    pt.x = item.centroid[0];
    pt.y = item.centroid[1];
    const sp = pt.matrixTransform(board.getScreenCTM());
    return { x: sp.x, y: sp.y };
  }, id);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 6 });
  await page.mouse.up();
}

// 首页 → 拼全国 → 选难度界面
async function gotoNationalDifficulty(page) {
  await page.waitForSelector(".mode-card.mode-national");
  await page.click(".mode-card.mode-national");
  await page.waitForSelector("#difficulty-cards .diff-card");
}
// 首页 → 分省拼图 → 选省份界面
async function gotoProvince(page) {
  await page.waitForSelector(".mode-card.mode-province");
  await page.click(".mode-card.mode-province");
  await page.waitForSelector("#province-cards .prov-card");
}

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
const userDataDir = mkdtempSync(resolve(tmpdir(), "pinpin-e2e-"));
const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: "new",
  userDataDir,
  args: [
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--window-size=1366,768",
  ],
});
try {
  const page = await browser.newPage();
  // 故意用较矮的视口，以便验证「画布不超出视口、托盘内部滚动」（bug 1）
  await page.setViewport({ width: 1366, height: 768 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(INDEX, { waitUntil: "networkidle0" });

  // --- 首页玩法卡 ---
  await page.waitForSelector("#mode-cards .mode-card");
  const modeCards = await page.$$eval("#mode-cards .mode-card", (els) => els.length);
  check(modeCards === 2, `首页玩法卡 2 张（实际 ${modeCards}）`);

  // --- 选难度界面 ---
  await gotoNationalDifficulty(page);
  const cards = await page.$$eval("#difficulty-cards .diff-card", (els) => els.length);
  check(cards === 3, `难度卡片 3 张（实际 ${cards}）`);

  // --- 中等档：渲染 + 单次吸附 + 放错被拒 ---
  await page.click(".diff-medium");
  await page.waitForSelector("#board .slot");
  const slots = await page.$$eval("#board .slot", (e) => e.length);
  check(slots === 34, `底图轮廓 34 个槽位（实际 ${slots}）`);
  const hasNanhai = await page.$("#board .nanhai");
  check(!!hasNanhai, "南海诸岛装饰已渲染");
  const trayCount = await page.$$eval("#tray .piece", (e) => e.length);
  check(trayCount === 34, `托盘 34 个拼块（实际 ${trayCount}）`);

  // 布局贴合（bug 1）：34 块拼图下，地图仍在视口内、整页不出现纵向滚动
  const layout = await page.evaluate(() => {
    const b = document.getElementById("board").getBoundingClientRect();
    return {
      boardBottom: b.bottom,
      boardTop: b.top,
      innerH: window.innerHeight,
      scrollH: document.documentElement.scrollHeight,
    };
  });
  check(layout.boardTop >= 0 && layout.boardBottom <= layout.innerH + 2,
    `地图完整落在视口内（top ${layout.boardTop.toFixed(0)}, bottom ${layout.boardBottom.toFixed(0)} ≤ ${layout.innerH}）`);
  check(layout.scrollH <= layout.innerH + 2,
    `整页无纵向滚动（scrollHeight ${layout.scrollH} ≤ 视口 ${layout.innerH}）`);

  // 正确吸附
  await dragProvince(page, "510000"); // 四川
  await page.waitForFunction(() => document.querySelectorAll(".layer-placed .placed").length >= 1);
  const placed1 = await page.$$eval(".layer-placed .placed", (e) => e.length);
  check(placed1 === 1, "四川拖到正确位置后被放置");
  const trayAfter = await page.$$eval("#tray .piece", (e) => e.length);
  check(trayAfter === 33, "放置后托盘减少一个");

  // 放错：把新疆丢到画布左上角，应不被放置
  const wrong = await page.$('.piece[data-id="650000"]');
  await wrong.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const wb = await wrong.boundingBox();
  const boardBox = await (await page.$("#board")).boundingBox();
  await page.mouse.move(wb.x + wb.width / 2, wb.y + wb.height / 2);
  await page.mouse.down();
  await page.mouse.move(boardBox.x + 12, boardBox.y + 12, { steps: 5 });
  await page.mouse.up();
  const placedAfterWrong = await page.$$eval(".layer-placed .placed", (e) => e.length);
  check(placedAfterWrong === 1, "放错位置不会被放置");
  const stillThere = await page.$('.piece[data-id="650000"]');
  check(!!stillThere, "放错后拼块仍留在托盘");

  // --- 简单档：分关推进 ---
  await page.click("#btn-home");
  await gotoNationalDifficulty(page);
  await page.click(".diff-easy");
  await page.waitForSelector("#stat-level");
  const lvl0 = await page.$eval("#stat-level", (e) => e.textContent);
  check(/第 1\//.test(lvl0), `简单档从第 1 关开始（${lvl0}）`);
  const easyTray = await page.$$eval("#tray .piece", (e) => e.length);
  check(easyTray === 3, `首关只含东北 3 省（实际 ${easyTray}）`);
  for (const id of ["210000", "220000", "230000"]) await dragProvince(page, id);
  await page.waitForFunction(() => /第 2\//.test(document.getElementById("stat-level").textContent), { timeout: 4000 });
  const lvl1 = await page.$eval("#stat-level", (e) => e.textContent);
  check(/第 2\//.test(lvl1), `拼完首关自动进入第 2 关（${lvl1}）`);

  // --- 困难档：国界外框剑影（bug 2） ---
  await page.click("#btn-home");
  await gotoNationalDifficulty(page);
  await page.click(".diff-hard");
  await page.waitForSelector("#board .silhouette");
  const sil = await page.$$eval("#board .silhouette", (e) => e.length);
  const hardSlots = await page.$$eval("#board .slot", (e) => e.length);
  check(sil === 34, `困难档底图为 34 段剑影轮廓（实际 ${sil}）`);
  check(hardSlots === 0, `困难档不显示省界槽位（slot 数 ${hardSlots}）`);
  const hardNames = await page.$$eval("#board .slot-name", (e) => e.length);
  check(hardNames === 0, "困难档不显示省名");
  await dragProvince(page, "510000"); // 四川
  await page.waitForFunction(() => document.querySelectorAll(".layer-placed .placed").length >= 1, { timeout: 4000 });
  const hardPlaced = await page.$$eval(".layer-placed .placed", (e) => e.length);
  check(hardPlaced === 1, "困难档拖到正确位置仍能吸附放置");

  // --- 整局通关（中等档，34 省全拖一遍） ---
  await page.click("#btn-home");
  await gotoNationalDifficulty(page);
  await page.click(".diff-medium");
  await page.waitForSelector("#tray .piece");
  const allIds = await page.evaluate(() => window.MAP_DATA.provinces.map((p) => p.id));
  for (const id of allIds) await dragProvince(page, id);
  await page.waitForSelector("#win-screen:not(.hidden)", { timeout: 6000 });
  const win = await page.$("#win-screen:not(.hidden)");
  check(!!win, "全部 34 省拼好后弹出通关界面");

  // --- 分省拼图：河南（省外框 + 地市块 + 整局通关） ---
  await page.click("#btn-change"); // 通关界面「回主菜单」
  await gotoProvince(page);
  const provCards = await page.$$eval("#province-cards .prov-card", (e) => e.length);
  check(provCards >= 1, `省份卡片至少 1 张（实际 ${provCards}）`);
  const hasHenan = await page.$('.prov-card[data-id="410000"]');
  check(!!hasHenan, "省份网格含河南");
  await page.click('.prov-card[data-id="410000"]');
  await page.waitForSelector("#board .province-outline");
  const outlineCount = await page.$$eval("#board .province-outline", (e) => e.length);
  check(outlineCount === 1, `分省底图只有一条省外框（实际 ${outlineCount}）`);
  const provSlots = await page.$$eval("#board .slot", (e) => e.length);
  check(provSlots === 0, `分省模式不画地市槽位（slot 数 ${provSlots}）`);
  const provNanhai = await page.$("#board .nanhai");
  check(!provNanhai, "分省模式不渲染南海诸岛装饰");
  const henanIds = await page.evaluate(() => window.PROVINCE_PUZZLES["410000"].pieces.map((p) => p.id));
  const provTray = await page.$$eval("#tray .piece", (e) => e.length);
  check(provTray === henanIds.length, `托盘地市数与数据一致（${provTray}/${henanIds.length}）`);
  for (const id of henanIds) await dragProvince(page, id);
  await page.waitForSelector("#win-screen:not(.hidden)", { timeout: 8000 });
  const provWin = await page.$("#win-screen:not(.hidden)");
  check(!!provWin, "河南全部地市拼好后弹出通关界面");

  check(errors.length === 0, `运行期无 JS 报错${errors.length ? "：" + errors.join("; ") : ""}`);

  console.log(failed === 0 ? "\ne2e 全部通过 ✅" : `\ne2e 失败 ${failed} 项 ❌`);
} finally {
  await browser.close();
}
process.exit(failed === 0 ? 0 : 1);
