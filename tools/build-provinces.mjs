// build-provinces.mjs —— 开发期一次性构建脚本（分省拼图）
// 作用：把 DataV 各省「地级市完整 GeoJSON」+「省自身外框」投影成可直接渲染的 SVG 数据，
//       每省产出 ../data/puzzles/{adcode}.js（运行时零依赖，浏览器直接 <script> 引入）。
//
// 与 build-map.mjs 的关键区别：每个省单独 fitExtent 投影到整张画布（不能复用全国投影，
// 否则单省只占画布一小块）；省外框与该省所有地市必须用「同一投影」，否则地市拼不进外框。
//
// 用法：
//   1) cd tools && npm install        # 仅开发期需要 d3-geo
//   2) node build-provinces.mjs       # 联网从 DataV 拉取各省数据并生成
//
// 产物 data/puzzles/*.js 已入库，普通用户无需跑本脚本。

import { writeFileSync, readFileSync, readdirSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { geoConicEqualArea, geoPath, geoBounds } from "d3-geo";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(__dirname, "..", "data", "puzzles");
const DATAV = (code) => `https://geo.datav.aliyun.com/areas_v3/bound/${code}.json`;

// 画布尺寸（与 index.html 的 #board viewBox 一致，全国/分省统一）
const W = 1000;
const H = 820;
const PADDING = 24;

// 常规省/自治区（地市划分规整、无特殊行政结构）：目前覆盖 26 个。
// 排除直辖市（下辖是区）、海南（含三沙/南海诸岛会拉爆投影）、港澳台（数据缺失/需特殊源）。
// 想增删省份只改这张表即可；拼音与 tools/build-map.mjs 的 META 保持一致。
const PROVINCES = {
  // 华北
  "130000": { name: "河北", pinyin: "hé běi" },
  "140000": { name: "山西", pinyin: "shān xī" },
  "150000": { name: "内蒙古", pinyin: "nèi měng gǔ" },
  // 东北
  "210000": { name: "辽宁", pinyin: "liáo níng" },
  "220000": { name: "吉林", pinyin: "jí lín" },
  "230000": { name: "黑龙江", pinyin: "hēi lóng jiāng" },
  // 华东
  "320000": { name: "江苏", pinyin: "jiāng sū" },
  "330000": { name: "浙江", pinyin: "zhè jiāng" },
  "340000": { name: "安徽", pinyin: "ān huī" },
  "350000": { name: "福建", pinyin: "fú jiàn" },
  "360000": { name: "江西", pinyin: "jiāng xī" },
  "370000": { name: "山东", pinyin: "shān dōng" },
  // 华中
  "410000": { name: "河南", pinyin: "hé nán" },
  "420000": { name: "湖北", pinyin: "hú běi" },
  "430000": { name: "湖南", pinyin: "hú nán" },
  // 华南
  "440000": { name: "广东", pinyin: "guǎng dōng" },
  "450000": { name: "广西", pinyin: "guǎng xī" },
  // 西南
  "510000": { name: "四川", pinyin: "sì chuān" },
  "520000": { name: "贵州", pinyin: "guì zhōu" },
  "530000": { name: "云南", pinyin: "yún nán" },
  "540000": { name: "西藏", pinyin: "xī zàng" },
  // 西北
  "610000": { name: "陕西", pinyin: "shǎn xī" },
  "620000": { name: "甘肃", pinyin: "gān sù" },
  "630000": { name: "青海", pinyin: "qīng hǎi" },
  "640000": { name: "宁夏", pinyin: "níng xià" },
  "650000": { name: "新疆", pinyin: "xīn jiāng" },
};

// 地市块上色调色板（与 js/difficulty.js 的 PP.PIECE_PALETTE 保持一致；相邻地市尽量不撞色）
const PALETTE = [
  "#f4b942", "#5b9be8", "#ec7d7d", "#4cc1a1", "#b07be0", "#f08a4b",
  "#8bc34a", "#26c6da", "#ff8a80", "#9575cd", "#4db6ac", "#ffb74d",
];

// ---- 几何工具（与 build-map.mjs 同源：修正环绕方向、四舍五入） ----
// DataV 多边形外环是逆时针（与 d3-geo 期望相反），不修正会让球面算法反填成铺满全图的弧形。
function ringSignedArea(ring) {
  let a = 0;
  for (let i = 0, n = ring.length, j = n - 1; i < n; j = i++) {
    a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  }
  return a / 2;
}
function rewindGeometry(geom) {
  if (!geom) return;
  const fixPoly = (poly) =>
    poly.map((ring, k) => {
      const negWanted = k === 0; // 外环顺时针（负面积），内环逆时针（正面积）
      if ((ringSignedArea(ring) < 0) !== negWanted) return ring.slice().reverse();
      return ring;
    });
  if (geom.type === "Polygon") geom.coordinates = fixPoly(geom.coordinates);
  else if (geom.type === "MultiPolygon")
    geom.coordinates = geom.coordinates.map(fixPoly);
}
function round(n) {
  return Math.round(n * 100) / 100;
}

// DataV 的 bound/{code}.json 多为 FeatureCollection；取第一个/全部 feature
async function fetchJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`下载失败 ${url}：HTTP ${res.status}`);
  return res.json();
}
function featuresOf(geo) {
  if (geo.type === "FeatureCollection") return geo.features;
  if (geo.type === "Feature") return [geo];
  return [];
}

// 城市名精简：「郑州市」→「郑州」；自治州/地区等保留原名
function shortName(name) {
  if (name && name.endsWith("市")) return name.slice(0, -1);
  return name;
}

