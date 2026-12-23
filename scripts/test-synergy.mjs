// 第二步联动自测：node scripts/test-synergy.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert';
const require = createRequire(import.meta.url);
globalThis.window = globalThis;
require('../data/augments.js');
require('../data/champions.js');
require('../data/synergy.js');
const E = require('../assets/engine.js');
const AUGS = globalThis.HD_AUGMENTS, SYN = globalThis.HD_SYNERGY, CHAMPS = globalThis.HD_CHAMPIONS;
const byName = (n) => { const a = AUGS.find((x) => x.name === n); assert(a, 'missing augment ' + n); return a; };
const champ = (n) => CHAMPS.find((c) => c.name === n);

// 1) 同组联动：小蜜蜂 + 双生火焰（同属技能命中触发 + 收益方向相似）
let r = E.computeSynergy(byName('双生火焰'), [byName('小蜜蜂！！！')], SYN);
assert(r.delta >= 3, '双生火焰 + 小蜜蜂 应正向联动, got ' + r.delta);
assert(r.notes.some((n) => n.text.includes('技能命中触发')));
console.log('✓ 双生火焰 + 小蜜蜂 =>', (r.delta > 0 ? '+' : '') + r.delta, '|', r.notes.map((n) => n.text.slice(0, 28)).join(' / '));

// 2) 冲突：回归基本功 × 大招类 / 玻璃大炮 × 堆血 / 没法力没问题 × 法力收益
r = E.computeSynergy(byName('终极刷新'), [byName('回归基本功')], SYN);
assert(r.delta <= -7, '回归基本功 应和终极刷新冲突, got ' + r.delta);
r = E.computeSynergy(byName('歌利亚巨人'), [byName('玻璃大炮')], SYN);
assert(r.delta < 0, '玻璃大炮 应和歌利亚巨人冲突');
r = E.computeSynergy(byName('溢流'), [byName('没法力，没问题')], SYN);
assert(r.delta <= -4, '没法力没问题 应和溢流冲突, got ' + r.delta);
console.log('✓ 冲突规则生效：终极刷新×回归基本功', E.computeSynergy(byName('终极刷新'), [byName('回归基本功')], SYN).delta,
  '| 歌利亚巨人×玻璃大炮', E.computeSynergy(byName('歌利亚巨人'), [byName('玻璃大炮')], SYN).delta,
  '| 溢流×没法力没问题', E.computeSynergy(byName('溢流'), [byName('没法力，没问题')], SYN).delta);

// 3) 点名组合：叠角龙 × 钢化你心
r = E.computeSynergy(byName('钢化你心'), [byName('叠角龙')], SYN);
assert(r.delta >= 4, '叠角龙 + 钢化你心 应强联动, got ' + r.delta);

// 4) 分数变化 = 联动分，且理由前置
const annie = champ('安妮');
const base = E.scoreAugment(annie, byName('双生火焰'), {});
const withP = E.scoreAugment(annie, byName('双生火焰'), { picked: [byName('小蜜蜂！！！')], synergy: SYN });
assert(withP.score > base.score, '已选小蜜蜂后 双生火焰 推荐分应上升');
assert(Math.abs(withP.score - base.score - withP.synergy.delta) < 0.11, '分差应等于联动分');
assert(withP.reasons[0].startsWith('联动：'), '联动理由应排在第一条');
console.log('✓ 安妮·双生火焰：无已选', base.score, '→ 已选小蜜蜂后', withP.score, '（联动 +' + withP.synergy.delta + '）');

// 5) 三选一排序随已选变化
const cmp = E.compareAugments(annie, [byName('尤里卡'), byName('双生火焰'), byName('回归基本功')], { picked: [byName('小蜜蜂！！！')], synergy: SYN });
console.log('✓ 已选[小蜜蜂] 三选一：', cmp.map((x) => `${x.aug.name} ${x.result.score}${x.result.synergy ? '（联动 ' + (x.result.synergy.delta > 0 ? '+' : '') + x.result.synergy.delta + '）' : ''}`).join(' ＞ '));

// 6) 边界：自己不算联动、空已选为 0、所有组合都解析到了 id
assert.strictEqual(E.computeSynergy(byName('小蜜蜂！！！'), [byName('小蜜蜂！！！')], SYN).delta, 0);
assert.strictEqual(E.computeSynergy(byName('尤里卡'), [], SYN).delta, 0);
assert.strictEqual(SYN.pairs.length, 13, 'pairs 应全部解析成功');
console.log('test-synergy: all assertions passed');
