// check-puzzles.mjs —— 分省拼图数据校验
// 读取 ../data/puzzles/*.js，断言每省 outline 非空、pieces≥1、字段齐全、
// id 不重复、centroid 落在自身 bbox 内、bbox 落在画布内。
// 用法：node check-puzzles.mjs（退出码非 0 表示校验失败）

import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIR = resolve(__dirname, "..", "data", "puzzles");

// 把所有 data/puzzles/*.js 注入同一个 window 垫片，取出 PROVINCE_PUZZLES
const window = {};
let files = [];
try {
  files = readdirSync(DIR).filter((f) => f.endsWith(".js"));
} catch {
  console.error(`找不到目录 ${DIR}，请先运行 node build-provinces.mjs`);
  process.exit(1);
}
for (const f of files) {
  new Function("window", readFileSync(resolve(DIR, f), "utf8"))(window);
}
const puzzles = window.PROVINCE_PUZZLES || {};

let failed = 0;
function check(cond, msg) {
  console.log(`  ${cond ? "✓" : "✗"} ${msg}`);
  if (!cond) failed++;
}

console.log(`校验 data/puzzles/*.js（${files.length} 个文件）…`);
check(Object.keys(puzzles).length > 0, `至少含 1 个省（实际 ${Object.keys(puzzles).length}）`);

for (const [adcode, p] of Object.entries(puzzles)) {
  const tag = `[${p.name || adcode}]`;
  check(!!p.outline && p.outline.length > 0, `${tag} 省外框 outline 非空`);
  check(p.width === 1000 && p.height === 820, `${tag} 画布 1000×820`);
  check(typeof p.snapHint === "number" && p.snapHint > 0, `${tag} snapHint 有效（${p.snapHint}）`);
  check(Array.isArray(p.pieces) && p.pieces.length >= 1, `${tag} 至少 1 个地市（实际 ${p.pieces?.length}）`);

  const ids = new Set();
  let fieldsOk = true;
  let geomOk = true;
  for (const c of p.pieces || []) {
    if (!c.id || !c.name || !c.path || !Array.isArray(c.centroid) || c.centroid.length !== 2 || !Array.isArray(c.bbox) || c.bbox.length !== 4) {
      fieldsOk = false;
      continue;
    }
    ids.add(c.id);
    const [x0, y0, x1, y1] = c.bbox;
    const [cx, cy] = c.centroid;
    if (cx < x0 || cx > x1 || cy < y0 || cy > y1) geomOk = false;
    if (x0 < 0 || y0 < 0 || x1 > p.width || y1 > p.height) geomOk = false;
  }
  check(fieldsOk, `${tag} 每个地市含 id/name/path/centroid/bbox`);
  check(ids.size === (p.pieces || []).length, `${tag} 地市 id 无重复（${ids.size} 个唯一）`);
  check(geomOk, `${tag} centroid 在各自 bbox 内、bbox 在画布内`);
}

console.log(failed === 0 ? "\n全部通过 ✅" : `\n失败 ${failed} 项 ❌`);
process.exit(failed === 0 ? 0 : 1);