async function buildProvince(adcode, meta) {
  // 1) 拉地市（_full = 下级行政区）与省外框（不带 _full = 省自身边界）
  const fullGeo = await fetchJSON(DATAV(`${adcode}_full`));
  const outlineGeo = await fetchJSON(DATAV(adcode));

  const outlineFeat = featuresOf(outlineGeo)[0];
  if (!outlineFeat) throw new Error(`${adcode} 省外框为空`);
  // 地市：剔除可能混入的母图（adcode 与省一致）
  const cityFeats = featuresOf(fullGeo).filter(
    (f) => String(f.properties.adcode) !== String(adcode)
  );
  if (cityFeats.length === 0) throw new Error(`${adcode} 未取到任何地市`);

  // 2) 修正环绕方向（外框 + 每个地市），否则球面投影反填
  rewindGeometry(outlineFeat.geometry);
  cityFeats.forEach((f) => rewindGeometry(f.geometry));

  // 3) 按本省经纬范围自适应的等积圆锥投影；外框与地市共用同一投影
  const [[w, s], [e, n]] = geoBounds(outlineFeat);
  const lonC = (w + e) / 2;
  const span = n - s || 1;
  const projection = geoConicEqualArea()
    .rotate([-lonC, 0])
    .parallels([s + span / 6, n - span / 6])
    .fitExtent([[PADDING, PADDING], [W - PADDING, H - PADDING]], outlineFeat);
  const path = geoPath(projection);

  // 4) 省外框 path
  const outline = path(outlineFeat);

  // 5) 地市拼块（按重心 x 粗排，托盘出场更自然；colorIndex 随排序固定）
  const pieces = cityFeats
    .map((f) => {
      const [cx, cy] = path.centroid(f);
      const [[x0, y0], [x1, y1]] = path.bounds(f);
      return {
        id: String(f.properties.adcode),
        name: shortName(f.properties.name),
        path: path(f),
        centroid: [round(cx), round(cy)],
        bbox: [round(x0), round(y0), round(x1), round(y1)],
      };
    })
    .sort((a, b) => a.centroid[0] - b.centroid[0])
    .map((p, i) => ({ ...p, colorIndex: i % PALETTE.length }));

  // 6) 吸附半径：按地市块尺寸中位数自适应（每省独立投影后尺度不同）
  const diags = pieces
    .map((p) => Math.hypot(p.bbox[2] - p.bbox[0], p.bbox[3] - p.bbox[1]))
    .sort((a, b) => a - b);
  const median = diags[Math.floor(diags.length / 2)] || 40;
  const snapHint = Math.max(14, round(median * 0.35));

  return {
    id: String(adcode),
    name: meta.name,
    pinyin: meta.pinyin,
    width: W,
    height: H,
    outline,
    snapHint,
    pieces,
  };
}

mkdirSync(OUT_DIR, { recursive: true });

let ok = 0;
for (const [adcode, meta] of Object.entries(PROVINCES)) {
  try {
    const data = await buildProvince(adcode, meta);
    const banner =
      "// 自动生成，请勿手改。源数据：DataV GeoAtlas。\n" +
      "// 重新生成：cd tools && npm install && node build-provinces.mjs\n";
    const body =
      "window.PROVINCE_PUZZLES = window.PROVINCE_PUZZLES || {};\n" +
      `window.PROVINCE_PUZZLES[${JSON.stringify(adcode)}] = ` +
      JSON.stringify(data) +
      ";\n";
    writeFileSync(resolve(OUT_DIR, `${adcode}.js`), banner + body);
    console.log(
      `✓ ${meta.name}（${adcode}）：地市 ${data.pieces.length} 个，snapHint ${data.snapHint}`
    );
    ok++;
  } catch (err) {
    console.error(`✗ ${meta.name}（${adcode}）：${err.message}`);
  }
}

console.log(`\n完成：${ok}/${Object.keys(PROVINCES).length} 个省，输出至 ${OUT_DIR}`);

// 自动把分省数据的 <script> 标签注入 index.html 的标记区间（以 data/puzzles 实际产物为准，
// 按 adcode 升序，与运行时 buildProvinceGrid 的排序一致；这样增删省份只改 PROVINCES 表即可）。
syncIndexHtml();

function syncIndexHtml() {
  const indexPath = resolve(__dirname, "..", "index.html");
  const START = "<!-- puzzles:start";
  const END = "<!-- puzzles:end -->";
  let html;
  try {
    html = readFileSync(indexPath, "utf8");
  } catch {
    console.warn(`⚠ 未找到 ${indexPath}，跳过 <script> 标签注入`);
    return;
  }
  if (!html.includes(START) || !html.includes(END)) {
    console.warn(`⚠ index.html 缺少 ${START} … ${END} 标记，跳过自动注入（请手动添加标记）`);
    return;
  }
  const files = readdirSync(OUT_DIR)
    .filter((f) => /^\d+\.js$/.test(f))
    .sort((a, b) => a.localeCompare(b));
  const tags = files
    .map((f) => `  <script src="data/puzzles/${f}"></script>`)
    .join("\n");
  const block =
    `${START} —— 由 tools/build-provinces.mjs 自动维护，勿手改 -->\n` +
    `${tags}\n  ${END}`;
  const next = html.replace(
    /<!-- puzzles:start[\s\S]*?<!-- puzzles:end -->/,
    block
  );
  if (next !== html) {
    writeFileSync(indexPath, next);
    console.log(`✓ 已注入 ${files.length} 个分省 <script> 标签到 index.html`);
  } else {
    console.log(`· index.html 已是最新（${files.length} 个分省标签）`);
  }
}

process.exit(ok === Object.keys(PROVINCES).length ? 0 : 1);
