// 海克斯大乱斗助手 · 第一步规则层
// 两个职责：
//   1) computeChampionTraits(champ) 把英雄数据转成「吃哪些收益」的特质向量
//   2) classifyAugment(aug)         把海克斯描述转成「给哪些特质加成」的权重向量
// 特质键在两个函数之间共用，运行时引擎只做加权匹配，不再解析文本。

export const TRAIT_KEYS = [
  'ap', 'ad', 'as', 'crit', 'skill', 'tank', 'bruiser', 'enchanter', 'engage',
  'mana', 'mobility', 'sustain', 'summon', 'ranged', 'melee', 'execute', 'hpstack', 'ult', 'immobilize', 'spin',
];

export const TRAIT_LABEL = {
  ap: '法强收益', ad: '攻击力收益', as: '普攻与攻速', crit: '暴击流', skill: '技能输出与循环',
  tank: '前排身板', bruiser: '近战持续作战', enchanter: '治疗与护盾', engage: '控制与开团',
  mana: '法力值', mobility: '位移与移速', sustain: '续航', summon: '召唤物', ranged: '远程作战',
  melee: '近战作战', execute: '残血收割', hpstack: '叠加生命', ult: '终极技能', immobilize: '定身与控制', spin: '旋转类技能',
};

// 给推荐理由用的短句：这条海克斯的收益从哪里来
export const TRAIT_GAIN_PHRASE = {
  ap: '收益直接跟法术强度挂钩', ad: '收益跟攻击力挂钩', as: '强化普攻、攻速与攻击特效',
  crit: '服务于暴击流派', skill: '强化技能伤害与技能循环', tank: '按生命值、双抗或体型给收益',
  bruiser: '适合贴身缠斗的战士', enchanter: '强化治疗与护盾', engage: '配合控制与开团',
  mana: '把法力值转化为收益', mobility: '配合位移与移速', sustain: '补足吸血与回复',
  summon: '强化召唤物', ranged: '只对远程英雄生效', melee: '偏向近战英雄', execute: '服务残血收割',
  hpstack: '服务心之钢、叠加生命', ult: '围绕终极技能生效', immobilize: '需要定身、击飞等硬控来触发', spin: '只对旋转类技能生效',
};

const clamp01 = (n) => Math.max(0, Math.min(1, n));
const strip = (s = '') => s.replace(/<[^>]+>/g, '');

// ---------- 英雄特质 ----------

const RANGED_EXCEPTIONS = new Set(['Thresh', 'Rakan', 'Lillia']);

// 主要靠治疗/护盾辅助队友的英雄（DDragon 英文 id）
const ENCHANTER = {
  Sona: 1, Soraka: 1, Nami: 1, Yuumi: 1, Janna: 1, Lulu: 1, Milio: 1, Taric: 1, Rakan: 1,
  Seraphine: 1, Karma: 1, Renata: 0.85, Ivern: 0.75, Bard: 0.55, Zilean: 0.5, Lux: 0.45,
  Morgana: 0.45, Senna: 0.4, Braum: 0.35, Thresh: 0.4, TahmKench: 0.35, Orianna: 0.3, Alistar: 0.3,
  Kayle: 0.3, Shen: 0.2, Rell: 0.2, Nautilus: 0.15, Galio: 0.15, Leona: 0.1, Blitzcrank: 0.05,
};

const SUMMONER = {
  Annie: 1, Heimerdinger: 1, Malzahar: 1, Zyra: 1, Ivern: 1, Yorick: 1, Azir: 1, Illaoi: 1,
  Naafiri: 1, Elise: 1, Shaco: 0.85, Teemo: 0.7, Maokai: 0.5, Kindred: 0.5,
};

// 暴击不是转化护甲/技能暴击，而是「普通攻击暴击」体系的英雄
const CRIT_OVERRIDE = { Yasuo: 1, Yone: 1, Tryndamere: 0.95, MasterYi: 0.55, Gangplank: 0.6 };

// 拥有「旋转类技能」的英雄（仅这些英雄能吃到旋转至胜的加成）
const SPIN = { Garen: 1, Katarina: 1, Rammus: 1, Sivir: 1, Samira: 1, Gwen: 1, Darius: 0.9 };

// 标签带「法师」但实际主要打物理输出的射手：按比例压低法强收益
const MAGE_TAG_AP_FACTOR = {
  MissFortune: 0.2, Jhin: 0.2, Ezreal: 0.36, Corki: 0.34, Smolder: 0.3,
  Kaisa: 0.55, Varus: 0.6, KogMaw: 0.75, Kayle: 0.85,
};

// 官方标签没写「法师」但实际是法系输出的英雄：补高法强收益、压低物理输出收益
const AP_OVERRIDE = {
  Akali: 0.8, Diana: 0.85, Fizz: 0.85, Gwen: 0.78,
};

