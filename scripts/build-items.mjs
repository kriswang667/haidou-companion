// 构建第三步「辅助出装」所需装备数据：从 Data Dragon item.json 过滤海克斯大乱斗可用装备，
// 按属性/标签/效果文本生成收益画像，下载图标，输出 data/items.js|json。
// 用法：node scripts/build-items.mjs [--no-icons]
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = path.join(ROOT, 'raw', 'items_16.24.1_zh.json');
const OUT_JS = path.join(ROOT, 'data', 'items.js');
const OUT_JSON = path.join(ROOT, 'data', 'items.json');
const ICON_DIR = path.join(ROOT, 'assets', 'items');
const NO_ICONS = process.argv.includes('--no-icons');
const PATCH = '16.24';
const SRC_VER = '16.24.1';

const raw = JSON.parse(fs.readFileSync(RAW, 'utf8'));
const all = raw.data;

const clamp01 = (n) => Math.max(0, Math.min(1, n));
const round3 = (n) => Math.round(clamp01(n) * 1000) / 1000;
const strip = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const BOOT_IDS = ['3006', '3008', '3009', '3020', '3047', '3111', '3117', '3158'];
const STARTER_IDS = ['2051', '3112', '3177', '3184'];

// 升级形态（大天使→炽天使、魔宗→魔切）不重复列入成装池
const EXCLUDE_COMPLETED = new Set(['3040', '3042']);

