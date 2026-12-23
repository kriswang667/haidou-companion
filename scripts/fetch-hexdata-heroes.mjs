// 抓取 Hexdata（hexdata.com.cn）各英雄页：推荐海克斯（HexScore 前 8）与推荐装备（前 8）。
// 用法：node scripts/fetch-hexdata-heroes.mjs [--concurrency=2] [--delay=140]
// 产出：raw/hexdata-heroes.json；作为 haidoulab 未覆盖英雄的补充数据源（数据日期见页面标注）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'raw', 'hexdata-heroes.json');
const BASE = 'https://hexdata.com.cn';
const arg = (name, dflt) => { const a = process.argv.find((x) => x.startsWith('--' + name + '=')); return a ? a.split('=')[1] : dflt; };
const CONC = Math.max(1, Number(arg('concurrency', 1)));
const DELAY = Number(arg('delay', 320));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const strip = (s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const num = (s) => { const m = /-?[\d.]+/.exec(String(s).replace(/,/g, '')); return m ? Number(m[0]) : null; };

function parseHero(html) {
  const text = strip(html.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' '));
  const m = /胜率\s*([\d.]+)%，选取率\s*([\d.]+)%，样本\s*([\d,]+)\s*场，层级\s*(T[0-4])/.exec(text);
  const tables = [...html.matchAll(/<table[\s\S]*?<\/table>/g)].map((x) => x[0]);
  const augs = [], items = [];
  for (const tb of tables) {
    const rows = [...tb.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
      .map((r) => [...r[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => strip(c[1])))
      .filter((r) => r.length >= 4);
    if (!rows.length) continue;
    const head = rows[0].join('|');
    const body = rows.slice(1);
    if (/海克斯/.test(head)) {
      for (const r of body) if (r[0] && r[0] !== '—') augs.push({ name: r[0], score: num(r[1]), win: num(r[2]), n: num(r[3]) });
    } else if (/装备/.test(head)) {
      for (const r of body) if (r[0] && r[0] !== '—') items.push({ name: r[0], score: num(r[1]), win: num(r[2]), n: num(r[3]) });
    }
  }
  const title = (/<title>([^<]+)/.exec(html) || [])[1] || '';
  const name = (/^(.+?)海克斯大乱斗/.exec(title) || [])[1] || '';
  const dateM = /数据日期\s*(\d{4}-\d{2}-\d{2})/.exec(text);
  return {
    name: name.trim(), win: m ? Number(m[1]) : null, pick: m ? Number(m[2]) : null,
    games: m ? Number(m[3].replace(/,/g, '')) : null, tier: m ? m[4] : null,
    date: dateM ? dateM[1] : null, augs: augs.slice(0, 8), items: items.slice(0, 8),
  };
}

// 该站对 Node 内置 fetch 的 TLS 指纹返回 503，这里改用系统 curl 抓取
async function getText(url, tries = 6) {
  for (let i = 0; i < tries; i++) {
    try {
      let out;
      try {
        out = execFileSync('curl', ['-sL', '-m', '25', '--retry', '2', '--retry-delay', '1', '-A', UA, '-w', '\n%{http_code}', url], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 40000 });
      } catch (ce) {
        await new Promise((res) => setTimeout(res, 1200 + i * 900));
        continue;
      }
      const idx = out.lastIndexOf('\n');
      const code = Number(out.slice(idx + 1).trim());
      if (code === 429 || code === 503) { await new Promise((res) => setTimeout(res, 1500 + i * 1200)); continue; }
      if (code !== 200) throw new Error('HTTP ' + code);
      return out.slice(0, idx);
    } catch (e) { if (i === tries - 1) throw e; await new Promise((res) => setTimeout(res, 500 + i * 400)); }
  }
  throw new Error('retries exhausted');
}

async function main() {
  const champs = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'champions.json'), 'utf8'));
  const slugs = champs.map((c) => ({ key: Number(c.key), slug: c.key + '-' + String(c.id).toLowerCase() }));
  let prev = {};
  try { prev = (JSON.parse(fs.readFileSync(OUT, 'utf8')) || {}).heroes || {}; } catch (e) { /* 首次 */ }
  const heroes = {};
  for (const k of Object.keys(prev)) if (prev[k] && (prev[k].augs || []).length) heroes[k] = prev[k];
  const todo = slugs.filter((s) => !heroes[s.key]);
  console.log('total', slugs.length, 'cached', Object.keys(heroes).length, 'todo', todo.length);
  let idx = 0, ok = 0, fail = 0;
  async function worker() {
    for (;;) {
      const i = idx++; if (i >= todo.length) return;
      const s = todo[i];
      try {
        const html = await getText(BASE + '/hero/' + s.slug);
        const rec = parseHero(html);
        if (!rec.augs.length) throw new Error('no augments parsed');
        heroes[s.key] = rec; ok++;
        if (ok % 20 === 0 || ok <= 2) console.log('  ok', ok, s.slug, rec.name, 'augs', rec.augs.length, 'items', rec.items.length, 'date', rec.date);
      } catch (e) { fail++; console.warn('  fail', s.slug, e.message); }
      await new Promise((r) => setTimeout(r, DELAY));
    }
  }
  await Promise.all(Array.from({ length: CONC }, worker));
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ source: 'hexdata.com.cn', fetchedAt: new Date().toISOString(), heroes }, null, 1));
  console.log(`saved raw/hexdata-heroes.json: ${Object.keys(heroes).length} heroes, ok ${ok}, fail ${fail}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