export function computeChampionTraits(champ) {
  const { id, tags = [], info = {}, stats = {}, partype } = champ;
  const primary = tags[0] || 'Fighter';
  const has = (t) => tags.includes(t);
  const text = [champ.passive?.description || '', ...(champ.spells || []).map((s) => s.description || '')]
    .map(strip).join(' ');
  const count = (re) => (text.match(re) || []).length;

  const ccCount = count(/晕眩|击飞|嘲讽|禁锢|沉默|恐惧|魅惑|减速|击退|定身|缚地|睡眠|压制|眩晕|变形|滞留|无法移动|拉向|吸引|牢笼/g);
  const hardCcCount = count(/晕眩|击飞|嘲讽|禁锢|恐惧|魅惑|击退|定身|缚地|睡眠|压制|眩晕|变形|滞留|无法移动|拉向|吸引|牢笼|滞空|束缚|带向/g);
  const dashCount = count(/突进|冲刺|位移|闪烁|跳跃|冲锋|翻越|滑步|突袭|跃向|跳向/g);
  const healWord = count(/治疗|回复|生命偷取|吸血|全能吸血/g);

  const attack = info.attack ?? 5;
  const defense = info.defense ?? 5;
  const magic = info.magic ?? 5;
  const isRanged = stats.attackrange >= 325 && !RANGED_EXCEPTIONS.has(id);

  const t = {};

  t.ap = clamp01(
    (has('Mage') ? 0.62 : 0) + (primary === 'Support' || has('Support') ? 0.12 : 0) +
    (magic / 10) * 0.22 + (ENCHANTER[id] ? 0.1 : 0)
  );
  if (MAGE_TAG_AP_FACTOR[id]) t.ap *= MAGE_TAG_AP_FACTOR[id];

  t.ad = clamp01(
    (has('Fighter') || has('Marksman') || has('Assassin') ? 0.55 : 0) +
    (attack / 10) * 0.3 + (has('Mage') ? 0.04 : 0)
  );

  t.as = clamp01(
    (has('Marksman') ? 0.6 : 0) + (has('Fighter') ? 0.32 : 0) + (has('Assassin') ? 0.2 : 0) +
    (has('Tank') ? 0.08 : 0) + (primary === 'Support' ? 0.1 : 0) + (has('Mage') && !has('Marksman') ? 0.04 : 0) +
    (attack / 10) * 0.03
  );

  t.crit = CRIT_OVERRIDE[id] ?? clamp01(
    (has('Marksman') ? 0.82 : 0) + (has('Assassin') ? 0.2 : 0) + (has('Fighter') ? 0.1 : 0) + (attack / 10) * 0.02
  );

  const skillBase = { Mage: 0.85, Assassin: 0.75, Support: 0.55, Fighter: 0.4, Tank: 0.3, Marksman: 0.3 }[primary] ?? 0.35;
  t.skill = clamp01(skillBase + (has('Mage') ? 0.08 : 0) + (magic / 10) * 0.01);

  t.tank = clamp01(
    (has('Tank') ? 0.85 : 0) + (primary === 'Fighter' ? (has('Assassin') ? 0.32 : 0.45) : 0) +
    (primary === 'Support' ? 0.2 : 0) + (defense / 10) * 0.025 + (isRanged ? 0 : 0.03)
  );

  t.bruiser = clamp01(
    (has('Fighter') ? 0.75 : 0) + (has('Tank') ? 0.15 : 0) + (has('Assassin') ? 0.2 : 0) +
    (has('Marksman') || has('Mage') ? 0.04 : 0) + (attack / 10) * 0.015 + (isRanged ? 0 : 0.08)
  );
  if (isRanged) t.bruiser = Math.min(t.bruiser, 0.3);

  t.enchanter = ENCHANTER[id] ?? clamp01(0.03 + (count(/护盾|治疗/g) ? 0.12 : 0));

  t.engage = clamp01(
    (has('Tank') ? 0.55 : 0) + (primary === 'Support' ? 0.2 : 0) + (primary === 'Fighter' ? 0.1 : 0) +
    Math.min(ccCount, 4) * 0.0625
  );

  t.mana = partype === '法力' ? 0.65 : 0.08;

  const msMention = /移动速度/.test(text) ? 0.18 : 0;
  t.mobility = clamp01(0.08 + Math.min(dashCount, 2) * 0.3 + msMention);

  t.sustain = clamp01(0.28 + Math.min(healWord, 2) * 0.125 + t.bruiser * 0.25 + (defense / 10) * 0.06);

  t.summon = SUMMONER[id] ?? 0.03;
  t.spin = SPIN[id] ?? 0;
  t.ranged = isRanged ? 1 : 0;
  t.melee = isRanged ? 0 : 1;
  t.execute = clamp01(
    0.2 + (has('Assassin') ? 0.45 : 0) + (primary === 'Marksman' ? 0.4 : 0) + (primary === 'Mage' ? 0.2 : 0) +
    (primary === 'Fighter' ? 0.22 : 0) + (primary === 'Support' ? 0 : 0.02)
  );
  t.hpstack = has('Tank') ? 0.85 : primary === 'Fighter' ? 0.6 : has('Fighter') ? 0.45 : primary === 'Support' ? 0.12 : 0.04;
  // 硬控（定身/击飞/眩晕等）触发型海克斯的命中频率；沉默、减速不算
  t.immobilize = clamp01(0.04 + Math.min(hardCcCount, 4) * 0.24);
  t.ult = ({ Annie: 0.85, Karthus: 0.85, Kassadin: 0.8, Katarina: 0.8, Fiddlesticks: 0.8, Zilean: 0.75 })[id] ?? 0.5;

  // 法系刺客/法系战士的官方标签可能同时挂着 Assassin/Fighter，需要把物理侧收益压回去
  if (has('Mage') && (has('Assassin') || has('Fighter'))) {
    t.ad *= 0.5; t.as *= 0.85; t.crit *= 0.2;
  }
  if (AP_OVERRIDE[id]) {
    t.ap = Math.max(t.ap, AP_OVERRIDE[id]);
    t.ad *= 0.42; t.as *= 0.8; t.crit = Math.min(t.crit, 0.08);
    t.skill = Math.min(1, t.skill + 0.1);
  }

  for (const k of TRAIT_KEYS) t[k] = Number(clamp01(t[k]).toFixed(3));
  return t;
}

