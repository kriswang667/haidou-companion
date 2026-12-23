// 自动生成，请勿手改。运行 node scripts/build-data.mjs 重新生成。
window.HD_SYNERGY = {
 "groups": [
  {
   "id": "onSpell",
   "label": "技能命中触发",
   "weight": 2.4,
   "reason": "技能命中或施放时会各自触发额外效果，多个一起拿会同时生效"
  },
  {
   "id": "onHit",
   "label": "攻击特效体系",
   "weight": 2.6,
   "reason": "都围绕攻击特效与普攻触发，彼此互相放大"
  },
  {
   "id": "critPlan",
   "label": "暴击体系",
   "weight": 1.8,
   "reason": "都在强化暴击路线，暴击率与暴击收益互相放大"
  },
  {
   "id": "ultCore",
   "label": "终极技能强化",
   "weight": 2,
   "reason": "都围绕终极技能做文章，冷却与刷新类效果可以叠加"
  },
  {
   "id": "skillHaste",
   "label": "技能急速叠加",
   "weight": 1.4,
   "reason": "都提供技能急速或按技能急速放大收益"
  },
  {
   "id": "hpTank",
   "label": "堆血与坦度",
   "weight": 2.2,
   "reason": "都吃最大生命值、双抗或体型，坦度收益互相放大"
  },
  {
   "id": "enchanterCore",
   "label": "治疗与护盾联动",
   "weight": 2.2,
   "reason": "都靠治疗或护盾触发额外效果，奶量越大越赚"
  },
  {
   "id": "snowballCore",
   "label": "雪球改装",
   "weight": 2.2,
   "reason": "多个雪球改装效果可以同时生效"
  },
  {
   "id": "gamble",
   "label": "随机强化",
   "weight": 1.5,
   "reason": "都走随机或质变路线，数量越多越容易滚起来"
  },
  {
   "id": "executeCore",
   "label": "击杀滚雪球",
   "weight": 1.6,
   "reason": "都靠参与击杀触发，团战收割时会连锁放大"
  },
  {
   "id": "manaCore",
   "label": "法力值体系",
   "weight": 1.8,
   "reason": "都把法力值当作资源来换收益"
  },
  {
   "id": "burnCore",
   "label": "灼烧与持续伤害",
   "weight": 1.8,
   "reason": "都靠灼烧或持续伤害蹭血，可以同时叠加生效"
  }
 ],
 "pairs": [
  {
   "a": 1204,
   "b": 1152,
   "delta": 5.5,
   "reason": "「叠角龙」让心之钢的永久层数额外获得 100%"
  },
  {
   "a": 1204,
   "b": 1001,
   "delta": 5,
   "reason": "「叠角龙」让泰坦的坚决叠层速度翻倍"
  },
  {
   "a": 1204,
   "b": 1390,
   "delta": 4.5,
   "reason": "「叠角龙」让超凡邪恶每次获得的永久法强翻倍"
  },
  {
   "a": 1204,
   "b": 1375,
   "delta": 4.5,
   "reason": "「叠角龙」让定身提供的永久最大生命值翻倍"
  },
  {
   "a": 1204,
   "b": 2083,
   "delta": 4,
   "reason": "「叠角龙」让牙齿提供的永久穿甲与法穿翻倍"
  },
  {
   "a": 1030,
   "b": 1097,
   "delta": 2.8,
   "reason": "法强越高，尤里卡提供的技能急速就越多"
  },
  {
   "a": 1030,
   "b": 3094,
   "delta": 2.8,
   "reason": "法强越高，尤里卡提供的技能急速就越多"
  },
  {
   "a": 1030,
   "b": 1390,
   "delta": 2.8,
   "reason": "可成长的永久法强会持续放大尤里卡的技能急速"
  },
  {
   "a": 1030,
   "b": 1156,
   "delta": 2.4,
   "reason": "巫师帽体系堆出的高法强能转化成大量技能急速"
  },
  {
   "a": 1311,
   "b": 3051,
   "delta": 3,
   "reason": "「溢流」让法力消耗翻倍，蓝色屏障的护盾随消耗的法力增长"
  },
  {
   "a": 1311,
   "b": 1056,
   "delta": 2.2,
   "reason": "「溢流」按最大法力值放大技能收益，由心及物再把法力转成生命值"
  },
  {
   "a": 1311,
   "b": 3036,
   "delta": 2,
   "reason": "两者都吃最大法力值，蓝量堆得越高收益越大"
  },
  {
   "a": 1004,
   "b": 1048,
   "delta": -2.5,
   "reason": "回归基本功放弃了大招爆发，和纯堆技能暴击的珠光护手方向相悖"
  }
 ],
 "conflicts": [
  {
   "tags": [
    "noUlt",
    "ultCore"
   ],
   "delta": -9,
   "reason": "「回归基本功」让你无法使用终极技能，和围绕大招的海克斯互相拖累"
  },
  {
   "tags": [
    "lowHP",
    "hpTank"
   ],
   "delta": -6.5,
   "reason": "「玻璃大炮」减少 30% 最大生命值，会削弱堆血与坦度类海克斯的收益"
  },
  {
   "tags": [
    "minusDmg",
    "lowHP"
   ],
   "delta": -4,
   "reason": "「星界躯体」降低 10% 伤害，会抵消「玻璃大炮」的增伤"
  },
  {
   "tags": [
    "noMana",
    "manaScale"
   ],
   "delta": -6,
   "reason": "「没法力，没问题」会把装备法力转成法强，让吃法力值收益的海克斯失去基础"
  },
  {
   "tags": [
    "physToMagic",
    "magicToPhys"
   ],
   "delta": -5,
   "reason": "同时拿「物理转魔法」和「魔法转物理」会让两种属性互相转化，两边都吃不满"
  },
  {
   "tags": [
    "pandora",
    "itemQuest"
   ],
   "delta": -5,
   "reason": "「潘朵拉的盒子」会把已有强化随机重铸，依赖装备成型的海克斯可能被换掉"
  },
  {
   "tags": [
    "noUlt",
    "itemQuest"
   ],
   "delta": -2.5,
   "reason": "「回归基本功」让终极九头蛇这类依赖大招的任务海克斯收益下降"
  }
 ]
};
