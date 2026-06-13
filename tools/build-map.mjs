// build-map.mjs —— 开发期一次性构建脚本
// 作用：把 DataV 全国省级完整 GeoJSON（含台湾省、南海诸岛）投影成可直接渲染的 SVG 数据，
//       产出 ../data/provinces.js（运行时零依赖，浏览器直接 <script> 引入）。
//
// 用法：
//   1) cd tools && npm install        # 仅开发期安装 d3-geo
//   2) node build-map.mjs             # 若本地没有 china_full.geojson 会自动下载
//
// 产物 data/provinces.js 已入库，普通用户无需跑本脚本。

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { geoConicEqualArea, geoPath } from "d3-geo";

const __dirname = dirname(fileURLToPath(import.meta.url));
const GEOJSON_PATH = resolve(__dirname, "china_full.geojson");
const OUT_PATH = resolve(__dirname, "..", "data", "provinces.js");
const DATAV_URL = "https://geo.datav.aliyun.com/areas_v3/bound/100000_full.json";

// 画布尺寸（与 index.html 的 viewBox 一致）
const W = 1000;
const H = 820;
const PADDING = 16;
// 南海诸岛小图（右下角内嵌框）
const NANHAI_BOX = { x: W - 150, y: H - 220, w: 134, h: 204 };

// 34 个省级行政区：adcode → 显示名 / 拼音 / 七大地理区
// 七大区合计 = 34：华北5 + 东北3 + 华东8 + 华中3 + 华南5 + 西南5 + 西北5
const META = {
  "110000": { name: "北京", pinyin: "běi jīng", region: "华北" },
  "120000": { name: "天津", pinyin: "tiān jīn", region: "华北" },
  "130000": { name: "河北", pinyin: "hé běi", region: "华北" },
  "140000": { name: "山西", pinyin: "shān xī", region: "华北" },
  "150000": { name: "内蒙古", pinyin: "nèi měng gǔ", region: "华北" },
  "210000": { name: "辽宁", pinyin: "liáo níng", region: "东北" },
  "220000": { name: "吉林", pinyin: "jí lín", region: "东北" },
  "230000": { name: "黑龙江", pinyin: "hēi lóng jiāng", region: "东北" },
  "310000": { name: "上海", pinyin: "shàng hǎi", region: "华东" },
  "320000": { name: "江苏", pinyin: "jiāng sū", region: "华东" },
  "330000": { name: "浙江", pinyin: "zhè jiāng", region: "华东" },
  "340000": { name: "安徽", pinyin: "ān huī", region: "华东" },
  "350000": { name: "福建", pinyin: "fú jiàn", region: "华东" },
  "360000": { name: "江西", pinyin: "jiāng xī", region: "华东" },
  "370000": { name: "山东", pinyin: "shān dōng", region: "华东" },
  "410000": { name: "河南", pinyin: "hé nán", region: "华中" },
  "420000": { name: "湖北", pinyin: "hú běi", region: "华中" },
  "430000": { name: "湖南", pinyin: "hú nán", region: "华中" },
  "440000": { name: "广东", pinyin: "guǎng dōng", region: "华南" },
  "450000": { name: "广西", pinyin: "guǎng xī", region: "华南" },
  "460000": { name: "海南", pinyin: "hǎi nán", region: "华南" },
  "500000": { name: "重庆", pinyin: "chóng qìng", region: "西南" },
  "510000": { name: "四川", pinyin: "sì chuān", region: "西南" },
  "520000": { name: "贵州", pinyin: "guì zhōu", region: "西南" },
  "530000": { name: "云南", pinyin: "yún nán", region: "西南" },
  "540000": { name: "西藏", pinyin: "xī zàng", region: "西南" },
  "610000": { name: "陕西", pinyin: "shǎn xī", region: "西北" },
  "620000": { name: "甘肃", pinyin: "gān sù", region: "西北" },
  "630000": { name: "青海", pinyin: "qīng hǎi", region: "西北" },
  "640000": { name: "宁夏", pinyin: "níng xià", region: "西北" },
  "650000": { name: "新疆", pinyin: "xīn jiāng", region: "西北" },
  "710000": { name: "台湾", pinyin: "tái wān", region: "华东" },
  "810000": { name: "香港", pinyin: "xiāng gǎng", region: "华南" },
  "820000": { name: "澳门", pinyin: "ào mén", region: "华南" },
};

// DataV 的多边形外环是逆时针（与 d3-geo 期望相反），会让球面算法把每个省当成「整张图减去该省」，
// 渲染成铺满全图的弧形。这里把外环统一改成顺时针（负面积）、内环逆时针，修正环绕方向。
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
      const negWanted = k === 0; // 外环要顺时针（负面积），内环要逆时针（正面积）
      if ((ringSignedArea(ring) < 0) !== negWanted) return ring.slice().reverse();
      return ring;
    });
  if (geom.type === "Polygon") geom.coordinates = fixPoly(geom.coordinates);
  else if (geom.type === "MultiPolygon")
    geom.coordinates = geom.coordinates.map(fixPoly);
}