// ---------- 海克斯画像 ----------

// 关键词规则：[正则, 权重表]，按顺序累加，每个维度封顶 1
const KEYWORD_RULES = [
  [/法术强度|法强/, { ap: 0.75, skill: 0.2 }],
  [/攻击速度|攻速/, { as: 0.7 }],
  [/攻击距离/, { ranged: 0.6, as: 0.3 }],
  [/暴击/, { crit: 0.65, as: 0.2 }],
  [/攻击特效|普通攻击|普攻|下次攻击|你的攻击|攻击命中|每次攻击|攻击会/, { as: 0.55, ad: 0.15 }],
  [/技能急速|冷却|技能伤害|施放.*技能|你的技能|命中敌方英雄的技能/, { skill: 0.55 }],
  [/【指定技能】|指定技能/, { skill: 0.6 }],
  [/终极技能/, { skill: 0.3, ult: 0.4 }],
  [/最大生命值|生命值|体型|护甲|魔法抗性|魔抗|伤害减免|承受|坚韧/, { tank: 0.55, hpstack: 0.15 }],
  [/治疗|护盾/, { enchanter: 0.65, tank: 0.12 }],
  [/移动速度/, { mobility: 0.5 }],
  [/冲刺|闪烁|传送|突进/, { mobility: 0.45 }],
  [/定身|缚地|击退|晕眩|嘲讽|目标.*击飞/, { engage: 0.55 }],
  [/法力值|法力/, { mana: 0.7 }],
  [/全能吸血|生命偷取/, { sustain: 0.65 }],
  [/召唤物|仆从/, { summon: 0.9 }],
  [/心之钢/, { hpstack: 0.85, tank: 0.25 }],
];

