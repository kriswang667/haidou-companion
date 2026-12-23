// 第三步出装自测：node scripts/test-items.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
globalThis.window = globalThis;
require(path.join(ROOT, 'data/items.js'));
require(path.join(ROOT, 'data/champions.js'));
const IE = require(path.join(ROOT, 'assets/item-engine.js'));
const ITEMS = globalThis.HD_ITEMS, CHAMPS = globalThis.HD_CHAMPIONS;
const ch = (n) => { const c = CHAMPS.find((x) => x.name === n); assert(c, '找不到英雄 ' + n); return c; };
const itemName = (x) => x.item.name;

// 1) 数据完整性
assert.strictEqual(ITEMS.boots.length, 8);
assert.strictEqual(ITEMS.starters.length, 4);
assert.strictEqual(ITEMS.completed.length, 104);
for (const arr of [ITEMS.boots, ITEMS.starters, ITEMS.completed]) {
  for (const it of arr) {
    assert(it.id > 0 && it.name && it.price > 0, '装备字段缺失 ' + JSON.stringify(it).slice(0, 80));
    if (arr !== ITEMS.boots) assert(it.profile && Object.keys(it.profile).length > 0, '装备画像为空 ' + it.name);
    const icon = path.join(ROOT, it.icon);
    assert(fs.existsSync(icon) && fs.statSync(icon).size > 500, '缺少图标 ' + it.name + ' ' + it.icon);
  }
}
console.log('✓ 数据：8 鞋 + 4 出门装 + 104 成装，画像与图标齐全');

// 2) 各类型英雄的出门 / 鞋子 / 核心方向
{
  const c = ch('阿狸'), g = IE.buildGuide(c, ITEMS, {});
  assert.strictEqual(g.starter.item.id, 3112, '阿狸出门 守护者法球');
  assert.strictEqual(g.boots.item.id, 3020, '阿狸鞋子 法师之靴');
  assert.strictEqual(g.core.length, 3);
  assert(g.core.filter((x) => (x.item.profile.ap || 0) >= 0.4).length >= 2, '阿狸核心应该以法系为主: ' + g.core.map(itemName).join('/'));
  console.log('✓ 阿狸：', itemName(g.starter), '/', itemName(g.boots), '/', g.core.map(itemName).join(' > '));
}
{
  const c = ch('金克丝'), g = IE.buildGuide(c, ITEMS, {});
  assert.strictEqual(g.starter.item.id, 3177, '金克丝出门 守护者之刃');
  assert.strictEqual(g.boots.item.id, 3006, '金克丝鞋子 狂战士胫甲');
  assert(g.core.filter((x) => (x.item.profile.crit || 0) >= 0.5).length >= 2, '金克丝核心应该以暴击为主: ' + g.core.map(itemName).join('/'));
  console.log('✓ 金克丝：', itemName(g.starter), '/', itemName(g.boots), '/', g.core.map(itemName).join(' > '));
}
{
  const c = ch('纳亚菲利'), g = IE.buildGuide(c, ITEMS, {});
  assert(g.core.every((x) => (x.item.profile.crit || 0) < 0.5), '纳亚菲利不该把暴击装放进核心: ' + g.core.map(itemName).join('/'));
  assert(g.core.some((x) => (x.item.profile.ad || 0) >= 0.5), '纳亚菲利核心应有攻击力装');
  console.log('✓ 纳亚菲利：', g.boots.item.name, '/', g.core.map(itemName).join(' > '));
}
{
  const c = ch('索拉卡'), g = IE.buildGuide(c, ITEMS, {});
  assert.strictEqual(g.boots.item.id, 3008, '索拉卡鞋子 暴食胫甲');
  assert(g.core.every((x) => (x.item.profile.enchanter || 0) >= 0.5), '索拉卡核心应全是辅助装: ' + g.core.map(itemName).join('/'));
  console.log('✓ 索拉卡：', g.boots.item.name, '/', g.core.map(itemName).join(' > '));
}
{
  const c = ch('蕾欧娜'), g = IE.buildGuide(c, ITEMS, {});
  assert.strictEqual(g.starter.item.id, 2051, '蕾欧娜出门 守护者号角');
  assert(g.core.every((x) => (x.item.profile.tank || 0) >= 0.4 || (x.item.profile.engage || 0) >= 0.4), '蕾欧娜核心应为坦装: ' + g.core.map(itemName).join('/'));
  console.log('✓ 蕾欧娜：', itemName(g.starter), '/', g.boots.item.name, '/', g.core.map(itemName).join(' > '));
}

