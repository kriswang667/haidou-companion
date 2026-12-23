// 把 raw/ 下的原始数据整理成可离线运行的 data/*.js
// 用法: node scripts/build-data.mjs [--refresh-icons]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeChampionTraits, classifyAugment } from './classify.mjs';
import { GROUPS, PAIRS, CONFLICTS, TAGS_BY_NAME } from './synergy-rules.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const RAW = path.join(ROOT, 'raw');
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8'));
const write = (rel, text) => { const p = path.join(ROOT, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };

const PATCH = '16.24';
const DDRAGON_VER = '16.24.1';
const DATA_DATE = '2026-12-19';
const CDRAGON = 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/';
const DDRAGON_IMG = `https://ddragon.leagueoflegends.com/cdn/${DDRAGON_VER}/img/champion/`;

const RARITY_CN = { kSilver: '白银', kGold: '黄金', kPrismatic: '棱彩', kEventChoice: '事件' };
const ROLE_CN = { Fighter: '战士', Mage: '法师', Assassin: '刺客', Marksman: '射手', Support: '辅助', Tank: '坦克' };

// ---------- 海克斯 ----------
const cherryZh = readJson('zh_cherry.json');
const cherryById = new Map(cherryZh.map((c) => [c.id, c]));
const lists = readJson('augment-lists.json');
const kiwi = lists.find((l) => l.modeName === 'KIWI');
const siteAugments = readJson('site_augments.json');
const siteById = new Map(siteAugments.map((a) => [a.id, a]));

const augments = [];
const skipped = [];
for (const p of kiwi.augmentList) {
  const key = p.split('/').pop();
  const c = cherryZh.find((x) => x.augmentNameId === key);
  if (!c) { skipped.push(key + ' (no zh)'); continue; }
  const s = siteById.get(c.id);
  if (!s) { skipped.push(`${key} ${c.nameTRA} (no stats)`); continue; }
  const cls = classifyAugment({ name: c.nameTRA, desc: s.desc });
  const iconSuffix = c.augmentLargeIconPath.replace('/lol-game-data/assets/', '').toLowerCase();
  augments.push({
    id: c.id,
    key,
    name: c.nameTRA,
    rarity: RARITY_CN[c.rarity] || s.rarity || '未知',
    rarityOrder: { 白银: 0, 黄金: 1, 棱彩: 2 }[RARITY_CN[c.rarity]] ?? 3,
    desc: s.desc,
    tier: s.tier || '—',
    win: parseFloat(s.win) || 0,
    pick: parseFloat(s.pick) || 0,
    heroes: s.heroes || 0,
    profile: cls.profile,
    avoid: cls.avoid,
    universal: cls.universal,
    icon: `assets/aug-lg/${c.id}.png`,
    iconUrl: CDRAGON + iconSuffix,
  });
}
augments.sort((a, b) => b.win - a.win || b.pick - a.pick);
augments.forEach((a) => { delete a.iconUrl; });

// ---------- 第二步：联动标签 ----------
const augByName = new Map(augments.map((a) => [a.name, a]));
for (const name of Object.keys(TAGS_BY_NAME)) {
  if (!augByName.has(name)) console.warn('synergy-rules: 未找到海克斯名称:', name);
}
for (const a of augments) a.synergyTags = TAGS_BY_NAME[a.name] ? TAGS_BY_NAME[a.name].slice() : [];
const pairs = [];
for (const p of PAIRS) {
  const A = augByName.get(p.a), B = augByName.get(p.b);
  if (!A || !B) { console.warn('synergy-rules: 组合里有未找到的海克斯:', p.a, p.b); continue; }
  pairs.push({ a: A.id, b: B.id, delta: p.delta, reason: p.reason });
}
const synergy = { groups: GROUPS, pairs, conflicts: CONFLICTS };
const tagged = augments.filter((a) => a.synergyTags.length).length;

// ---------- 英雄 ----------
const champFull = readJson('championFull.json');
const champions = Object.values(champFull.data).map((c) => ({
  id: c.id,
  key: Number(c.key),
  // 注意：Data Dragon 的 zh_CN 数据里 name 与 title 字段是反的（name 存称号，title 存英雄名）
  name: c.title,
  title: c.name,
  tags: c.tags,
  roles: c.tags.map((t) => ROLE_CN[t] || t),
  info: c.info,
  range: c.stats.attackrange,
  partype: c.partype,
  traits: computeChampionTraits(c),
  icon: `assets/champs/${c.id}.png`,
}));
champions.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));