// 针对关键词容易误判或收益方向特殊的海克斯，按官方中文名整条覆盖
const OVERRIDES = {
  '尤里卡': [{ ap: 1, skill: 0.75, enchanter: 0.35 }, { ad: 0.4, as: 0.3, crit: 0.3 }],
  '鼓声暴起 低音轰鸣': [{ skill: 0.45, as: 0.55, mobility: 0.35, ad: 0.15, ap: 0.15 }, { tank: 0.2, enchanter: 0.2 }],
  '旋转至胜': [{ spin: 1, skill: 0.3, ad: 0.2, tank: 0.2 }, {}],
  '大法师': [{ ap: 0.85, skill: 0.9, mana: 0.35 }, { ad: 0.45, as: 0.35, crit: 0.35 }],
  '珠光护手': [{ skill: 1, ap: 0.65, crit: 0.45, ad: 0.15, as: 0.08 }, { enchanter: 0.4, tank: 0.35 }],
  '珠光手镯': [{ skill: 0.95, ap: 0.5, crit: 0.45, ad: 0.15, as: 0.08 }, { enchanter: 0.35, tank: 0.3 }],
  '逃跑计划': [{}, {}],
  '拯救': [{ tank: 0.3, enchanter: 0.25, bruiser: 0.2, ap: 0.15, ad: 0.15, skill: 0.15 }, {}],
  '巨人杀手': [{}, {}],
  '回归基本功': [{ skill: 0.9, as: 0.4, ap: 0.4, ad: 0.35, crit: 0.2, enchanter: 0.55, sustain: 0.2, ult: 0.2 }, { ult: 0.45 }],
  '物理转魔法': [{ ad: 0.1, ap: 0.05 }, { ap: 0.5, ad: 0.35, as: 0.25, crit: 0.3, skill: 0.2 }],
  '魔法转物理': [{ ad: 0.15, as: 0.15, skill: 0.08 }, { ap: 0.35, crit: 0.25 }],
  '命运之武器': [{}, {}],
  '海牛阿福的勇士': [{}, {}],
  '回响施放': [{ skill: 0.7, ap: 0.4, ad: 0.25 }, { as: 0.15 }],
  '炼狱导管': [{ skill: 0.75, ap: 0.55, enchanter: 0.2 }, { ad: 0.25 }],
  '吞噬灵魂': [{ immobilize: 1, tank: 0.45, hpstack: 0.35, engage: 0.2 }, {}],
  '扇巴掌': [{ immobilize: 0.9, engage: 0.45, tank: 0.45, ap: 0.3, ad: 0.3, skill: 0.35 }, {}],
  '巨像的勇气': [{ immobilize: 0.95, tank: 0.85, engage: 0.5, enchanter: 0.25 }, { ad: 0.3, as: 0.3, crit: 0.45, ap: 0.25 }],
  '残忍': [{ immobilize: 0.95, skill: 0.6, ap: 0.45, engage: 0.35 }, { ad: 0.2, as: 0.2 }],
  '贪欲束缚': [{ immobilize: 0.95, skill: 0.6, tank: 0.35, ap: 0.35, ad: 0.35, sustain: 0.3 }, {}],
  '冰寒': [{ engage: 0.85, skill: 0.2 }, {}],
  '连锁反应': [{ immobilize: 0.6, engage: 0.6, skill: 0.3, tank: 0.3 }, {}],
  '星界躯体': [{ tank: 1, enchanter: 0.65, engage: 0.55, hpstack: 0.5, bruiser: 0.3 }, { ad: 0.45, as: 0.45, crit: 0.6, ap: 0.2 }],
  '玻璃大炮': [{ ad: 0.75, as: 0.65, crit: 0.65, ap: 0.75, skill: 0.6, ranged: 0.55, mobility: 0.25, execute: 0.2 }, { tank: 1.1, bruiser: 0.95, melee: 0.85, engage: 0.5 }],
  '亮出你的剑': [{ as: 0.8, ad: 0.75, sustain: 0.5, tank: 0.4, crit: 0.25, ranged: 0.6 }, { melee: 0.6, ap: 0.7, enchanter: 0.5 }],
  '歌利亚巨人': [{ tank: 1, hpstack: 0.7, ap: 0.55, ad: 0.55, skill: 0.45, engage: 0.45, bruiser: 0.5 }, { ranged: 0.1 }],
  '科学狂人': [{ tank: 0.55, ap: 0.65, ad: 0.65, skill: 0.6, hpstack: 0.35, mobility: 0.25 }, {}],
  '缩小引擎': [{ skill: 0.55, mobility: 0.5, ap: 0.35, ad: 0.35, as: 0.25 }, {}],
  '坦克引擎': [{ tank: 0.9, hpstack: 0.7, engage: 0.45, bruiser: 0.4 }, { ad: 0.2, as: 0.2, crit: 0.3, ap: 0.25 }],
  '钢化你心': [{ hpstack: 1, tank: 0.9, engage: 0.35, bruiser: 0.3 }, { ad: 0.25, as: 0.25, crit: 0.35, ap: 0.3 }],
  '泰坦的坚决': [{ tank: 0.95, bruiser: 0.7, hpstack: 0.55, engage: 0.5, skill: 0.25 }, { crit: 0.3, as: 0.15 }],
  '重量级打击手': [{ tank: 0.9, hpstack: 0.7, bruiser: 0.5, as: 0.55, ad: 0.3 }, { ap: 0.35, crit: 0.2 }],
  '秘术冲拳': [{ as: 0.95, skill: 0.7, ad: 0.55, crit: 0.35, sustain: 0.25 }, { ap: 0.3, tank: 0.2 }],
  '双刀流': [{ as: 0.95, ad: 0.7, crit: 0.45, skill: 0.3, execute: 0.15 }, { ap: 0.45, enchanter: 0.35 }],
  '双发快射': [{ crit: 0.95, as: 0.75, ad: 0.65, skill: 0.2 }, { ap: 0.45, tank: 0.35, enchanter: 0.4 }],
  '大腕': [{ crit: 0.95, as: 0.8, ad: 0.65, execute: 0.2 }, { ap: 0.5, tank: 0.3, enchanter: 0.35 }],
  '关键暴击': [{ crit: 0.95, as: 0.55, ad: 0.5 }, { ap: 0.35, tank: 0.25, enchanter: 0.35 }],
  '狂热者': [{ crit: 0.8, as: 0.75, ap: 0.35, ad: 0.45 }, { tank: 0.2 }],
  '灵魂虹吸': [{ crit: 0.9, as: 0.6, ad: 0.6, sustain: 0.45 }, { ap: 0.4, tank: 0.3, enchanter: 0.35 }],
  '易损': [{ crit: 0.65, skill: 0.55, ap: 0.5, as: 0.35, sustain: 0.2 }, { tank: 0.2 }],
  '暴击律动': [{ crit: 0.9, as: 0.85, ad: 0.5 }, { ap: 0.45, tank: 0.3, enchanter: 0.4 }],
  '战争交响乐': [{ as: 0.7, ad: 0.55, crit: 0.45, bruiser: 0.35, skill: 0.25 }, { ap: 0.35, enchanter: 0.35 }],
  '虚幻武器': [{ as: 0.7, skill: 0.7, ad: 0.4, ap: 0.3 }, { tank: 0.2 }],
  '超凡邪恶': [{ ap: 0.9, skill: 0.5, enchanter: 0.3 }, { ad: 0.55, as: 0.45, crit: 0.5 }],
  '超强大脑': [{ ap: 0.95, skill: 0.4, enchanter: 0.4, tank: 0.2 }, { ad: 0.5, as: 0.4, crit: 0.45 }],
  '溢流': [{ mana: 0.95, ap: 0.6, skill: 0.55, enchanter: 0.5 }, { ad: 0.25, as: 0.25, crit: 0.25 }],
  '蓝色屏障': [{ mana: 0.85, tank: 0.5, engage: 0.35, enchanter: 0.3 }, { crit: 0.2 }],
  '没法力，没问题': [{ ap: 0.95, mana: 0.6, skill: 0.4 }, { ad: 0.6, as: 0.45, crit: 0.45 }],
  '由心及物': [{ mana: 0.7, tank: 0.8, hpstack: 0.5, enchanter: 0.25 }, { crit: 0.3, as: 0.2, ad: 0.2, ap: 0.2 }],
  '巫师式思考': [{ ap: 0.9, skill: 0.5, enchanter: 0.25 }, { ad: 0.5, as: 0.45, crit: 0.5 }],
  '巫妖大脑': [{ ap: 0.9, skill: 0.5, enchanter: 0.25 }, { ad: 0.5, as: 0.45, crit: 0.5 }],
  '双生火焰': [{ skill: 0.85, ap: 0.75, crit: 0.45 }, { ad: 0.35, as: 0.2, tank: 0.3, enchanter: 0.2 }],
  '魔法飞弹': [{ skill: 0.9, ap: 0.65 }, { ad: 0.45, as: 0.35, crit: 0.35, tank: 0.2 }],
  '小蜜蜂！！！': [{ skill: 0.75, ap: 0.55, as: 0.45 }, { tank: 0.15 }],
  '无限循环往复': [{ skill: 0.9, ap: 0.45, ad: 0.35, enchanter: 0.4, mobility: 0.2 }, {}],
  '终极唤醒': [{ skill: 0.6, ap: 0.3, ad: 0.3, as: 0.3, crit: 0.15, ult: 0.3 }, {}],
  '终极刷新': [{ skill: 0.5, ap: 0.25, ad: 0.25, tank: 0.2, ult: 0.4 }, {}],
  '终极循环往复': [{ skill: 0.5, ap: 0.25, ad: 0.25, ult: 0.4 }, {}],
  '终极不可阻挡': [{ tank: 0.5, bruiser: 0.5, skill: 0.3, melee: 0.25, engage: 0.3, ult: 0.35 }, {}],
  '终极九头蛇': [{ bruiser: 0.8, ad: 0.5, skill: 0.4, tank: 0.4, sustain: 0.3 }, { ap: 0.5, as: 0.35, crit: 0.5, enchanter: 0.45, ranged: 0.2 }],
  '升级：无尽之刃': [{ crit: 0.95, ad: 0.65, as: 0.55, execute: 0.25 }, { ap: 0.5, tank: 0.35, enchanter: 0.45 }],
  '升级：收集者': [{ crit: 0.8, ad: 0.65, execute: 0.85, as: 0.35 }, { ap: 0.5, tank: 0.35, enchanter: 0.45 }],
  '升级：中娅': [{ ap: 0.85, skill: 0.7, sustain: 0.2 }, { ad: 0.5, as: 0.35, crit: 0.45 }],
  '升级：风暴狂涌': [{ ap: 0.85, skill: 0.8 }, { ad: 0.55, as: 0.4, crit: 0.45 }],
  '升级：耀光': [{ skill: 0.55, ad: 0.5, ap: 0.4, as: 0.25, hpstack: 0.15 }, {}],
  '升级：焚天': [{ bruiser: 0.85, ad: 0.55, tank: 0.45, sustain: 0.45, skill: 0.3, melee: 0.25 }, { ap: 0.5, crit: 0.4, enchanter: 0.4, ranged: 0.2 }],
  '升级：贪欲九头蛇': [{ bruiser: 0.85, ad: 0.55, skill: 0.45, sustain: 0.45, as: 0.25 }, { ap: 0.5, crit: 0.4, enchanter: 0.4 }],
  '升级：死亡之舞': [{ bruiser: 0.9, ad: 0.55, tank: 0.45, sustain: 0.4, melee: 0.25 }, { ap: 0.5, crit: 0.4, enchanter: 0.4, ranged: 0.2 }],
  '升级：献祭': [{ tank: 0.95, hpstack: 0.5, engage: 0.4, bruiser: 0.35 }, { ap: 0.35, ad: 0.3, crit: 0.55, as: 0.35, enchanter: 0.35 }],
  '升级：花晓之剑': [{ enchanter: 0.6, as: 0.9, crit: 0.3, ad: 0.3 }, { ap: 0.3, tank: 0.3 }],
  '不动如山': [{ tank: 0.9, engage: 0.75, bruiser: 0.4, enchanter: 0.3 }, { ad: 0.2, as: 0.25, crit: 0.4, ap: 0.25 }],
  '有始有终': [{ skill: 0.5, ap: 0.4, ad: 0.4, execute: 0.4 }, {}],
  '全凭身法': [{ mobility: 0.95, skill: 0.55, ap: 0.45, ad: 0.45, tank: 0.35, engage: 0.3 }, {}],
  '大地苏醒': [{ mobility: 0.9, skill: 0.4, ap: 0.35, ad: 0.35, tank: 0.25 }, {}],
  '快中求稳': [{ mobility: 0.9, tank: 0.4, sustain: 0.3, skill: 0.3 }, {}],
  '狂徒豪气': [{ mobility: 0.9, tank: 0.6, bruiser: 0.4 }, {}],
  '暗影疾奔': [{ mobility: 0.9, skill: 0.3 }, {}],
  '仆从大师': [{ summon: 1 }, {}],
  '史上最大雪球': [{ engage: 0.3, mobility: 0.2 }, {}],
  '神圣雪球': [{ engage: 0.3, mobility: 0.2, tank: 0.15 }, {}],
  '下雪天': [{ engage: 0.3, skill: 0.2 }, {}],
  '弹球': [{ engage: 0.3, execute: 0.15 }, {}],
  '你摸不到': [{ tank: 0.55, engage: 0.45, ap: 0.3, ad: 0.3, skill: 0.35, bruiser: 0.35, ult: 0.3 }, {}],
  '最终形态': [{ skill: 0.4, tank: 0.4, ap: 0.25, ad: 0.25, enchanter: 0.25, ult: 0.3 }, {}],
  '和我一起困在这里': [{ tank: 0.95, engage: 0.85, bruiser: 0.4, skill: 0.3, ult: 0.3 }, { ad: 0.2, as: 0.25, crit: 0.4, ap: 0.2 }],
  '灵魄炸弹': [{ enchanter: 0.95, skill: 0.35, ap: 0.3, tank: 0.2 }, { as: 0.2, crit: 0.25, ad: 0.2 }],
  '一起抱抱': [{ enchanter: 0.95, skill: 0.35, tank: 0.25 }, {}],
  '信念者的强化': [{ enchanter: 0.95, skill: 0.4, ap: 0.25 }, {}],
  '天音爆': [{ enchanter: 0.9, engage: 0.35, ap: 0.25, tank: 0.2 }, {}],
  '音之屏障': [{ enchanter: 0.85, mobility: 0.35 }, {}],
  '活力焕发': [{ skill: 0.75, sustain: 0.5, ap: 0.35, ad: 0.35, tank: 0.2, enchanter: 0.25 }, {}],
  '喂呜喂呜': [{ enchanter: 0.85, mobility: 0.25, sustain: 0.2 }, {}],
  '全心为你': [{ enchanter: 0.95 }, {}],
  '会心治疗': [{ enchanter: 0.9, crit: 0.55, as: 0.2 }, {}],
  '急救用具': [{ enchanter: 0.95, sustain: 0.35, tank: 0.2 }, {}],
  '风语者的祝福': [{ enchanter: 0.95, tank: 0.15 }, {}],
  '至高天诺言': [{ enchanter: 0.95 }, {}],
  '咏叹奏鸣': [{ enchanter: 0.9, skill: 0.25 }, {}],
  '蛋白粉奶昔': [{ enchanter: 0.8, tank: 0.65, engage: 0.45 }, {}],
  '神圣干预': [{ tank: 0.55, enchanter: 0.45, engage: 0.4, bruiser: 0.3, sustain: 0.2 }, {}],
  '拯救': [{ tank: 0.6, bruiser: 0.45, enchanter: 0.4, engage: 0.3 }, {}],
  '会心防御': [{ crit: 0.85, as: 0.4, tank: 0.45 }, {}],
  '渴血': [{ sustain: 0.85, ad: 0.5, ap: 0.45, as: 0.35, skill: 0.35, bruiser: 0.25 }, {}],
  '术士果汁盒': [{ ad: 0.45, ap: 0.45, as: 0.3, skill: 0.35, execute: 0.15, sustain: 0.2, tank: 0.1 }, {}],
  '罪恶快感': [{ as: 0.8, ad: 0.5, crit: 0.5, skill: 0.3, execute: 0.35 }, { ap: 0.4, tank: 0.35, enchanter: 0.35 }],
  '罪恶快感！': [{ as: 0.6, crit: 0.3, execute: 0.3, ad: 0.3 }, {}],
  '缩小射线': [{ as: 0.7, ad: 0.55, crit: 0.35, skill: 0.25 }, { ap: 0.35, enchanter: 0.3 }],
  '台风': [{ as: 0.9, ad: 0.55, crit: 0.35, skill: 0.2 }, { ap: 0.4, enchanter: 0.35 }],
  '老练狙神': [{ skill: 0.9, ap: 0.5, ad: 0.4 }, { as: 0.3, crit: 0.3, tank: 0.2 }],
  '神射法师': [{ ap: 0.9, as: 0.6, ad: 0.3 }, {}],
  '物法皆修': [{ as: 0.75, skill: 0.75, ap: 0.6, ad: 0.6 }, { tank: 0.4, enchanter: 0.4 }],
  '尖端发明家': [{ tank: 0.25, skill: 0.25, sustain: 0.2, as: 0.15, ap: 0.15, ad: 0.15 }, {}],
  '急急小子': [{ mobility: 0.85, skill: 0.6, ap: 0.35, ad: 0.35 }, {}],
  '家园卫士': [{ mobility: 0.5, engage: 0.3 }, {}],
  '练腿日': [{ mobility: 0.6, melee: 0.4, engage: 0.25, bruiser: 0.2 }, {}],
  '杀意翻涌': [{ mobility: 0.6, execute: 0.6, ad: 0.3, ap: 0.3, skill: 0.25 }, {}],
  '夜狩': [{ execute: 0.8, mobility: 0.5, ad: 0.45, ap: 0.4, skill: 0.45 }, {}],
  '唯快不破': [{ mobility: 0.85, as: 0.3, ad: 0.3, ap: 0.3 }, {}],
  '飞升仪式': [{ execute: 0.7, skill: 0.75, ap: 0.4, ad: 0.4 }, {}],
  '吃过路兵': [{ skill: 0.4, as: 0.4, ranged: 0.25, mobility: 0.2 }, {}],
  '死亡之环': [{ enchanter: 0.9, sustain: 0.75, tank: 0.35, skill: 0.2 }, {}],
  '咒语裂变': [{ skill: 0.8, ap: 0.45, ad: 0.3 }, {}],
  '小丑学院': [{ ad: 0.4, as: 0.4, crit: 0.3, execute: 0.35, mobility: 0.3 }, { ap: 0.25 }],
  '踢踏舞': [{ as: 0.8, mobility: 0.55, ad: 0.4, crit: 0.25 }, { ap: 0.35, enchanter: 0.3 }],
  '灵巧': [{ as: 0.95, ad: 0.45, crit: 0.4, skill: 0.2 }, {}],
  '大力': [{ ad: 0.95, as: 0.35, crit: 0.3, skill: 0.25 }, {}],
  '万用瞄准镜': [{ ranged: 0.9, as: 0.35, ad: 0.3, ap: 0.25, crit: 0.15 }, {}],
  '更万用的瞄准镜': [{ ranged: 0.9, as: 0.4, ad: 0.3, ap: 0.25, crit: 0.15 }, {}],
  '最万用的瞄准镜': [{ ranged: 0.95, as: 0.4, ad: 0.35, ap: 0.3, crit: 0.15 }, {}],
  '侵蚀': [{ skill: 0.45, as: 0.4, tank: 0.3, ap: 0.25, ad: 0.25 }, {}],
  '俯冲轰炸': [{ tank: 0.3, engage: 0.3, melee: 0.2 }, {}],
  '最终都市列车': [{ tank: 0.3, engage: 0.3, melee: 0.2 }, {}],
  '鲨鱼诱饵': [{ tank: 0.35, engage: 0.35, enchanter: 0.15 }, {}],
  '潘朵拉的盒子': [{}, {}],
};


