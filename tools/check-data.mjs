// check-data.mjs —— 数据完整性校验
// 读取 ../data/provinces.js，断言 34 个省级行政区、字段齐全、七大区合计 34。
// 用法：node check-data.mjs（退出码非 0 表示校验失败）

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_PATH = resolve(__dirname, "..", "data", "provinces.js");

// provinces.js 形如 window.MAP_DATA = {...};，用一个最小的 window 垫片把它取出来
const src = readFileSync(DATA_PATH, "utf8");
const window = {};
new Function("window", src)(window);
const data = window.MAP_DATA;

const REGIONS = {
  华北: 5, 东北: 3, 华东: 8, 华中: 3, 华南: 5, 西南: 5, 西北: 5,
};

let failed = 0;
function check(cond, msg) {
  if (cond) {
    console.log(`  ✓ ${msg}`);
  } else {
    console.error(`  ✗ ${msg}`);
    failed++;
  }
}

console.log("校验 data/provinces.js …");

check(!!data, "MAP_DATA 存在");
check(data.width > 0 && data.height > 0, `画布尺寸有效（${data.width}×${data.height}）`);
check(Array.isArray(data.provinces) && data.provinces.length === 34, `恰好 34 个省级行政区（实际 ${data.provinces?.length}）`);

const ids = new Set();
let fieldsOk = true;
for (const p of data.provinces || []) {
  if (!p.name || !p.pinyin || !p.region || !p.path || !p.centroid || !p.bbox) fieldsOk = false;
  if (!Array.isArray(p.centroid) || p.centroid.length !== 2) fieldsOk = false;
  ids.add(p.id);
}
check(fieldsOk, "每个省含非空 name/pinyin/region/path/centroid/bbox");
check(ids.size === 34, `省份 id 无重复（${ids.size} 个唯一）`);

// 七大区分布
const counts = {};
for (const p of data.provinces || []) counts[p.region] = (counts[p.region] || 0) + 1;
let regionOk = true;
let regionSum = 0;
for (const [r, n] of Object.entries(REGIONS)) {
  if (counts[r] !== n) regionOk = false;
  regionSum += counts[r] || 0;
}
check(regionOk && regionSum === 34, `七大区分布正确、合计 34（${JSON.stringify(counts)}）`);

// 必含的关键省份（含台湾，体现完整版图）
for (const name of ["台湾", "海南", "新疆", "黑龙江", "香港", "澳门"]) {
  check(
    (data.provinces || []).some((p) => p.name === name),
    `包含「${name}」`
  );
}

check(!!data.nanhai && !!data.nanhai.path, "南海诸岛装饰数据存在");

console.log(failed === 0 ? "\n全部通过 ✅" : `\n失败 ${failed} 项 ❌`);
process.exit(failed === 0 ? 0 : 1);
