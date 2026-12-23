'use strict';
// 三选一自动识别：
//   1) 在整屏截图里用「暖金色卡片竖边框」找出 2~4 张卡片的位置（按 2560×1440 参考画面标定，并按分辨率缩放）
//   2) 裁出每张卡的名字区域（白色粗体中文）→ 二值化放大 3 倍 → Tesseract 中文 OCR
//   3) OCR 文本在 234 个海克斯名字里做模糊匹配（编辑距离 + 子串滑窗），容忍 1~2 个错字
// 参考画面：calib/ref-3choice-2557x1437.png（用户提供的 2560×1440 三选一实拍）

const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');

const ROOT = path.join(__dirname, '..');
const REF = { W: 2557, H: 1437 };
// 参考画面里的三张卡（边框外沿）与名字带
const REF_CARDS = [
  { xL: 578, xR: 1001 },
  { xL: 1068, xR: 1491 },
  { xL: 1558, xR: 1981 },
];
const NAME_REL = { y0: 0.470, y1: 0.543 }; // 名字行相对卡片上下沿的位置（三选一参考图 566..618 / 卡 235..940）
const NAME_HALF_CARD = 0.45;                // 名字裁切半宽 = 卡片宽度 × 0.45
const OCR_SCALE = 3;
const OCR_THRESHOLD = 180;

// ---------- 词典 ----------
let DICT = null;
function loadDict() {
  if (DICT) return DICT;
  const list = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'augments.json'), 'utf8'));
  // 先放不带花哨标点的名字（如「罪恶快感」优先于「罪恶快感！」），再做归一化
  const sorted = list.slice().sort((a, b) => a.name.length - b.name.length);
  DICT = sorted.map((a) => ({ id: a.id, name: a.name, norm: normText(a.name) })).filter((d) => d.norm.length > 0);
  return DICT;
}

function normText(s) {
  return String(s || '').replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, '');
}

