'use strict';
// 辅助脚本：把悬浮窗“以管理员身份重启”。
// 由旧实例以独立进程（detached）拉起，因此旧实例退出后它仍然存活；
// 它会等旧实例彻底退出（释放单实例锁），再请求一次 UAC 启动新的管理员实例。
// 这样不会再出现“新实例拿不到单实例锁立即退出、旧实例也退出 → 闪退”。
const { spawnSync } = require('child_process');

const appDir = process.env.HD_RELAUNCH_APP;
const exe = process.env.HD_RELAUNCH_EXE;
const pid = Number(process.env.HD_RELAUNCH_PID || 0);
const dry = process.env.HD_RELAUNCH_DRY === '1'; // 仅测试用：不弹 UAC

function sleep(ms) {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch (e) { /* 忽略 */ }
}
function alive(p) {
  if (!p) return false;
  try { process.kill(p, 0); return true; } catch (e) { return !!(e && e.code === 'EPERM'); }
}

if (!appDir || !exe) process.exit(2);

// 等旧实例开始并完成退出（最多等 10 秒）
sleep(300);
const deadline = Date.now() + 10000;
while (alive(pid) && Date.now() < deadline) sleep(120);
sleep(200);

const q = (x) => "'" + String(x).replace(/'/g, "''") + "'";
const ps = 'Start-Process -FilePath ' + q(exe)
  + ' -ArgumentList ' + q('"' + appDir + '"')
  + ' -WorkingDirectory ' + q(appDir)
  + (dry ? '' : ' -Verb RunAs');

// 关键：不能把 ELECTRON_RUN_AS_NODE=1 传给新实例，否则它会被当成 Node 运行
const env = Object.assign({}, process.env);
for (const k of Object.keys(env)) {
  if (k === 'ELECTRON_RUN_AS_NODE' || k.indexOf('HD_RELAUNCH_') === 0) delete env[k];
}

const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
  windowsHide: true, timeout: 180000, encoding: 'utf8', env,
});
process.exit(r.status == null ? 1 : r.status);