// 海南省的 GeoJSON 含三沙/南海诸岛（纬度低至 ~4°N），会把整张图的纬度跨度拉到 50°，
// 让等积圆锥投影把每个省都压成弧形。这里把远海小岛裁掉，只留海南岛本体作为拼块；
// 国家完整版图由独立的「南海诸岛」内嵌小图（100000_JD）体现。
function clipSouthernIslands(feature, minLat) {
  const maxLatOfRing = (ring) => ring.reduce((m, c) => Math.max(m, c[1]), -1e9);
  const geom = feature.geometry;
  if (!geom) return feature;
  let dropped = 0;
  if (geom.type === "MultiPolygon") {
    geom.coordinates = geom.coordinates.filter((poly) => {
      if (maxLatOfRing(poly[0]) >= minLat) return true;
      dropped++;
      return false;
    });
  } else if (geom.type === "Polygon") {
    if (maxLatOfRing(geom.coordinates[0]) < minLat) dropped++;
  }
  if (dropped) console.log(`  海南：裁掉 ${dropped} 个远海小岛多边形（保留海南岛本体）`);
  return feature;
}

async function loadGeoJSON() {
  if (existsSync(GEOJSON_PATH)) {
    return JSON.parse(readFileSync(GEOJSON_PATH, "utf8"));
  }
  console.log("本地无 china_full.geojson，正在从 DataV 下载…");
  const res = await fetch(DATAV_URL);
  if (!res.ok) throw new Error(`下载失败：HTTP ${res.status}`);
  const text = await res.text();
  writeFileSync(GEOJSON_PATH, text);
  return JSON.parse(text);
}

function build(geo) {
  const provinceFeatures = geo.features.filter((f) => META[String(f.properties.adcode)]);
  const nanhaiFeature = geo.features.find((f) => String(f.properties.adcode) === "100000_JD");

  if (provinceFeatures.length !== 34) {
    throw new Error(`期望 34 个省级行政区，实际 ${provinceFeatures.length} 个`);
  }

  // 先修正所有省份（含南海诸岛）的环绕方向，否则球面投影会反填
  provinceFeatures.forEach((f) => rewindGeometry(f.geometry));
  if (nanhaiFeature) rewindGeometry(nanhaiFeature.geometry);

  // 海南：裁掉三沙/南海远海小岛，只留海南岛本体（否则投影会被纬度跨度拉爆成弧形）
  const hainan = provinceFeatures.find((f) => String(f.properties.adcode) === "460000");
  if (hainan) clipSouthernIslands(hainan, 17.5);

  // 大陆主投影：仅用 34 省做框定（南海诸岛单独走小图，避免压扁主图）
  const mainFC = { type: "FeatureCollection", features: provinceFeatures };
  const projection = geoConicEqualArea()
    .rotate([-105, 0])
    .parallels([25, 47])
    .fitExtent([[PADDING, PADDING], [W - PADDING, H - PADDING]], mainFC);
  const path = geoPath(projection);

  const provinces = provinceFeatures
    .map((f) => {
      const adcode = String(f.properties.adcode);
      const meta = META[adcode];
      const d = path(f);
      const [cx, cy] = path.centroid(f);
      const [[x0, y0], [x1, y1]] = path.bounds(f);
      return {
        id: adcode,
        name: meta.name,
        pinyin: meta.pinyin,
        region: meta.region,
        path: d,
        centroid: [round(cx), round(cy)],
        bbox: [round(x0), round(y0), round(x1), round(y1)],
      };
    })
    // 按地理区 + 经度粗排，托盘里出场顺序更自然
    .sort((a, b) => a.centroid[0] - b.centroid[0]);

  // 南海诸岛：独立小投影，填入右下角内嵌框
  let nanhai = null;
  if (nanhaiFeature) {
    const nProj = geoConicEqualArea()
      .rotate([-110, 0])
      .parallels([5, 20])
      .fitExtent(
        [[2, 2], [NANHAI_BOX.w - 2, NANHAI_BOX.h - 2]],
        nanhaiFeature
      );
    const nPath = geoPath(nProj);
    nanhai = { path: nPath(nanhaiFeature), box: NANHAI_BOX };
  }

  return { width: W, height: H, provinces, nanhai };
}

function round(n) {
  return Math.round(n * 100) / 100;
}

const geo = await loadGeoJSON();
const data = build(geo);

const banner =
  "// 自动生成，请勿手改。源数据：DataV GeoAtlas 全国省级（100000_full）。\n" +
  "// 重新生成：cd tools && npm install && node build-map.mjs\n";
writeFileSync(
  OUT_PATH,
  banner + "window.MAP_DATA = " + JSON.stringify(data) + ";\n"
);

console.log(`已生成 ${OUT_PATH}`);
console.log(`  省级行政区：${data.provinces.length} 个`);
console.log(`  南海诸岛装饰：${data.nanhai ? "已包含" : "缺失"}`);