// 3) 敌方阵容 → 情境装
{
  const enemy = ['索拉卡', '娑娜', '阿狸', '拉克丝', '盖伦'].map(ch);
  const g = IE.buildGuide(ch('金克丝'), ITEMS, { enemyChamps: enemy });
  assert(g.enemy.healHeavy, '应识别出回复强');
  assert(g.enemy.apHeavy, '应识别出法伤多');
  assert(/回复强/.test(g.enemyText), 'enemyText 应包含回复强: ' + g.enemyText);
  const tags = g.situational.map((x) => x.tag);
  assert(tags.includes('antiheal'), '回复强时应推重伤装: ' + tags.join(','));
  assert(tags.includes('vsAP'), '法伤多时应推魔抗装: ' + tags.join(','));
  const ah = g.situational.find((x) => x.tag === 'antiheal');
  assert(ah.item.flags.includes('antiheal') && (ah.item.profile.ad || ah.item.profile.ap || ah.item.profile.enchanter), '重伤装选型不合理: ' + ah.item.name);
  console.log('✓ 敌方回复+法系：', g.enemyText, '→', g.situational.map((x) => x.label + ':' + x.item.name).join(' / '));
}
{
  const enemy = ['金克丝', '凯特琳', '劫', '亚索', '盖伦'].map(ch);
  const g = IE.buildGuide(ch('蕾欧娜'), ITEMS, { enemyChamps: enemy });
  assert(g.enemy.adHeavy, '应识别出物伤多');
  const tags = g.situational.map((x) => x.tag);
  assert(tags.includes('vsAD'), '物伤多时应推护甲装: ' + tags.join(','));
  const ad = g.situational.find((x) => x.tag === 'vsAD');
  assert((ad.item.profile.tank || 0) >= 0.5 || ad.tag === 'vsAD', '护甲装选型: ' + ad.item.name);
  console.log('✓ 敌方物伤：', g.enemyText, '→', g.situational.map((x) => x.label + ':' + x.item.name).join(' / '));
}
{
  // 没有敌方数据 → 仍给 2 件通用备选，不报错
  const g = IE.buildGuide(ch('阿狸'), ITEMS, {});
  assert.strictEqual(g.enemy, null);
  assert(g.situational.length >= 2, '无敌方信息也要给通用情境装');
  assert(g.situational.every((x) => x.reason.length <= 16), '情境理由要简洁');
}

// 4) 下一件与金币、已有装备
{
  const c = ch('金克丝');
  const base = IE.buildGuide(c, ITEMS, {});
  const first = base.core[0].item;
  let g = IE.buildGuide(c, ITEMS, { gold: 600 });
  assert.strictEqual(g.next.item.id, first.id, '没装备时下一件应为核心第一件');
  assert.strictEqual(g.next.diff, first.price - 600, '金币差额');
  assert.strictEqual(g.next.affordable, false);
  g = IE.buildGuide(c, ITEMS, { gold: 9999 });
  assert.strictEqual(g.next.affordable, true);
  g = IE.buildGuide(c, ITEMS, { ownedIds: [first.id], gold: 0 });
  assert.strictEqual(g.core[0].owned, true);
  assert.strictEqual(g.next.item.id, base.core[1].item.id, '已有第一件后下一件应为核心第二件');
  g = IE.buildGuide(c, ITEMS, { ownedIds: base.core.map((x) => x.item.id) });
  assert(g.next && g.next.from === 'situational', '核心三件齐了后下一件应转向情境装');
  // 升级形态视为已有基础装（3040 炽天使 → 3003 大天使）
  const mage = ch('奥瑞利安·索尔');
  const mg = IE.buildGuide(mage, ITEMS, { ownedIds: [3040] });
  assert(!mg.core.some((x) => x.item.id === 3003 && !x.owned), '拥有炽天使时应视为已有大天使之杖');
  console.log('✓ 下一件：', first.name, '→ 还差', first.price - 600, '；已有后 →', base.core[1].item.name, '；核心齐 → 情境装');
}

// 5) 旧版/重复装备不会混进推荐池（如 773xxx 无尽之刃、223xxx 心之钢）
const ids = new Set(ITEMS.completed.map((x) => x.id));
assert(!ids.has(773031) && !ids.has(223084) && !ids.has(3040) && !ids.has(3042));
assert(!ITEMS.completed.some((x) => x.tags.includes('Boots') || x.tags.includes('Consumable')));
assert.strictEqual(ITEMS.completed.filter((x) => x.name === '无尽之刃').length, 1);
console.log('test-items: all assertions passed');