// 第二批人工校准：通用规则容易误判成万金油或维度太窄的海克斯
Object.assign(OVERRIDES, {
  '艾卡西亚的陷落': [{ tank: 0.95, hpstack: 0.5, engage: 0.4, bruiser: 0.35 }, { ap: 0.35, ad: 0.3, crit: 0.55, as: 0.35, enchanter: 0.35 }],
  '沃格勒特的巫师帽': [{ ap: 0.95, skill: 0.5, enchanter: 0.25 }, { ad: 0.5, as: 0.4, crit: 0.45 }],
  '地形专家': [{ skill: 0.7, ap: 0.4, ad: 0.3, tank: 0.1 }, {}],
  '邦！': [{ skill: 0.65, as: 0.35, ad: 0.25, ap: 0.25 }, {}],
  '狙神飞星': [{ skill: 0.75, ap: 0.45, ad: 0.45, execute: 0.2 }, { as: 0.25, crit: 0.25, tank: 0.15 }],
  '反冲': [{ skill: 0.75, ap: 0.4, ad: 0.35 }, { tank: 0.2 }],
  '三重射击': [{ skill: 0.75, ap: 0.4, ad: 0.35 }, {}],
  '回力OK镖': [{ as: 0.5, ad: 0.35, skill: 0.35, ranged: 0.15 }, { ap: 0.15 }],
  '利刃华尔兹': [{ ad: 0.35, as: 0.35, skill: 0.3, execute: 0.25, mobility: 0.2 }, {}],
  '海克斯科技龙魂': [{ skill: 0.5, as: 0.4, ad: 0.35, ap: 0.25, execute: 0.15 }, {}],
  '可靠武器': [{ skill: 0.75, ap: 0.35, ad: 0.35 }, {}],
  '多重射击': [{ skill: 0.8, ap: 0.4, ad: 0.35 }, {}],
  '转得我眩晕了': [{ mobility: 0.55, engage: 0.3, skill: 0.2 }, {}],
  '牙仙子': [{ ad: 0.4, ap: 0.4, skill: 0.35, execute: 0.3, as: 0.2 }, {}],
  '叠角龙': [{ hpstack: 0.85, tank: 0.35, skill: 0.15 }, { ad: 0.3, as: 0.25, crit: 0.3, ap: 0.3, enchanter: 0.25 }],
  '循环往复': [{ skill: 0.85, ap: 0.3, ad: 0.3, enchanter: 0.3 }, {}],
  '海洋龙魂': [{ tank: 0.35, ap: 0.3, ad: 0.3, skill: 0.25, sustain: 0.3 }, {}],
  '火狐': [{ skill: 0.45, ap: 0.4, ad: 0.25, execute: 0.15 }, {}],
  '夺金': [{ skill: 0.35, as: 0.35, ap: 0.25, ad: 0.25, execute: 0.2 }, {}],
  '濒死悟道': [{ tank: 0.5, bruiser: 0.4, engage: 0.3, sustain: 0.25, ap: 0.15, ad: 0.15 }, {}],
  '炽烈黎明': [{ skill: 0.55, enchanter: 0.45, ap: 0.3, tank: 0.15 }, {}],
  '翻倍时间': [{ skill: 0.7, ap: 0.55, mana: 0.5 }, { ad: 0.25, as: 0.2 }],
  '单曲红人': [{ skill: 0.9, ap: 0.5, enchanter: 0.4, mana: 0.15 }, { ad: 0.2 }],
  '死之舞': [{ mobility: 0.45, execute: 0.35, ad: 0.25, ap: 0.25, skill: 0.25 }, {}],
  '超负荷': [{ skill: 0.9, ap: 0.45, ad: 0.35 }, { tank: 0.2 }],
  '前进时间到': [{ skill: 0.65, mobility: 0.55, ap: 0.3, ad: 0.25, tank: 0.2 }, {}],
  '面包和奶酪': [{ skill: 0.85, ap: 0.3, ad: 0.3, enchanter: 0.25 }, {}],
  '面包和黄油': [{ skill: 0.85, ap: 0.3, ad: 0.3, enchanter: 0.25 }, {}],
  '面包和果酱': [{ skill: 0.85, ap: 0.3, ad: 0.3, enchanter: 0.25 }, {}],
  '深红钴蓝闪光': [{ skill: 0.8, ap: 0.5, as: 0.25, ad: 0.2 }, {}],
  '急速之追求': [{ skill: 0.8, ap: 0.3, ad: 0.3, enchanter: 0.2 }, {}],
  '吵闹鬼': [{ tank: 0.25, ap: 0.2, ad: 0.2, skill: 0.15, enchanter: 0.15 }, {}],
  '威能之追求': [{ skill: 0.8, ap: 0.35, ad: 0.35, enchanter: 0.2 }, {}],
  '闪闪现现': [{ mobility: 0.45, skill: 0.3, engage: 0.25 }, {}],
  '黄铜爆音': [{ engage: 0.4, ap: 0.3, tank: 0.2, skill: 0.2 }, {}],
  '惊惧': [{ skill: 0.75, engage: 0.45, tank: 0.3, ap: 0.3, enchanter: 0.15 }, {}],
  '快步': [{ mobility: 0.85, skill: 0.5, ap: 0.35, ad: 0.3, tank: 0.2 }, {}],
  '登峰造极境': [{ skill: 0.85, execute: 0.6, ap: 0.4, ad: 0.4 }, {}],
});

// 兜底：没有任何关键词命中的海克斯按「万金油」处理，契合度取中性 0.5，交由版本强度决定
export function classifyAugment(aug) {
  const name = aug.name;
  if (OVERRIDES[name]) {
    const [profile, avoid] = OVERRIDES[name];
    return { profile: clean(profile), avoid: clean(avoid), universal: Object.keys(profile).length === 0 };
  }
  const profile = {};
  const text = aug.desc || '';
  for (const [re, weights] of KEYWORD_RULES) {
    if (!re.test(text)) continue;
    for (const [k, w] of Object.entries(weights)) profile[k] = Math.min(1, (profile[k] || 0) + w);
  }
  const cleaned = clean(profile);
  return { profile: cleaned, avoid: {}, universal: Object.keys(cleaned).length === 0 };
}

function clean(obj) {
  const out = {};
  for (const k of TRAIT_KEYS) {
    if (obj[k] && obj[k] > 0) out[k] = Number(Math.min(1, obj[k]).toFixed(3));
  }
  return out;
}