// ---------- 写出 ----------
const meta = {
  patch: PATCH, ddragonVersion: DDRAGON_VER, dataDate: DATA_DATE, queueId: 2400,
  modeName: '海克斯大乱斗 (ARAM: Mayhem / KIWI)',
  augmentCount: augments.length, championCount: champions.length,
  skippedAugments: skipped,
  synergy: { taggedAugments: tagged, groups: GROUPS.length, pairs: pairs.length, conflicts: CONFLICTS.length },
  notes: [
    '海克斯名称、稀有度、效果描述与胜率/选择率来自公开数据整理，版本 Patch 16.24（数据日期 2026-12-19）。',
    '英雄图标与基础属性来自 Riot Data Dragon 16.24.1；海克斯图标来自 CommunityDragon。',
    '契合度由本工具的规则引擎按「英雄特质 × 海克斯收益」计算，并结合各英雄在社区数据站的实战胜率与常见出装加权，仅作参考，不构成胜负保证。',
    '其中 39 位有独立页面数据（haidoulab.cn，Patch 16.24 · 2026-12-19），其余用 Hexdata（hexdata.com.cn，Patch 16.24 · 2026-12-21）补齐；二者均为第三方统计，正式分发请先取得授权或换成自建统计。',
  ],
};
const jsBanner = `// 自动生成，请勿手改。运行 node scripts/build-data.mjs 重新生成。\n`;
write('data/meta.js', jsBanner + 'window.HD_META = ' + JSON.stringify(meta, null, 1) + ';\n');
write('data/augments.js', jsBanner + 'window.HD_AUGMENTS = ' + JSON.stringify(augments) + ';\n');
write('data/synergy.js', jsBanner + 'window.HD_SYNERGY = ' + JSON.stringify(synergy, null, 1) + ';\n');
write('data/synergy.json', JSON.stringify(synergy, null, 1));
write('data/champions.js', jsBanner + 'window.HD_CHAMPIONS = ' + JSON.stringify(champions) + ';\n');
write('data/augments.json', JSON.stringify(augments, null, 1));
write('data/champions.json', JSON.stringify(champions, null, 1));

