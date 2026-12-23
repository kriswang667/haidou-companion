// 第二步：已选海克斯联动规则
// - GROUPS: 同一机制组里的海克斯互相叠加触发，权重越高联动越强
// - TAGS_BY_NAME: 每个海克斯的机制标签（synergy 组 + 用于冲突判定的特殊标签）
// - PAIRS: 点名组合（两个海克斯之间的定向联动）
// - CONFLICTS: 标签对冲突（任意两个海克斯各带其中一个标签就扣分）
// 构建时会把标签写进 augments 数据，把 pairs 解析成 id 写进 data/synergy.js。

export const GROUPS = [
  { id: 'onSpell', label: '技能命中触发', weight: 2.4, reason: '技能命中或施放时会各自触发额外效果，多个一起拿会同时生效' },
  { id: 'onHit', label: '攻击特效体系', weight: 2.6, reason: '都围绕攻击特效与普攻触发，彼此互相放大' },
  { id: 'critPlan', label: '暴击体系', weight: 1.8, reason: '都在强化暴击路线，暴击率与暴击收益互相放大' },
  { id: 'ultCore', label: '终极技能强化', weight: 2.0, reason: '都围绕终极技能做文章，冷却与刷新类效果可以叠加' },
  { id: 'skillHaste', label: '技能急速叠加', weight: 1.4, reason: '都提供技能急速或按技能急速放大收益' },
  { id: 'hpTank', label: '堆血与坦度', weight: 2.2, reason: '都吃最大生命值、双抗或体型，坦度收益互相放大' },
  { id: 'enchanterCore', label: '治疗与护盾联动', weight: 2.2, reason: '都靠治疗或护盾触发额外效果，奶量越大越赚' },
  { id: 'snowballCore', label: '雪球改装', weight: 2.2, reason: '多个雪球改装效果可以同时生效' },
  { id: 'gamble', label: '随机强化', weight: 1.5, reason: '都走随机或质变路线，数量越多越容易滚起来' },
  { id: 'executeCore', label: '击杀滚雪球', weight: 1.6, reason: '都靠参与击杀触发，团战收割时会连锁放大' },
  { id: 'manaCore', label: '法力值体系', weight: 1.8, reason: '都把法力值当作资源来换收益' },
  { id: 'burnCore', label: '灼烧与持续伤害', weight: 1.8, reason: '都靠灼烧或持续伤害蹭血，可以同时叠加生效' },
];

export const PAIRS = [
  { a: '叠角龙', b: '钢化你心', delta: 5.5, reason: '「叠角龙」让心之钢的永久层数额外获得 100%' },
  { a: '叠角龙', b: '泰坦的坚决', delta: 5.0, reason: '「叠角龙」让泰坦的坚决叠层速度翻倍' },
  { a: '叠角龙', b: '超凡邪恶', delta: 4.5, reason: '「叠角龙」让超凡邪恶每次获得的永久法强翻倍' },
  { a: '叠角龙', b: '吞噬灵魂', delta: 4.5, reason: '「叠角龙」让定身提供的永久最大生命值翻倍' },
  { a: '叠角龙', b: '牙仙子', delta: 4.0, reason: '「叠角龙」让牙齿提供的永久穿甲与法穿翻倍' },
  { a: '尤里卡', b: '巫师式思考', delta: 2.8, reason: '法强越高，尤里卡提供的技能急速就越多' },
  { a: '尤里卡', b: '巫妖大脑', delta: 2.8, reason: '法强越高，尤里卡提供的技能急速就越多' },
  { a: '尤里卡', b: '超凡邪恶', delta: 2.8, reason: '可成长的永久法强会持续放大尤里卡的技能急速' },
  { a: '尤里卡', b: '沃格勒特的巫师帽', delta: 2.4, reason: '巫师帽体系堆出的高法强能转化成大量技能急速' },
  { a: '溢流', b: '蓝色屏障', delta: 3.0, reason: '「溢流」让法力消耗翻倍，蓝色屏障的护盾随消耗的法力增长' },
  { a: '溢流', b: '由心及物', delta: 2.2, reason: '「溢流」按最大法力值放大技能收益，由心及物再把法力转成生命值' },
  { a: '溢流', b: '翻倍时间', delta: 2.0, reason: '两者都吃最大法力值，蓝量堆得越高收益越大' },
  { a: '回归基本功', b: '珠光护手', delta: -2.5, reason: '回归基本功放弃了大招爆发，和纯堆技能暴击的珠光护手方向相悖' },
];

