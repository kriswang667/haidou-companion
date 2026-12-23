// 解析逻辑自测：node scripts/test-lcu.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert';
const require = createRequire(import.meta.url);
const { parseClientArgs, championFromSession, normName } = require('../src/lcu.js');

const cmd = '"C:/Riot Games/League of Legends/LeagueClientUx.exe" "--respawn-command=LeagueClient.exe" "--app-port=51234" "--remoting-auth-token=ab_Cd-123XYZ" "--locale=zh_CN"';
const creds = parseClientArgs(cmd);
assert.deepStrictEqual(creds, { port: 51234, token: 'ab_Cd-123XYZ' });
assert.strictEqual(parseClientArgs('nothing here'), null);

// 海斗：随机到英雄后 myTeam[].championId 直接有值
assert.strictEqual(championFromSession({ localPlayerCellId: 2, myTeam: [{ cellId: 2, championId: 145 }, { cellId: 1, championId: 1 }], actions: [] }), 145);
// 普通选人：还在选人动作里
assert.strictEqual(championFromSession({ localPlayerCellId: 2, myTeam: [{ cellId: 2, championId: 0 }], actions: [[{ actorCellId: 2, type: 'pick', championId: 103, completed: false }]] }), 103);
// 预选意图兜底
assert.strictEqual(championFromSession({ localPlayerCellId: 2, myTeam: [{ cellId: 2, championId: 0, championPickIntent: 22 }], actions: [] }), 22);
assert.strictEqual(championFromSession(null), null);

assert.strictEqual(normName('FiddleSticks'), 'fiddlesticks');
assert.strictEqual(normName("Kai'Sa"), 'kaisa');

// ---- 对局内（LCDS）英雄识别：中文名必须保留，不能归一成空串 ----
const { loadChampionIndex, rawChampionKey, championIdFromLcdsPlayer } = require('../src/lcu.js');
const champs = require('../data/champions.json');
const index = loadChampionIndex();
assert.strictEqual(champs.length, 173);
assert.ok(!index.byName.has(''), '空键不能占位（之前所有中文名都归一成空串，串号到佐伊）');
for (const c of champs) {
  assert.strictEqual(index.byName.get(normName(c.name)), c.id, '中文名映射: ' + c.name);
  assert.strictEqual(index.byName.get(normName(c.id)), c.id, '英文名映射: ' + c.id);
  assert.strictEqual(index.byKey.get(Number(c.key)), c.id, '数值 key 映射: ' + c.key);
}
// 复现并锁住本次问题：纳亚菲利（950）被认成佐伊（142）
assert.strictEqual(normName('纳亚菲利'), '纳亚菲利');
assert.strictEqual(normName('佐伊'), '佐伊');
assert.strictEqual(index.byKey.get(950), 'Naafiri');
assert.strictEqual(rawChampionKey('game_character_displayname_Naafiri'), 'Naafiri');
assert.strictEqual(rawChampionKey(''), null);
assert.deepStrictEqual(
  championIdFromLcdsPlayer(index, { championName: '纳亚菲利', rawChampionName: 'game_character_displayname_Naafiri' }),
  { championId: 'Naafiri', matchedBy: 'raw:Naafiri' });
// raw 字段缺失时，仅凭本地化中文名也要认对
assert.deepStrictEqual(championIdFromLcdsPlayer(index, { championName: '纳亚菲利' }),
  { championId: 'Naafiri', matchedBy: 'name:纳亚菲利' });
assert.deepStrictEqual(championIdFromLcdsPlayer(index, { championName: '佐伊' }),
  { championId: 'Zoe', matchedBy: 'name:佐伊' });
// 认不出来就返回 null，绝不乱认成别人
assert.deepStrictEqual(championIdFromLcdsPlayer(index, { championName: '', rawChampionName: '' }),
  { championId: null, matchedBy: null });
assert.deepStrictEqual(championIdFromLcdsPlayer(index, null), { championId: null, matchedBy: null });
// 带间隔号的英雄两种写法都能对上
const sol = champs.find((c) => c.name.includes('索尔'));
assert.ok(sol);
assert.strictEqual(championIdFromLcdsPlayer(index, { championName: sol.name }).championId, sol.id);
assert.strictEqual(championIdFromLcdsPlayer(index, { championName: sol.name.replace(/[·\s]/g, '') }).championId, sol.id);
console.log('test-lcu: all assertions passed');
