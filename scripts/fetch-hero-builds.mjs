// 抓取海斗实验室（haidoulab.cn）各英雄页：每个英雄的推荐海克斯（前 14）、推荐装备（前 8）与鞋子。
// 用法：node scripts/fetch-hero-builds.mjs [--concurrency=4]
// 产出：raw/haido-heroes.json（按 Riot 数字英雄 key 索引）；仅用于原型数据更新，正式分发前请取得授权或改用自建统计。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'raw', 'haido-heroes.json');
const BASE = 'https://www.haidoulab.cn';
const arg = process.argv.find((a) => a.startsWith('--concurrency='));
const CONC = arg ? Math.max(1, Number(arg.split('=')[1]) || 1) : 1;
const DELAY = Number((process.argv.find((a) => a.startsWith('--delay=')) || '--delay=380').split('=')[1]) || 380;

const strip = (h) => h.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '')
  .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

function parseTables(html) {
  const tables = [...html.matchAll(/<table[\s\S]*?<\/table>/g)].map((m) => m[0]);
  return tables.map((tb) => [...tb.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
    .map((r) => [...r[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => strip(c[1])))
    .filter((r) => r.length >= 2));
}

const num = (s) => Number(String(s).replace(/[^\d.]/g, '')) || null;

function parseHero(html) {
  const text = strip(html);
  const tables = parseTables(html);
  const items = [], augs = [];
  for (const rows of tables) {
    if (!rows.length) continue;
    const head = rows[0].join('|');
    const body = rows.slice(1).filter((r) => r.length >= 3);
    if (/装备/.test(head) && !/海克斯/.test(head)) {
      for (const r of body) if (r[0] && r[0] !== '—') items.push({ name: r[0], gold: num(r[1]), win: num(r[2]) });
    } else if (/海克斯/.test(head)) {
      for (const r of body) if (r[0] && r[0] !== '—') augs.push({ name: r[0], rarity: r[1], win: num(r[2]) });
    }
  }
  const boots = [];
  const bm = /鞋子[：:]\s*([^。；;]{1,40}?)(?=\s*(?:海克斯推荐|同定位|继续查|海克斯|$))/ .exec(text);
  if (bm) for (const x of bm[1].split(/[\/、,，]/)) { const t = x.trim(); if (t && t.length <= 8 && !/^鞋子$/.test(t)) boots.push(t); }
  const wm = /海克斯大乱斗结论.{0,120}?胜率\s*([\d.]+)%，.{0,40}?样本\s*([\d,]+)\s*场.{0,30}?选取率\s*([\d.]+)%/.exec(text);
  const wm2 = /([\d.]+)%\s*胜率\s*([\d.]+)%\s*选取率/.exec(text);
  const tierM = /\bPATCH\s*16\.\d+\s*(T[0-4])\b/.exec(text) || /\b(T[0-4])\s*\d+%–\d+%/.exec(text);
  const title = (/<title>([^<]+)/.exec(html) || [])[1] || '';
  const name = (title.split('（')[0] || '').trim();
  return {
    name,
    tier: tierM ? tierM[1] : null,
    win: wm ? Number(wm[1]) : wm2 ? Number(wm2[1]) : null,
    pick: wm ? Number(wm[3]) : wm2 ? Number(wm2[2]) : null,
    games: wm ? Number(String(wm[2]).replace(/,/g, '')) : null,
    boots,
    items: items.slice(0, 8),
    augs: augs.slice(0, 14),
  };
}

async function getText(url, tries = 5) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(25000), headers: { 'user-agent': 'Mozilla/5.0 haidou-companion/0.x' } });
      if (r.status === 429) { await new Promise((res) => setTimeout(res, 2500 + i * 1800)); continue; }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.text();
    } catch (e) { if (i === tries - 1) throw e; await new Promise((res) => setTimeout(res, 800 + i * 600)); }
  }
  throw new Error('HTTP 429 (retries exhausted)');
}

async function main() {
  // 英雄清单直接用本地 data/champions.json 生成（slug = 数字 key + '-' + 英文 id 小写），不再请求 sitemap
  const champs = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'champions.json'), 'utf8'));
  const slugs = champs.map((c) => ({ key: Number(c.key), slug: c.key + '-' + String(c.id).toLowerCase() }));
  const heroes = {};
  let prev = {};
  try { prev = (JSON.parse(fs.readFileSync(OUT, 'utf8')) || {}).heroes || {}; } catch (e) { /* 首次 */ }
  const todo = slugs.filter((s) => !prev[s.key] || !(prev[s.key].augs || []).length);
  for (const s of slugs) if (prev[s.key] && !todo.includes(s)) heroes[s.key] = prev[s.key];
  console.log('hero pages:', slugs.length, 'cached:', Object.keys(heroes).length, 'todo:', todo.length);
  let idx = 0, ok = 0, fail = 0;
  async function worker() {
    for (;;) {
      const i = idx++; if (i >= todo.length) return;
      const s = todo[i];
      try {
        const html = await getText(BASE + '/hero/' + s.slug);
        const rec = parseHero(html);
        heroes[s.key] = rec;
        ok++;
        if (ok <= 3 || ok % 25 === 0) console.log('  ok', ok, s.slug, rec.name, 'augs', rec.augs.length, 'items', rec.items.length, 'boots', rec.boots.join('/'));
      } catch (e) { fail++; console.warn('  fail', s.slug, e.message); }
      await new Promise((r) => setTimeout(r, DELAY));
    }
  }
  await Promise.all(Array.from({ length: CONC }, worker));
  const out = { source: 'haidoulab.cn', fetchedAt: new Date().toISOString(), patch: '16.24', heroes };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
  console.log(`saved raw/haido-heroes.json: ${Object.keys(heroes).length} heroes, ok ${ok}, fail ${fail}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