// 少量人工画像补丁：基础规则算不准的（辅助/坦克/特效类）
const OVERRIDE = {
  2065: { enchanter: 0.82, engage: 0.55, skill: 0.62, ap: 0.35, tank: 0.25, mana: 0.45, mobility: 0.25 },
  3107: { enchanter: 0.95, tank: 0.2, skill: 0.6, ap: 0.22, mana: 0.5 },
  3222: { enchanter: 0.9, tank: 0.25, skill: 0.55, mana: 0.45 },
  3050: { tank: 0.72, engage: 0.75, bruiser: 0.35, skill: 0.45, ap: 0.18, mana: 0.25, enchanter: 0.25 },
  3109: { tank: 0.85, engage: 0.55, bruiser: 0.45, sustain: 0.35, hpstack: 0.2 },
  3190: { tank: 0.85, engage: 0.78, enchanter: 0.4, skill: 0.35 },
  3504: { enchanter: 0.96, ap: 0.42, skill: 0.5, as: 0.2, mana: 0.4 },
  6616: { enchanter: 0.96, ap: 0.48, skill: 0.6, mana: 0.4, mobility: 0.15 },
  6617: { enchanter: 0.95, ap: 0.4, skill: 0.6, tank: 0.2, sustain: 0.4, mana: 0.4 },
  6620: { enchanter: 0.92, ap: 0.5, skill: 0.6, mana: 0.4, sustain: 0.25 },
  6621: { enchanter: 0.95, ap: 0.55, skill: 0.65, mana: 0.4 },
  2524: { tank: 0.72, engage: 0.55, enchanter: 0.3, skill: 0.5, as: 0.35, mobility: 0.2 },
  2501: { tank: 0.78, hpstack: 0.85, bruiser: 0.62, ad: 0.18, sustain: 0.35, skill: 0.25 },
  3084: { tank: 0.9, hpstack: 1, bruiser: 0.5, sustain: 0.3, skill: 0.15 },
  3083: { tank: 0.95, hpstack: 0.72, sustain: 0.55, bruiser: 0.35, skill: 0.15 },
  6665: { tank: 0.95, engage: 0.55, bruiser: 0.45, skill: 0.35, sustain: 0.3 },
  3068: { tank: 0.9, bruiser: 0.5, skill: 0.3, hpstack: 0.3 },
  3075: { tank: 0.9, bruiser: 0.35, hpstack: 0.3 },
  2502: { tank: 0.86, bruiser: 0.5, skill: 0.45, sustain: 0.4, hpstack: 0.35 },
  2504: { tank: 0.88, bruiser: 0.35, sustain: 0.35, hpstack: 0.3 },
  4401: { tank: 0.9, bruiser: 0.45, mobility: 0.35, sustain: 0.25 },
  3065: { tank: 0.85, bruiser: 0.45, sustain: 0.5, skill: 0.35, enchanter: 0.2 },
  8020: { tank: 0.82, ap: 0.3, skill: 0.35, engage: 0.35, enchanter: 0.15 },
  3110: { tank: 0.92, engage: 0.35, mana: 0.35, skill: 0.3 },
  3143: { tank: 0.92, bruiser: 0.35, engage: 0.3, hpstack: 0.3 },
  3742: { tank: 0.88, bruiser: 0.5, mobility: 0.35, sustain: 0.2 },
  6662: { tank: 0.82, skill: 0.55, ap: 0.3, engage: 0.3, mana: 0.3 },
  3116: { ap: 0.62, tank: 0.35, skill: 0.4, hpstack: 0.3, engage: 0.2 },
  6631: { bruiser: 0.62, ad: 0.45, tank: 0.35, engage: 0.4, skill: 0.35, mobility: 0.25 },
  6610: { bruiser: 0.72, ad: 0.55, tank: 0.35, skill: 0.5, sustain: 0.35 },
  3073: { bruiser: 0.68, ad: 0.55, as: 0.4, tank: 0.25, skill: 0.45 },
  3053: { bruiser: 0.68, ad: 0.5, tank: 0.5, sustain: 0.3, skill: 0.35 },
  6333: { bruiser: 0.65, ad: 0.5, tank: 0.35, skill: 0.4, sustain: 0.3 },
  2517: { bruiser: 0.62, ad: 0.5, sustain: 0.55, skill: 0.5, tank: 0.3 },
  3161: { bruiser: 0.55, ad: 0.55, skill: 0.65, tank: 0.3 },
  2525: { tank: 0.8, bruiser: 0.45, engage: 0.35, sustain: 0.3, hpstack: 0.3 },
  8010: { ap: 0.55, skill: 0.5, tank: 0.35, execute: 0.25 },
  2503: { ap: 0.5, skill: 0.55, mana: 0.5, sustain: 0.2, execute: 0.2 },
  2510: { ap: 0.35, as: 0.45, tank: 0.4, skill: 0.4, sustain: 0.25 },
  2530: { enchanter: 0.8, engage: 0.35, skill: 0.6, tank: 0.3, mana: 0.45 },
  4633: { ap: 0.55, tank: 0.4, skill: 0.5, sustain: 0.45, bruiser: 0.25 },
  4005: { enchanter: 0.68, ap: 0.45, skill: 0.65, mana: 0.45, engage: 0.3 },
  3146: { ap: 0.45, ad: 0.45, skill: 0.45, sustain: 0.45, execute: 0.25 },
  123430: { ap: 0.55, crit: 0.5, skill: 0.45, mobility: 0.2 },
  124011: { enchanter: 0.72, ap: 0.45, as: 0.4, tank: 0.25, skill: 0.45 },
  126697: { ad: 0.55, skill: 0.55, execute: 0.45, mobility: 0.2 },
};

const FLAG_IDS = {
  antiheal: ['3033', '3165', '3075', '6609', '3011', '3133', '3222'],
  antitank: ['3153', '3036', '3071', '3135', '6653', '4645', '3033', '3137', '6694', '3302', '8010', '3042'],
  vsAD: ['3143', '3742', '3110', '3075', '6662', '3047'],
  vsAP: ['4401', '3065', '8020', '3102', '3091', '3156', '2504', '6664', '3111', '3190'],
  protect: ['3157', '3102', '3139', '3156', '6673', '3053', '3222', '3190', '3143', '3065', '6665'],
};

