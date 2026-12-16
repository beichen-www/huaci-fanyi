/* 抓取任意程序的选中文字：
 * 备份剪贴板 → 清空剪贴板 → 模拟 Ctrl+C → 轮询读取 → 还原剪贴板
 * 先清空是为了区分"应用没有选中内容"和"剪贴板里本来就有旧文本"。
 * Electron 45 的 clipboard 已改为异步 W3C 风格（ClipboardItem）。
 */
const { clipboard, ClipboardItem } = require('electron');
const { uIOhook, UiohookKey } = require('uiohook-napi');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MOD_KEYS = new Set([
  UiohookKey.Ctrl, UiohookKey.CtrlRight, UiohookKey.Alt, UiohookKey.AltRight,
  UiohookKey.Shift, UiohookKey.ShiftRight, UiohookKey.Meta, UiohookKey.MetaRight
]);
const heldMods = new Set();
uIOhook.on('keydown', (e) => { if (MOD_KEYS.has(e.keycode)) heldMods.add(e.keycode); });
uIOhook.on('keyup', (e) => { if (MOD_KEYS.has(e.keycode)) heldMods.delete(e.keycode); });

// Alt+T 触发时 Alt 往往还没抬起，此时注入的 Ctrl+C 会被系统当成 Ctrl+Alt+C 而复制失败
async function waitModifiersReleased() {
  for (let i = 0; i < 30 && heldMods.size; i++) await sleep(20);
  for (const k of heldMods) {
    try { uIOhook.keyToggle(k, 'up'); } catch (e) { /* ignore */ }
  }
  heldMods.clear();
}

async function backupClipboard() {
  const snapshot = [];
  try {
    const items = await clipboard.read();
    for (const item of items) {
      const data = {};
      for (const type of item.types) {
        try {
          const v = await item.getType(type);
          data[type] = v instanceof Blob ? Buffer.from(await v.arrayBuffer()) : v;
        } catch (e) { /* 跳过读不出的格式 */ }
      }
      if (Object.keys(data).length) snapshot.push(data);
    }
  } catch (e) {
    snapshot.length = 0;
  }
  return snapshot;
}

async function restoreClipboard(snapshot) {
  try {
    if (!snapshot || !snapshot.length) { clipboard.clear(); return; }
    const items = snapshot.map((data) => {
      const payload = {};
      for (const [type, v] of Object.entries(data)) {
        payload[type] = Buffer.isBuffer(v) ? new Blob([v], { type }) : v;
      }
      return new ClipboardItem(payload);
    });
    await clipboard.write(items);
  } catch (e) {
    console.error('[capture] 还原剪贴板失败，退回纯文本:', e.message);
    try {
      const raw = snapshot && snapshot[0] && snapshot[0]['text/plain'];
      clipboard.clear();
      if (raw) {
        await clipboard.writeText(Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw));
      }
    } catch (e2) { /* ignore */ }
  }
}

async function captureSelectedText() {
  const backup = await backupClipboard();
  try {
    await clipboard.writeText('');
    await waitModifiersReleased();
    uIOhook.keyTap(UiohookKey.C, [UiohookKey.Ctrl]);
    // 部分程序复制较慢（VS Code / 浏览器），最多等约 600ms
    for (let i = 0; i < 20; i++) {
      await sleep(30);
      let t = '';
      try { t = await clipboard.readText(); } catch (e) { /* ignore */ }
      if (typeof t === 'string' && t.trim()) return t;
    }
    return '';
  } finally {
    await sleep(15);
    await restoreClipboard(backup);
  }
}

module.exports = { captureSelectedText };