function levenshtein(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    let cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

// OCR 文本与候选名的相似度（0~1）
function scoreName(ocr, name) {
  const L = name.length;
  if (!L) return 0;
  if (ocr === name) return 1;
  if (L <= 2) return 0; // 两字名（大力/灵巧/火狐…）必须完全一致，避免误匹配
  if (ocr.includes(name)) return 0.98;
  if (L === 3) return 0; // 三字名也按完全一致处理（上面已处理 ocr === name）
  let best = 0;
  const minW = Math.max(1, L - 1), maxW = Math.min(ocr.length, L + 1);
  for (let len = minW; len <= maxW; len++) {
    for (let s = 0; s + len <= ocr.length; s++) {
      const sub = ocr.slice(s, s + len);
      const sc = 1 - levenshtein(sub, name) / Math.max(L, len);
      if (sc > best) best = sc;
    }
  }
  return best;
}

function matchName(ocrNorm) {
  let best = { name: null, id: null, score: 0 };
  for (const d of loadDict()) {
    const s = scoreName(ocrNorm, d.norm);
    if (s > best.score) best = { name: d.name, id: d.id, score: s };
  }
  return best;
}

// ---------- 版面检测 ----------
// 单像素是否卡边颜色（金色暖边 / 棱彩银白边）
function isCardEdge(r, g, b) {
  const warm = r > 160 && g > 130 && b > 85 && r - b > 12 && r >= g - 15;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  const bright = lum > 140 && mx - mn < 95;
  return warm || bright;
}

// 估算单张卡的上下边界：在卡片横向范围内找「整行都是卡边色」的亮横边
function estimateCardY(png, xL, xR) {
  const { width: W, height: H, data } = png;
  const pad = Math.max(3, Math.round((xR - xL) * 0.05));
  const x0 = Math.max(0, Math.round(xL) + pad), x1 = Math.min(W - 1, Math.round(xR) - pad);
  const need = Math.max(4, Math.round((x1 - x0) * 0.55));
  const step = Math.max(2, Math.round(H / 700));
  const rows = [];
  for (let y = Math.floor(H * 0.08); y < Math.floor(H * 0.86); y += step) {
    let c = 0;
    for (let x = x0; x <= x1; x += 2) {
      const i = (y * W + x) << 2;
      if (isCardEdge(data[i], data[i + 1], data[i + 2])) { c++; if (c >= need) break; }
    }
    if (c >= need) rows.push(y);
  }
  if (rows.length < 2) return null;
  // 把相邻行合并成若干横边，取最上一条作为上沿、最下一条作为下沿
  const groups = [];
  let st = rows[0], prev = rows[0];
  for (const y of rows.slice(1)) { if (y - prev > step * 3) { groups.push([st, prev]); st = y; } prev = y; }
  groups.push([st, prev]);
  const top = groups[0][0], bottom = groups[groups.length - 1][1];
  if (bottom - top < H * 0.18) return null;
  return { yT: top, yB: bottom };
}

function findCards(png) {
  const { width: W, height: H, data } = png;
  const rowStep = Math.max(2, Math.round(H / 420));
  const yA = Math.floor(H * 0.185), yB = Math.floor(H * 0.70);
  // 四选一时卡片更窄、整体更靠两侧，所以扫描范围放宽到 6%~94%
  const xA = Math.floor(W * 0.06), xB = Math.floor(W * 0.94);
  const col = new Int32Array(W);
  let samples = 0;
  for (let y = yA; y < yB; y += rowStep) {
    samples++;
    for (let x = xA; x < xB; x++) {
      const i = (y * W + x) << 2;
      if (isCardEdge(data[i], data[i + 1], data[i + 2])) col[x]++;
    }
  }
  const colThr = samples * 0.24;
  const runs = [];
  let cur = null;
  const gapTol = Math.max(2, Math.round(W * 0.004));
  const minW = Math.max(2, Math.round(W * 0.003)), maxW = Math.round(W * 0.035);
  for (let x = xA; x < xB; x++) {
    if (col[x] >= colThr) {
      if (!cur) cur = { s: x, e: x };
      else cur.e = x;
    } else if (cur && x - cur.e > gapTol) {
      if (cur.e - cur.s >= minW && cur.e - cur.s <= maxW) runs.push(cur);
      cur = null;
    }
  }
  if (cur && cur.e - cur.s >= minW && cur.e - cur.s <= maxW) runs.push(cur);

  const cards = [];
  const minCardW = W * 0.095, maxCardW = W * 0.23;
  for (let i = 0; i + 1 < runs.length;) {
    const xL = (runs[i].s + runs[i].e) / 2;
    const xR = (runs[i + 1].s + runs[i + 1].e) / 2;
    const cw = xR - xL;
    if (cw >= minCardW && cw <= maxCardW) {
      const yy = estimateCardY(png, xL, xR) || { yT: Math.round(H * 0.165), yB: Math.round(H * 0.655) };
      // 卡片之间应当只隔一条窄缝；宽度异常的配对（跨空背景）丢弃
      if (cards.length && xL - cards[cards.length - 1].xR > W * 0.12) { cards.length = 0; }
      cards.push({ xL, xR, cx: (xL + xR) / 2, yT: yy.yT, yB: yy.yB });
      i += 2;
    } else i += 1;
  }
  if (cards.length >= 2 && cards.length <= 4) return cards;

  // 兜底：与参考画面宽高比接近时，先验证参考边框位置确实有 6 条亮金竖边，再按参考坐标缩放
  const refAspect = REF.W / REF.H;
  if (Math.abs(W / H - refAspect) / refAspect < 0.025) {
    const sx = W / REF.W;
    const isWarm = (x, y) => {
      const i = (y * W + x) << 2; const r = data[i], g = data[i + 1], b = data[i + 2];
      return r > 160 && g > 130 && b > 85 && r - b > 12 && r >= g - 15;
    };
    const edges = [590.5, 989.5, 1080, 1479.5, 1570, 1969.5]; // 参考画面里 6 条卡边的中心 x
    const ys = [];
    for (let y = Math.floor(H * 0.19); y < H * 0.70; y += Math.max(2, Math.round(H / 300))) ys.push(y);
    let hitEdges = 0;
    for (const ex of edges) {
      const cx = Math.round(ex * sx);
      let hit = 0, total = 0;
      for (const y of ys) {
        let colHit = false;
        for (let dx = -8; dx <= 8; dx++) { if (isWarm(cx + dx, y)) { colHit = true; break; } }
        total++; if (colHit) hit++;
      }
      if (total && hit / total >= 0.25) hitEdges++;
    }
    if (hitEdges >= 4) {
      return REF_CARDS.map((c) => {
        const xL = c.xL * sx, xR = c.xR * sx;
        const yy = estimateCardY(png, xL, xR) || { yT: Math.round(H * 0.165), yB: Math.round(H * 0.655) };
        return { xL, xR, cx: (xL + xR) / 2, yT: yy.yT, yB: yy.yB };
      });
    }
  }
  return [];
}

// 裁出名字区域并做二值化（双线性采样后按亮度阈值转黑白），返回 PNG Buffer
function nameBand(card, H) {
  const yT = card.yT != null ? card.yT : H * 0.165;
  const yB = card.yB != null ? card.yB : H * 0.655;
  const ch = Math.max(40, yB - yT);
  return { y0: Math.round(yT + ch * NAME_REL.y0), y1: Math.round(yT + ch * NAME_REL.y1) };
}

function makeNamePng(png, card, threshold) {
  const { width: W, height: H, data } = png;
  const thr = threshold == null ? OCR_THRESHOLD : threshold;
  const cw = card.xR - card.xL;
  const half = Math.round(cw * NAME_HALF_CARD);
  const x0 = Math.round(card.cx - half);
  const band = nameBand(card, H);
  const y0 = band.y0, y1 = band.y1;
  const w = half * 2, h = Math.max(12, y1 - y0);
  // 卡片越小（四选一）/字号越小，放大倍数越高，让 OCR 输入字高保持约 140px
  const scale = Math.max(OCR_SCALE, Math.min(5, Math.round(140 / Math.max(1, h))));
  const out = new PNG({ width: w * scale, height: h * scale });
  const lumAt = (px, py) => {
    const x = Math.min(W - 1, Math.max(0, px)), y = Math.min(H - 1, Math.max(0, py));
    const i = (y * W + x) << 2;
    return data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
  };
  for (let y = 0; y < h * scale; y++) {
    for (let x = 0; x < w * scale; x++) {
      const fx = x0 + x / scale, fy = y0 + y / scale;
      const ix = Math.floor(fx), iy = Math.floor(fy), dx = fx - ix, dy = fy - iy;
      const v = lumAt(ix, iy) * (1 - dx) * (1 - dy) + lumAt(ix + 1, iy) * dx * (1 - dy)
        + lumAt(ix, iy + 1) * (1 - dx) * dy + lumAt(ix + 1, iy + 1) * dx * dy;
      const g = v > thr ? 255 : 0;
      const o = (y * w * scale + x) << 2;
      out.data[o] = g; out.data[o + 1] = g; out.data[o + 2] = g; out.data[o + 3] = 255;
    }
  }
  return PNG.sync.write(out);
}

// 卡片指纹：取每张卡名字区域的粗网格亮度，用于判断「刷新/重抽换了一批牌」或「翻牌动画已稳定」
function cardFingerprint(png, cards) {
  const { width: W, height: H, data } = png;
  const parts = [];
  for (const card of cards) {
    const band = nameBand(card, H);
    const y0 = band.y0, y1 = band.y1;
    const half = Math.round((card.xR - card.xL) * 0.4);
    const x0 = Math.round(card.cx - half), x1 = Math.round(card.cx + half);
    const cols = 10, rows = 3;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const xa = Math.round(x0 + ((x1 - x0) * c) / cols), xb = Math.round(x0 + ((x1 - x0) * (c + 1)) / cols);
        const ya = Math.round(y0 + ((y1 - y0) * r) / rows), yb = Math.round(y0 + ((y1 - y0) * (r + 1)) / rows);
        let sum = 0, n = 0;
        for (let y = ya; y < yb; y += 2) {
          for (let x = xa; x < xb; x += 2) {
            if (y < 0 || y >= H || x < 0 || x >= W) continue;
            const i = (y * W + x) << 2;
            sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
            n++;
          }
        }
        const avg = n ? sum / n : 0;
        // 量化成 0~9，轻微压缩噪声
        parts.push(Math.min(9, Math.max(0, Math.round(avg / 26))));
      }
    }
    parts.push('|');
  }
  return parts.join('');
}