function classify(id, it) {
  const s = it.stats || {};
  const tags = it.tags || [];
  const desc = strip(it.description);
  const hp = s.FlatHPPoolMod || 0, ad = s.FlatPhysicalDamageMod || 0, ap = s.FlatMagicDamageMod || 0;
  const asP = s.PercentAttackSpeedMod || 0, crit = s.FlatCritChanceMod || 0;
  const armor = s.FlatArmorMod || 0, mr = s.FlatSpellBlockMod || 0, mana = s.FlatMPPoolMod || 0;
  const ls = s.PercentLifeStealMod || 0, msP = s.PercentMovementSpeedMod || 0, hpReg = s.FlatHPRegenMod || 0;
  const has = (t) => tags.includes(t);
  const ahM = desc.match(/(\d+)\s*技能急速/);
  const ah = ahM ? Number(ahM[1]) : ((has('AbilityHaste') || has('CooldownReduction')) ? 15 : 0);
  const healPower = /治疗和护盾强度/.test(desc);
  const onhit = has('OnHit');
  const aura = has('Aura');
  const active = has('Active');
  const armorpen = has('ArmorPenetration') || /穿甲|护甲穿透/.test(desc);
  const magicpen = has('MagicPenetration') || /法术穿透/.test(desc);
  const slow = has('Slow');
  const tenacity = has('Tenacity') || /韧性/.test(desc);
  const antihealDesc = /重伤/.test(desc);
  const hpScaling = /%最大生命值|最大生命值.*?(造成|伤害)|额外生命值/.test(desc);
  const manaRegen = has('ManaRegen') || /基础法力回复/.test(desc);
  const shieldHeal = /治疗|护盾/.test(desc);

  const p = {};
  p.ad = ad / 70 + (armorpen ? 0.12 : 0);
  p.ap = ap / 100 + (magicpen ? 0.12 : 0);
  p.as = asP / 0.45 + (onhit ? 0.25 : 0);
  p.crit = (crit / 0.25) * 0.95;
  p.skill = ah / 45 * 0.65 + (ap > 0 ? 0.15 : 0) + (ad >= 35 ? 0.1 : 0) + (onhit ? 0.08 : 0) + (mana > 0 ? 0.08 : 0);
  p.tank = hp / 450 * 0.45 + armor / 65 * 0.32 + mr / 55 * 0.32 + (aura ? 0.06 : 0);
  p.bruiser = (hp >= 300 && ad >= 30 ? 0.62 : 0) + (hp >= 300 && asP >= 0.2 ? 0.28 : 0) + (hp >= 300 && onhit ? 0.12 : 0) + (ls > 0 ? 0.15 : 0) + (ah >= 15 && hp >= 300 ? 0.1 : 0);
  p.enchanter = (healPower ? 0.55 : 0) + (manaRegen ? 0.18 : 0) + (healPower && ap >= 25 ? 0.22 : 0) + (aura && ap >= 20 ? 0.1 : 0) + (shieldHeal && ap >= 20 ? 0.08 : 0);
  p.engage = (aura ? 0.3 : 0) + (active && (hp + armor + mr >= 350) ? 0.25 : 0) + (tenacity ? 0.15 : 0) + (slow ? 0.12 : 0);
  p.mana = mana / 500 * 0.85 + (manaRegen ? 0.15 : 0);
  p.mobility = msP / 0.08 * 0.65 + (has('NonbootsMovement') ? 0.3 : 0) + (active ? 0.05 : 0);
  p.sustain = ls / 0.12 * 0.65 + (has('SpellVamp') ? 0.3 : 0) + (hpReg >= 4 ? 0.12 : 0) + (/治疗|回复/.test(desc) ? 0.08 : 0);
  p.execute = (crit > 0 ? 0.3 : 0) + (armorpen || magicpen ? 0.35 : 0) + (/击杀|处决|低于.*生命|残血/.test(desc) ? 0.2 : 0);
  p.hpstack = (hp >= 500 ? 0.5 : 0) + (/最大生命值|永久.*生命|生命值.*提升/.test(desc) ? 0.4 : 0);

  for (const k of Object.keys(p)) p[k] = round3(p[k]);
  if (OVERRIDE[id]) for (const [k, v] of Object.entries(OVERRIDE[id])) p[k] = round3(v);

  const flags = [];
  if (antihealDesc || FLAG_IDS.antiheal.includes(id)) flags.push('antiheal');
  // 自身按最大生命值加成的装备（心之钢/狂徒等）不算「打坦」装
  const selfScaling = ['3084', '3083', '2501', '4633'].includes(id);
  if ((armorpen || magicpen || (hpScaling && !selfScaling) || FLAG_IDS.antitank.includes(id)) && !selfScaling) flags.push('antitank');
  if (armor >= 45 || FLAG_IDS.vsAD.includes(id)) flags.push('vsAD');
  if (mr >= 45 || FLAG_IDS.vsAP.includes(id)) flags.push('vsAP');
  if (FLAG_IDS.protect.includes(id)) flags.push('protect');
  for (const k of Object.keys(p)) if (p[k] <= 0.001) delete p[k];
  return { profile: p, flags };
}