export const CONFLICTS = [
  { tags: ['noUlt', 'ultCore'], delta: -9, reason: '「回归基本功」让你无法使用终极技能，和围绕大招的海克斯互相拖累' },
  { tags: ['lowHP', 'hpTank'], delta: -6.5, reason: '「玻璃大炮」减少 30% 最大生命值，会削弱堆血与坦度类海克斯的收益' },
  { tags: ['minusDmg', 'lowHP'], delta: -4, reason: '「星界躯体」降低 10% 伤害，会抵消「玻璃大炮」的增伤' },
  { tags: ['noMana', 'manaScale'], delta: -6, reason: '「没法力，没问题」会把装备法力转成法强，让吃法力值收益的海克斯失去基础' },
  { tags: ['physToMagic', 'magicToPhys'], delta: -5, reason: '同时拿「物理转魔法」和「魔法转物理」会让两种属性互相转化，两边都吃不满' },
  { tags: ['pandora', 'itemQuest'], delta: -5, reason: '「潘朵拉的盒子」会把已有强化随机重铸，依赖装备成型的海克斯可能被换掉' },
  { tags: ['noUlt', 'itemQuest'], delta: -2.5, reason: '「回归基本功」让终极九头蛇这类依赖大招的任务海克斯收益下降' },
];