// ---------- OCR worker ----------
let workerPromise = null;
function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = require('tesseract.js');
      const langPath = [
        path.join(ROOT, 'vendor', 'chi_sim'),
        path.join(ROOT, 'node_modules', '@tesseract.js-data', 'chi_sim', '4.0.0'),
      ].find((dir) => fs.existsSync(path.join(dir, 'chi_sim.traineddata.gz')));
      if (!langPath) throw new Error('缺少中文 OCR 语言包 vendor/chi_sim/chi_sim.traineddata.gz');
      const cachePath = path.join(ROOT, 'calib', '.ocr-cache');
      fs.mkdirSync(cachePath, { recursive: true });
      const w = await createWorker('chi_sim', 1, { langPath, gzip: true, cachePath, logger: () => {} });
      await w.setParameters({ tessedit_pageseg_mode: '7' }); // 单行文本
      return w;
    })().catch((e) => { workerPromise = null; throw e; });
  }
  return workerPromise;
}

async function warmup() {
  try { await getWorker(); return true; } catch (e) { console.warn('[ocr] 初始化失败:', e.message); return false; }
}

let busy = false;
// png: pngjs PNG 对象；返回 { ok, total, cards:[{cx, ocr, conf, name, id, score}] }
async function recognizePng(png) {
  if (busy) return { ok: false, reason: 'busy', cards: [] };
  busy = true;
  try {
    const cards = findCards(png);
    if (cards.length < 2) return { ok: false, reason: 'no-layout', cards: [] };
    const worker = await getWorker();
    const W = png.width, H = png.height;
    const results = [];
    for (const card of cards) {
      const pos = {
        xl: Math.round((card.xL / W) * 10000) / 10000, xr: Math.round((card.xR / W) * 10000) / 10000,
        yt: Math.round((card.yT / H) * 10000) / 10000, yb: Math.round((card.yB / H) * 10000) / 10000,
      };
      let bestRes = { ocr: '', conf: 0, name: null, id: null, score: 0 };
      // 先按默认阈值识别；结果不够确定（低分/没匹配）时换两组阈值重试，取匹配度最高的
      for (const thr of [OCR_THRESHOLD, 150, 208]) {
        let text = '', conf = 0;
        try {
          const { data } = await worker.recognize(makeNamePng(png, card, thr));
          text = data.text || ''; conf = data.confidence || 0;
        } catch (e) { continue; }
        const ocrNorm = normText(text);
        const m = ocrNorm ? matchName(ocrNorm) : { name: null, id: null, score: 0 };
        const sc = Math.round(m.score * 100) / 100;
        if (sc > bestRes.score || (sc === bestRes.score && conf > bestRes.conf)) {
          bestRes = { ocr: ocrNorm, conf: Math.round(conf), name: m.name, id: m.id, score: sc };
        }
        if (bestRes.score >= 0.9 && bestRes.conf >= 70) break; // 已经很确定，不再多跑
      }
      results.push(Object.assign({ cx: Math.round(card.cx) }, bestRes, pos));
    }
    const good = results.filter((c) => c.name && c.score >= 0.55);
    return { ok: good.length >= 2, total: results.length, w: W, h: H, cards: results };
  } finally {
    busy = false;
  }
}

async function recognizeFile(file) {
  const png = PNG.sync.read(fs.readFileSync(file));
  return recognizePng(png);
}

async function shutdown() {
  const wp = workerPromise;
  workerPromise = null;
  if (!wp) return;
  try { const w = await wp; await w.terminate(); } catch (e) { /* 忽略关闭异常 */ }
}

module.exports = { recognizePng, recognizeFile, warmup, shutdown, makeNamePng, findCards, cardFingerprint, matchName, normText, scoreName };
