'use strict';
// 快速截屏封装：
//   优先用 node-screenshots（原生 DXGI/GDI，2560×1440 约 30ms，异步不阻塞主线程）；
//   失败时退回 Electron desktopCapturer（约 1.5s，较慢但可用）。
const { PNG } = require('pngjs');

let ns = null;
try { ns = require('node-screenshots'); } catch (e) { ns = null; }

function monitorForDisplay(display) {
  if (!ns) return null;
  try {
    const mons = ns.Monitor.all();
    if (!mons || !mons.length) return null;
    const b = (display && display.bounds) || { x: 0, y: 0 };
    let hit = mons.find((m) => m.x() === Math.round(b.x) && m.y() === Math.round(b.y));
    if (!hit) hit = mons.find((m) => m.isPrimary());
    return hit || mons[0];
  } catch (e) { return null; }
}

// 返回 { width, height, data }（RGBA Buffer），可直接给 recognizer 用
async function grabRaw(display) {
  const mon = monitorForDisplay(display);
  if (mon) {
    const img = await mon.captureImage();
    const data = img.toRawSync();
    return { width: img.width, height: img.height, data, source: 'ns' };
  }
  return null;
}

// 返回 PNG Buffer（Alt+C 保存用）
async function grabPng(display) {
  const mon = monitorForDisplay(display);
  if (mon) {
    const img = await mon.captureImage();
    if (typeof img.toPngSync === 'function') return img.toPngSync();
    const png = new PNG({ width: img.width, height: img.height });
    const raw = img.toRawSync();
    raw.copy(png.data);
    return PNG.sync.write(png);
  }
  return null;
}

function available() { return !!ns; }

module.exports = { grabRaw, grabPng, available };