// 名称 -> 机制标签。组标签见 GROUPS；另外还有用于冲突/任务判定的特殊标签：
// noUlt(禁大招) lowHP(玻璃大炮) minusDmg(星界躯体) noMana(没法力没问题)
// manaScale(吃法力值) physToMagic / magicToPhys / pandora / itemQuest(依赖装备成型)
export const TAGS_BY_NAME = {
  // 技能命中/施放触发类
  '小蜜蜂！！！': ['onSpell', 'onHit'],
  '双生火焰': ['onSpell'],
  '魔法飞弹': ['onSpell'],
  '炼狱导管': ['onSpell', 'burnCore'],
  '炽烈黎明': ['onSpell', 'enchanterCore'],
  '深红钴蓝闪光': ['onSpell'],
  '超负荷': ['onSpell', 'skillHaste'],
  '回响施放': ['onSpell', 'skillHaste'],
  '单曲红人': ['onSpell', 'skillHaste'],
  '珠光护手': ['onSpell', 'critPlan'],
  '珠光手镯': ['onSpell', 'critPlan'],
  '咒语裂变': ['onSpell'],
  '多重射击': ['onSpell'],
  '三重射击': ['onSpell'],

  // 攻击特效 / 普攻触发
  '秘术冲拳': ['onHit', 'skillHaste'],
  '双刀流': ['onHit'],
  '虚幻武器': ['onHit'],
  '台风': ['onHit'],
  '注魔': ['onHit'],
  '火上浇油': ['onHit', 'burnCore'],
  '双发快射': ['onHit', 'critPlan'],
  '战争交响乐': ['onHit'],
  '嗡嗡怪兽': ['onHit'],

  // 暴击体系
  '关键暴击': ['critPlan'],
  '狂热者': ['critPlan'],
  '灵魂虹吸': ['critPlan'],
  '易损': ['critPlan'],
  '大腕': ['critPlan'],
  '暴击律动': ['critPlan'],
  '会心防御': ['critPlan'],
  '会心治疗': ['critPlan', 'enchanterCore'],
  '升级：无尽之刃': ['critPlan', 'itemQuest'],
  '升级：收集者': ['critPlan', 'itemQuest'],

  // 终极技能
  '终极唤醒': ['ultCore', 'skillHaste'],
  '终极刷新': ['ultCore'],
  '终极循环往复': ['ultCore', 'skillHaste'],
  '终极九头蛇': ['ultCore', 'itemQuest'],
  '终极不可阻挡': ['ultCore'],
  '和我一起困在这里': ['ultCore'],
  '你摸不到': ['ultCore'],
  '最终形态': ['ultCore'],
  '杀戮时间到了': ['ultCore'],
  '精怪魔法': ['ultCore'],
  '奥术公理': ['ultCore'],
  '回归基本功': ['noUlt'],

  // 技能急速 / 施法循环
  '尤里卡': ['skillHaste', 'apScale'],
  '循环往复': ['skillHaste'],
  '无限循环往复': ['skillHaste'],
  '大法师': ['skillHaste'],
  '急速之追求': ['skillHaste'],
  '面包和奶酪': ['skillHaste'],
  '面包和黄油': ['skillHaste'],
  '面包和果酱': ['skillHaste'],
  '急急小子': ['skillHaste'],
  '纯粹主义者 - 术师': ['skillHaste'],

  // 堆血与坦度
  '歌利亚巨人': ['hpTank'],
  '泰坦的坚决': ['hpTank'],
  '坦克引擎': ['hpTank'],
  '钢化你心': ['hpTank', 'itemQuest'],
  '重量级打击手': ['hpTank'],
  '由心及物': ['hpTank', 'manaCore', 'manaScale'],
  '星界躯体': ['hpTank', 'minusDmg'],
  '蓝色屏障': ['hpTank', 'manaCore', 'manaScale'],
  '黎明使者的坚决': ['hpTank'],
  '超坚定风采': ['hpTank'],
  '巨人杀手': ['hpTank'],

  // 治疗与护盾联动
  '咏叹奏鸣': ['enchanterCore'],
  '风语者的祝福': ['enchanterCore'],
  '灵魄炸弹': ['enchanterCore'],
  '迷人蝴蝶': ['enchanterCore'],
  '一起抱抱': ['enchanterCore'],
  '全心为你': ['enchanterCore'],
  '急救用具': ['enchanterCore'],
  '死亡之环': ['enchanterCore'],
  '天音爆': ['enchanterCore'],
  '蛋白粉奶昔': ['enchanterCore'],
  '至高天诺言': ['enchanterCore'],
  '喂呜喂呜': ['enchanterCore'],
  '音之屏障': ['enchanterCore'],
  '信念者的强化': ['enchanterCore'],
  '仁慈打击': ['enchanterCore'],

  // 雪球
  '下雪天': ['snowballCore'],
  '弹球': ['snowballCore'],
  '史上最大雪球': ['snowballCore'],
  '神圣雪球': ['snowballCore'],

  // 随机 / 质变
  '质变：黄金阶': ['gamble'],
  '质变：棱彩阶': ['gamble'],
  '质变：混沌': ['gamble'],
  '潘朵拉的盒子': ['gamble', 'pandora'],

  // 击杀滚雪球
  '罪恶快感': ['executeCore'],
  '夜狩': ['executeCore'],
  '飞升仪式': ['executeCore'],
  '杀意翻涌': ['executeCore'],
  '小丑学院': ['executeCore'],
  '王冠之重': ['executeCore'],

  // 法力值体系
  '溢流': ['manaCore', 'manaScale'],
  '翻倍时间': ['manaCore', 'manaScale'],
  '没法力，没问题': ['noMana'],

  // 灼烧 / 持续伤害
  '高压锅': ['burnCore'],
  '侵蚀': ['burnCore'],

  // 转换类冲突标签
  '物理转魔法': ['physToMagic'],
  '魔法转物理': ['magicToPhys'],

  // 玻璃大炮
  '玻璃大炮': ['lowHP'],

  // 依赖装备成型的任务类
  '升级：中娅': ['itemQuest'],
  '升级：风暴狂涌': ['itemQuest'],
  '升级：耀光': ['itemQuest'],
  '升级：焚天': ['itemQuest'],
  '升级：贪欲九头蛇': ['itemQuest'],
  '升级：死亡之舞': ['itemQuest'],
  '升级：献祭': ['itemQuest'],
  '升级：花晓之剑': ['itemQuest'],
  '艾卡西亚的陷落': ['itemQuest'],
  '沃格勒特的巫师帽': ['itemQuest'],
  '海牛阿福的勇士': ['itemQuest'],
};
