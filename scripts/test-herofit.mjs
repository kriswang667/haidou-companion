// 英雄实战数据（hero-fit）自测：node scripts/test-herofit.mjs
// 验证：173 位英雄全部有推荐数据；上榜海克斯能拿到英雄胜率加权；推荐装备能影响出装。
import { createRequire } from 'node:module';
import assert from 'node:assert';
const require = createRequire(import.meta.url);
globalThis.window = globalThis;
require('../data/augments.js');
require('../data/champions.js');
require('../data/hero-fit.js');
require('../data/items.js');
const E = require('../assets/engine.js');
const IE = require('../assets/item-engine.js');
const AUGS = globalThis.HD_AUGMENTS, CH = globalThis.HD_CHAMPIONS, HF = globalThis.HD_HERO_FIT, ITEMS = globalThis.HD_ITEMS;

const covered = Object.keys(HF.champs).length;
assert(covered >= 173, 'hero-fit 应覆盖全部 173 位英雄，当前 ' + covered);
let entries = 0;
for (const c of CH) {
  const hr = HF.champs[c.id];
  assert(hr && Array.isArray(hr.augs) && hr.augs.length >= 5, c.name + ' 缺少英雄实战海克斯数据');
  assert(Array.isArray(hr.items) && hr.items.length >= 3, c.name + ' 缺少英雄实战装备数据');
  entries += hr.augs.length;
}
console.log(`✓ 覆盖 ${covered} 位英雄，共 ${entries} 条「英雄×海克斯」实战数据`);

// 1) 上榜第 1 的海克斯应比不加载英雄数据时得分更高，并带上 heroRank / heroWin
const c = CH.find((x) => x.name === '亚索');
const hr = HF.champs[c.id];
const topAug = AUGS.find((a) => a.id === hr.augs[0][0]);
const withHero = E.scoreAugment(c, topAug, {});
globalThis.HD_HERO_FIT = null;
const noHero = E.scoreAugment(c, topAug, {});
globalThis.HD_HERO_FIT = HF;
assert.strictEqual(withHero.heroRank, 1, '榜首海克斯应标记 heroRank=1');
assert(withHero.heroWin > 0, '应带该英雄实战胜率');
assert(withHero.score > noHero.score, `榜首海克斯接入英雄数据后应加分：${noHero.score} → ${withHero.score}`);
console.log(`✓ ${c.name}·${topAug.name}：无英雄数据 ${noHero.score} → 有英雄数据 ${withHero.score}（实战胜率 ${withHero.heroWin}% · 第 ${withHero.heroRank}）`);

// 2) 英雄未上榜的海克斯不得带 heroRank
const notRanked = AUGS.find((a) => !hr.augs.some((e) => e[0] === a.id));
const r2 = E.scoreAugment(c, notRanked, {});
assert.strictEqual(r2.heroRank, null, '未上榜海克斯 heroRank 应为空');

// 3) 推荐装备加权：该英雄站方推荐前 3 的装备（在本地装备池内的）得分应提升
const g = IE.buildGuide(c, ITEMS, {});
assert(g.core.length >= 3, '核心三件应完整');
const heroTop3 = hr.items.slice(0, 3).map((x) => x[0]);
assert(g.core.some((x) => x.reason.includes('该英雄常用')) || g.core.some((x) => heroTop3.includes(x.item.name)),
  '核心装应体现英雄常用装备：' + g.core.map((x) => x.item.name).join('、'));
console.log(`✓ ${c.name} 核心三件：${g.core.map((x) => x.item.name + (x.reason.includes('常用') ? '(常用)' : '')).join(' > ')}`);

console.log('test-herofit: all assertions passed');