function download(url, dest) {
  return new Promise((resolve) => {
    const req = https.get(url, { timeout: 20000 }, (res) => {
      if (res.statusCode !== 200) { res.resume(); return resolve(false); }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        try { fs.writeFileSync(dest, Buffer.concat(chunks)); resolve(true); } catch (e) { resolve(false); }
      });
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

function makeItem(id, it, kind) {
  const { profile, flags } = classify(id, it);
  return {
    id: Number(id), name: it.name, price: it.gold ? it.gold.total : 0,
    kind, tags: it.tags || [], desc: strip(it.description).slice(0, 260),
    icon: 'assets/items/' + id + '.png',
    profile, flags,
    _img: it.image ? it.image.full : id + '.png',
  };
}

const boots = BOOT_IDS.map((id) => makeItem(id, all[id], 'boots')).filter((x) => x.id);
const starters = STARTER_IDS.map((id) => makeItem(id, all[id], 'starter')).filter((x) => x.id);
const completed = Object.entries(all)
  .filter(([id, it]) => {
    const n = Number(id);
    if (!it.gold || !it.gold.purchasable || it.gold.total < 1900) return false;
    if (!it.maps || !it.maps['12']) return false;
    if (n >= 70000 && n < 120000) return false; // 77xxxx/22xxxx 等模式重复或旧版装备
    if (String(id).length >= 6) return false;
    if (EXCLUDE_COMPLETED.has(id)) return false;
    if ((it.tags || []).some((t) => ['Boots', 'Consumable', 'Lane', 'Jungle'].includes(t))) return false;
    if ((it.into || []).length) return false; // 组件不列入成装池
    return true;
  })
  .map(([id, it]) => makeItem(id, it, 'completed'))
  .sort((a, b) => a.price - b.price);

async function main() {
  const items = { boots, starters, completed };
  let n = 0;
  if (!NO_ICONS) {
    fs.mkdirSync(ICON_DIR, { recursive: true });
    const list = [...boots, ...starters, ...completed];
    const queue = list.slice();
    const worker = async () => {
      while (queue.length) {
        const x = queue.shift();
        const dest = path.join(ICON_DIR, x.id + '.png');
        if (fs.existsSync(dest) && fs.statSync(dest).size > 500) { n++; continue; }
        const ok = await download('https://ddragon.leagueoflegends.com/cdn/' + SRC_VER + '/img/item/' + x._img, dest);
        if (ok) n++;
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
  }
  for (const arr of [boots, starters, completed]) for (const x of arr) delete x._img;
  const out = { patch: PATCH, sourceVersion: SRC_VER, sourceDate: new Date().toISOString().slice(0, 10), ...items };
  fs.writeFileSync(OUT_JSON, JSON.stringify(out, null, 1));
  fs.writeFileSync(OUT_JS, '// 自动生成：node scripts/build-items.mjs（Data Dragon ' + SRC_VER + '，Patch ' + PATCH + '）\nwindow.HD_ITEMS = ' + JSON.stringify(out) + ';\n');
  console.log(`items: boots ${boots.length}, starters ${starters.length}, completed ${completed.length}, icons ${n}`);
}

main();