// ---------- 各英雄实战数据（海斗实验室英雄页：推荐海克斯榜 + 推荐装备 + 常用鞋） ----------
const heroFit = { source: 'haidoulab.cn', patch: PATCH, dataDate: DATA_DATE, champs: {} };
let hfChamps = 0, hfAugCount = 0;
try {
  const augByName = new Map(augments.map((x) => [x.name, x.id]));
  const champByKey = new Map(champions.map((c) => [Number(c.key), c]));
  const missAug = new Set(), missChamp = [];
  const rawHeroes = readJson('haido-heroes.json');
  for (const [key, rec] of Object.entries(rawHeroes.heroes || {})) {
    const c = champByKey.get(Number(key));
    if (!c) { missChamp.push(key); continue; }
    const augs = [];
    let rank = 0;
    for (const x of rec.augs || []) {
      const id = augByName.get(x.name);
      if (!id) { missAug.add(x.name); continue; }
      rank++;
      augs.push([id, x.win, rank]);
    }
    const items = (rec.items || []).filter((x) => x && x.name).map((x) => [x.name, x.win]);
    heroFit.champs[c.id] = { src: 'haidoulab', t: rec.tier || null, w: rec.win || null, p: rec.pick || null, augs, items, boots: rec.boots || [] };
    hfChamps++; hfAugCount += augs.length;
  }
  // 其余英雄用 Hexdata（数据日期 2026-12-21）补齐：推荐海克斯 8 条 + 推荐装备 8 件（无鞋子数据，走引擎默认）
  let hexAdded = 0;
  if (fs.existsSync(path.join(RAW, 'hexdata-heroes.json'))) {
    const hexRaw = readJson('hexdata-heroes.json');
    for (const [key, rec] of Object.entries(hexRaw.heroes || {})) {
      const c = champByKey.get(Number(key));
      if (!c || heroFit.champs[c.id]) continue;
      const augs = [];
      let rank = 0;
      for (const x of rec.augs || []) {
        const id = augByName.get(x.name);
        if (!id) { missAug.add(x.name); continue; }
        rank++;
        augs.push([id, x.win, rank]);
      }
      if (!augs.length) continue;
      const items = (rec.items || []).filter((x) => x && x.name).map((x) => [x.name, x.win]);
      heroFit.champs[c.id] = { src: 'hexdata', t: rec.tier || null, w: rec.win || null, p: rec.pick || null, augs, items, boots: [] };
      hfChamps++; hfAugCount += augs.length; hexAdded++;
    }
  }
  heroFit.hexAdded = hexAdded;
  console.log(`hero-fit: ${hfChamps} champions (${hfChamps - hexAdded} haidoulab + ${hexAdded} hexdata), ${hfAugCount} hero×augment entries, unmatched heroes ${missChamp.length}, unmatched augments ${missAug.size}`);
  if (missAug.size) console.log('  unmatched augment names:', [...missAug].slice(0, 25).join('、'));
} catch (e) {
  console.log('hero-fit: 未找到 raw/haido-heroes.json（先运行 node scripts/fetch-hero-builds.mjs），本次跳过');
}
write('data/hero-fit.js', jsBanner + 'window.HD_HERO_FIT = ' + JSON.stringify(heroFit) + ';\n');
write('data/hero-fit.json', JSON.stringify(heroFit));

// ---------- 下载图标 ----------
const refreshIcons = process.argv.includes('--refresh-icons');
async function download(url, dest) {
  const p = path.join(ROOT, dest);
  if (!refreshIcons && fs.existsSync(p) && fs.statSync(p).size > 100) return true;
  fs.mkdirSync(path.dirname(p), { recursive: true });
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 100) throw new Error('too small');
      fs.writeFileSync(p, buf);
      return true;
    } catch (e) {
      if (attempt === 2) { console.warn('  icon failed:', dest, e.message); return false; }
    }
  }
}
async function pool(tasks, limit) {
  let i = 0, ok = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (i < tasks.length) { const t = tasks[i++]; if (await t()) ok++; }
  }));
  return ok;
}
if (!process.argv.includes('--no-icons')) {
  const augTasks = [];
  for (const p of kiwi.augmentList) {
    const key = p.split('/').pop();
    const c = cherryZh.find((x) => x.augmentNameId === key);
    if (!c || !siteById.has(c.id)) continue;
    const iconSuffix = c.augmentLargeIconPath.replace('/lol-game-data/assets/', '').toLowerCase();
    augTasks.push(() => download(CDRAGON + iconSuffix, `assets/aug-lg/${c.id}.png`));
  }
  const okA = await pool(augTasks, 8);
  console.log(`augments: ${augments.length}, icons ok ${okA}/${augTasks.length}`);
  const champTasks = Object.values(champFull.data).map((c) => () => download(DDRAGON_IMG + c.id + '.png', `assets/champs/${c.id}.png`));
  const okC = await pool(champTasks, 8);
  console.log(`champions: ${champions.length}, icons ok ${okC}/${champTasks.length}`);
}
console.log(`written: ${augments.length} augments, ${champions.length} champions, skipped ${skipped.length}:`, skipped.join(' | '));
console.log(`synergy: ${tagged} tagged augments, ${pairs.length} pairs, ${CONFLICTS.length} conflict rules, ${GROUPS.length} groups`);
