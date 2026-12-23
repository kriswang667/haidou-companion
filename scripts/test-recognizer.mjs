// 自动识别自测（纯文本匹配 + 负样本始终运行；本地存在实拍参考图时再跑 OCR 断言）
// 用法: node scripts/test-recognizer.mjs
// 说明: 实拍参考截图含游戏内画面，不随仓库分发；如需完整回归，把 2560×1440 的三选一截图
//       放到 calib/ref-3choice-2557x1437.png（预期识别：火上浇油 / 急速之追求 / 鼓声暴起 低音轰鸣）。
import assert from 'node:assert';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { PNG } = require('pngjs');
const rec = require('../src/recognizer.js');

// 1) 纯文本匹配
const m1 = rec.matchName('急通之追求');
assert.strictEqual(m1.name, '急速之追求', '1 个错字也要匹配到 急速之追求');
const m2 = rec.matchName('火上浇油伤宝');
assert.strictEqual(m2.name, '火上浇油');
const m3 = rec.matchName('鼓声暴起低音轰鸣');
assert.strictEqual(m3.name, '鼓声暴起 低音轰鸣');
assert.ok(m1.score >= 0.55 && m1.score < 1, '模糊分应在 0.55~1 之间: ' + m1.score);
console.log('✓ 文本匹配:', '急通之追求→' + m1.name + '(' + m1.score + ')', '| 火上浇油伤宝→' + m2.name + '(' + m2.score + ')');

// 2) 实拍识别（需要本地参考图）
const REF = 'calib/ref-3choice-2557x1437.png';
if (fs.existsSync(REF)) {
  const t0 = Date.now();
  const res = await rec.recognizeFile(REF);
  console.log('OCR 结果:', JSON.stringify(res.cards.map((c) => ({ n: c.name, ocr: c.ocr, s: c.score, conf: c.conf }))), (Date.now() - t0) + 'ms');
  assert.strictEqual(res.ok, true, '应识别成功');
  assert.strictEqual(res.cards.length, 3, '应找到 3 张卡');
  assert.deepStrictEqual(res.cards.map((c) => c.name), ['火上浇油', '急速之追求', '鼓声暴起 低音轰鸣']);
  assert.ok(res.cards.every((c) => c.score >= 0.55));

  // 4) 重复识别（worker 预热后的耗时）
  const t1 = Date.now();
  const res2 = await rec.recognizeFile(REF);
  console.log('第二次识别:', (Date.now() - t1) + 'ms', res2.cards.map((c) => c.name).join(' / '));
  assert.strictEqual(res2.ok, true);
  assert.deepStrictEqual(res2.cards.map((c) => c.name), ['火上浇油', '急速之追求', '鼓声暴起 低音轰鸣']);
} else {
  console.log('⚠ 未找到本地参考截图 ' + REF + '，已跳过实拍 OCR 断言（文本匹配与负样本仍会验证）');
}

// 3) 非三选一画面不应误报（纯黑 + 噪点）
const blank = new PNG({ width: 2560, height: 1440 });
for (let i = 0; i < blank.data.length; i += 4) { blank.data[i] = 20 + ((i * 7) % 30); blank.data[i + 1] = 25; blank.data[i + 2] = 40; blank.data[i + 3] = 255; }
const neg = await rec.recognizePng(blank);
assert.strictEqual(neg.ok, false, '空白画面不应识别为三选一');

await rec.shutdown();
console.log('test-recognizer: all assertions passed');
