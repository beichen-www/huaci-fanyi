/* 划词翻译 · 桌面版主进程
 * 职责：托盘常驻、全局鼠标钩子（检测拖选）、全局快捷键、译文卡片窗口、设置窗口。
 */
const path = require('path');
const {
  app, BrowserWindow, Tray, Menu, clipboard, screen, ipcMain,
  globalShortcut, shell, nativeImage, Notification
} = require('electron');
const { uIOhook, UiohookKey } = require('uiohook-napi');
const store = require('./store');
const translator = require('./translator');
const capture = require('./capture');

const ROOT = path.join(__dirname, '..');
const PRELOAD = path.join(__dirname, 'preload.js');

let isDesktopForeground = () => false;
let getForegroundExe = () => '';
try {
  const koffi = require('koffi');
  const user32 = koffi.load('user32.dll');
  const kernel32 = koffi.load('kernel32.dll');
  const GetForegroundWindow = user32.func('void* __stdcall GetForegroundWindow()');
  const GetClassNameW = user32.func('int __stdcall GetClassNameW(void* hwnd, void* buf, int max)');
  const GetWindowThreadProcessId = user32.func('int __stdcall GetWindowThreadProcessId(void* hwnd, void* outPid)');
  const OpenProcess = kernel32.func('void* __stdcall OpenProcess(uint32 access, int inherit, uint32 pid)');
  const QueryFullProcessImageNameW = kernel32.func('int __stdcall QueryFullProcessImageNameW(void* proc, uint32 flags, void* buf, void* sizePtr)');
  const CloseHandle = kernel32.func('int __stdcall CloseHandle(void* h)');
  const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

  isDesktopForeground = () => {
    try {
      const h = GetForegroundWindow();
      if (!h) return false;
      const buf = Buffer.alloc(512);
      const n = GetClassNameW(h, buf, 256);
      if (n <= 0) return false;
      const cls = buf.toString('ucs2', 0, n * 2);
      return cls === 'Progman' || cls === 'WorkerW';
    } catch (e) { return false; }
  };

  getForegroundExe = () => {
    try {
      const h = GetForegroundWindow();
      if (!h) return '';
      const pidBuf = Buffer.alloc(4);
      if (!GetWindowThreadProcessId(h, pidBuf)) return '';
      const pid = pidBuf.readUInt32LE(0);
      if (!pid) return '';
      const proc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
      if (!proc) return '';
      try {
        const sizeBuf = Buffer.alloc(4);
        sizeBuf.writeUInt32LE(1024, 0);
        const nameBuf = Buffer.alloc(2048);
        if (!QueryFullProcessImageNameW(proc, 0, nameBuf, sizeBuf)) return '';
        const chars = Math.min(sizeBuf.readUInt32LE(0), 1024);
        const full = nameBuf.toString('ucs2', 0, chars * 2);
        return full.split(/[\\/]/).pop() || '';
      } finally {
        CloseHandle(proc);
      }
    } catch (e) { return ''; }
  };
} catch (e) { /* 拿不到前台窗口信息时退化为不拦截、不过滤 */ }

const CARD_WIDTH = 424;   // 384px 卡片 + 两侧各 20px 透明留白（放阴影）
const CARD_MIN_H = 120;
const MAX_LEN = 2000;
const TRIGGER_SIZE = 44;

let tray = null;
let optionsWin = null;
let cardWin = null;
let triggerWin = null;

let hookStarted = false;
let quitting = false;
let downInfo = null;
let pendingTrigger = null;

let cardAnchor = null;
let cardHeight = 180;
let seq = 0;

/* ---------------- 窗口 ---------------- */
function createCardWindow() {
  cardWin = new BrowserWindow({
    width: CARD_WIDTH,
    height: cardHeight,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    hasShadow: false,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });
  cardWin.setAlwaysOnTop(true, 'screen-saver');
  cardWin.on('blur', () => {
    if (cardWin && !cardWin.isDestroyed() && cardWin.isVisible()) hideCard();
  });
  cardWin.on('close', (e) => {
    if (!quitting) { e.preventDefault(); hideCard(); }
  });
  cardWin.loadFile(path.join(__dirname, 'windows/card.html'));
}

function createTriggerWindow() {
  triggerWin = new BrowserWindow({
    width: TRIGGER_SIZE,
    height: TRIGGER_SIZE,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,   // 点了不抢焦点，源程序的选区保持高亮
    show: false,
    hasShadow: false,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  triggerWin.setAlwaysOnTop(true, 'screen-saver');
  triggerWin.loadFile(path.join(__dirname, 'windows/trigger.html'));
}

function openOptions() {
  hideCard();
  hideTrigger();
  if (optionsWin && !optionsWin.isDestroyed()) {
    if (optionsWin.isMinimized()) optionsWin.restore();
    optionsWin.show();
    optionsWin.focus();
    return;
  }
  optionsWin = new BrowserWindow({
    width: 720,
    height: 780,
    minWidth: 560,
    minHeight: 520,
    title: '划词翻译 · 设置',
    icon: path.join(ROOT, 'assets/icon.png'),
    backgroundColor: '#f6f7f9',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  optionsWin.setMenuBarVisibility(false);
  optionsWin.once('ready-to-show', () => optionsWin.show());
  optionsWin.on('closed', () => { optionsWin = null; });
  optionsWin.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  optionsWin.loadFile(path.join(__dirname, 'windows/options.html'));
}

/* ---------------- 卡片显示 / 定位 ---------------- */
function sendCard(state, payload) {
  if (cardWin && !cardWin.isDestroyed()) {
    cardWin.webContents.send('card:state', { state, payload: payload || {} });
  }
}

function placeCard(anchor, height) {
  if (!cardWin || cardWin.isDestroyed() || !anchor) return;
  const display = screen.getDisplayNearestPoint(anchor);
  const wa = display.workArea;
  const gap = 4;
  const w = CARD_WIDTH;
  const h = height;

  let x = anchor.x + gap;
  let y = anchor.y + gap;
  if (x + w > wa.x + wa.width) x = anchor.x - w - gap;
  if (y + h > wa.y + wa.height) y = anchor.y - h - gap;
  x = Math.max(wa.x, Math.min(x, wa.x + wa.width - w));
  y = Math.max(wa.y, Math.min(y, wa.y + wa.height - h));

  cardWin.setBounds({ x: Math.round(x), y: Math.round(y), width: w, height: Math.round(h) });
}

function showCardAt(anchor, state, payload) {
  if (!cardWin || cardWin.isDestroyed()) return;
  cardAnchor = { x: Math.round(anchor.x), y: Math.round(anchor.y) };
  cardHeight = 180;
  placeCard(cardAnchor, cardHeight);
  sendCard(state, payload);
  cardWin.showInactive();
  cardWin.moveTop();
}

function hideCard() {
  if (cardWin && !cardWin.isDestroyed() && cardWin.isVisible()) cardWin.hide();
  cardAnchor = null;
}

function hideTrigger() {
  if (triggerWin && !triggerWin.isDestroyed() && triggerWin.isVisible()) triggerWin.hide();
}

function showTriggerAtCursor() {
  if (!triggerWin || triggerWin.isDestroyed()) return;
  hideCard();
  const pt = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(pt);
  const wa = display.workArea;
  const gap = 10;
  let x = pt.x + gap;
  let y = pt.y + gap;
  if (x + TRIGGER_SIZE > wa.x + wa.width - 4) x = pt.x - TRIGGER_SIZE - gap;
  if (y + TRIGGER_SIZE > wa.y + wa.height - 4) y = pt.y - TRIGGER_SIZE - gap;
  x = Math.max(wa.x + 2, Math.min(x, wa.x + wa.width - TRIGGER_SIZE - 2));
  y = Math.max(wa.y + 2, Math.min(y, wa.y + wa.height - TRIGGER_SIZE - 2));
  triggerWin.setBounds({ x: Math.round(x), y: Math.round(y), width: TRIGGER_SIZE, height: TRIGGER_SIZE });
  triggerWin.showInactive();
  triggerWin.moveTop();   // 其它置顶窗口之上（showInactive 不保证 z 序）
}

/* ---------------- 主流程：抓选区 → 翻译 → 出卡片 ---------------- */
async function translateFlow(anchor) {
  hideTrigger();
  const mySeq = ++seq;

  if (!store.getSettings().enabled) {
    showCardAt(anchor, 'error', { message: '翻译已暂停，可在托盘菜单恢复' });
    return;
  }

  showCardAt(anchor, 'loading');

  const raw = await capture.captureSelectedText();
  if (mySeq !== seq) return;
  if (!raw || !raw.trim()) {
    sendCard('error', { message: '没有获取到选中文字，请重新选中后再试' });
    return;
  }

  const text = raw.trim().slice(0, MAX_LEN);
  let res;
  try {
    res = await translator.translate(text);
  } catch (e) {
    res = { ok: false, error: e.message || String(e) };
  }
  if (mySeq !== seq) return;

  if (res && res.ok) {
    sendCard('result', { text: res.text, provider: res.provider, cached: res.cached, origin: text });
  } else {
    sendCard('error', { message: (res && res.error) || '翻译失败', origin: text });
  }
}

/* ---------------- 全局钩子 ---------------- */
function pointInBounds(b, p) {
  return p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
}

function overOwnWindows(p) {
  for (const w of [cardWin, triggerWin, optionsWin]) {
    if (w && !w.isDestroyed() && w.isVisible() && pointInBounds(w.getBounds(), p)) return true;
  }
  return false;
}

function onMouseDown(e) {
  if (pendingTrigger) { clearTimeout(pendingTrigger); pendingTrigger = null; }
  const pt = screen.getCursorScreenPoint();
  // 钩子偶尔会把一次按下重复上报，按下期间忽略后续 down
  const now = Date.now();
  if (downInfo && now - downInfo.t > 3000) downInfo = null;
  if (!downInfo) downInfo = { x: e.x, y: e.y, button: e.button, pt, t: now };

  if (cardWin && !cardWin.isDestroyed() && cardWin.isVisible() && !pointInBounds(cardWin.getBounds(), pt)) hideCard();
  if (triggerWin && !triggerWin.isDestroyed() && triggerWin.isVisible() && !pointInBounds(triggerWin.getBounds(), pt)) hideTrigger();
}

// 按设置的触发范围过滤：黑名单/白名单匹配前台程序 exe 名
function appAllowed() {
  const s = store.getSettings();
  const mode = s.appFilterMode || 'all';
  if (mode === 'all') return true;
  const exe = (getForegroundExe() || '').toLowerCase();
  if (!exe) return mode !== 'whitelist';   // 拿不到进程名：白名单下宁可不弹，黑名单下放行
  const list = (Array.isArray(s.appList) ? s.appList : [])
    .map((n) => String(n).trim().toLowerCase())
    .filter(Boolean);
  const hit = list.includes(exe) || list.some((n) => !n.includes('.') && n + '.exe' === exe);
  return mode === 'whitelist' ? hit : !hit;
}

function onMouseUp(e) {
  const info = downInfo;
  downInfo = null;
  if (!info || e.button !== 1 || info.button !== 1) return;   // 只认鼠标左键
  if (!store.getSettings().enabled) return;

  const pt = screen.getCursorScreenPoint();
  if (overOwnWindows(pt) || overOwnWindows(info.pt)) return;   // 在我们自己的窗口里操作，不弹「译」

  const dist = Math.hypot(e.x - info.x, e.y - info.y);
  if (dist < 6) return;                 // 只认拖选划词，单击/双击不弹「译」
  if (isDesktopForeground()) return;    // 在桌面上框选不弹「译」
  if (!appAllowed()) return;            // 不在触发范围内的应用不弹「译」

  // 等源程序把选区更新完
  pendingTrigger = setTimeout(() => {
    pendingTrigger = null;
    showTriggerAtCursor();
  }, 20);
}

function onKeyDown(e) {
  if (e.keycode === UiohookKey.Escape) {
    hideTrigger();
    hideCard();
  }
}

function startHook() {
  if (hookStarted) return;
  try {
    uIOhook.on('mousedown', onMouseDown);
    uIOhook.on('mouseup', onMouseUp);
    uIOhook.on('keydown', onKeyDown);
    uIOhook.start();
    hookStarted = true;
  } catch (e) {
    console.error('[hook] 全局钩子启动失败:', e.message || e);
  }
}

function stopHook() {
  if (!hookStarted) return;
  hookStarted = false;
  try {
    uIOhook.removeListener('mousedown', onMouseDown);
    uIOhook.removeListener('mouseup', onMouseUp);
    uIOhook.removeListener('keydown', onKeyDown);
    uIOhook.stop();
  } catch (e) { /* ignore */ }
}

/* ---------------- 托盘 ---------------- */
function refreshTrayMenu() {
  if (!tray) return;
  const enabled = store.getSettings().enabled !== false;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '划词翻译', enabled: false },
    { type: 'separator' },
    {
      label: '启用划词翻译',
      type: 'checkbox',
      checked: enabled,
      click: (item) => {
        store.saveSettings({ enabled: item.checked });
        setImmediate(refreshTrayMenu);
      }
    },
    { label: '设置…', click: () => openOptions() },
    {
      label: '清空缓存',
      click: () => { store.cacheClear(); setImmediate(refreshTrayMenu); }
    },
    { type: 'separator' },
    { label: '退出', click: () => { quitting = true; app.quit(); } }
  ]));
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(ROOT, 'assets/tray.png'));
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
  tray.setToolTip('划词翻译 · 拖选文字后点「译」或按 Alt+T');
  tray.on('click', () => openOptions());
  refreshTrayMenu();
}

/* ---------------- IPC ---------------- */
function setupIpc() {
  ipcMain.handle('settings:get', () => store.getSettings());

  ipcMain.handle('foreground:getExe', () => getForegroundExe());

  ipcMain.handle('settings:save', (_e, s) => {
    const saved = store.saveSettings(s);
    refreshTrayMenu();
    return saved;
  });

  ipcMain.handle('cache:clear', () => store.cacheClear());

  ipcMain.handle('translate:test', async () => {
    try {
      return await translator.translate('Hello, world. This is a translation test.');
    } catch (e) {
      return { ok: false, error: e.message || String(e) };
    }
  });

  ipcMain.on('card:resize', (_e, height) => {
    if (!cardWin || cardWin.isDestroyed() || !cardAnchor) return;
    const display = screen.getDisplayNearestPoint(cardAnchor);
    const maxH = Math.max(CARD_MIN_H, display.workArea.height - 8);
    const h = Math.max(CARD_MIN_H, Math.min(Math.round(Number(height) || 0), maxH));
    if (h === cardHeight) return;
    cardHeight = h;
    placeCard(cardAnchor, h);
  });

  ipcMain.on('card:hide', () => hideCard());

  ipcMain.handle('card:copy', async (_e, text) => {
    try { await clipboard.writeText(String(text || '')); return true; } catch (e) { return false; }
  });

  ipcMain.on('trigger:click', () => {
    translateFlow(screen.getCursorScreenPoint());
  });
}

/* ---------------- 生命周期 ---------------- */
function registerHotkey() {
  const ok = globalShortcut.register('Alt+T', () => {
    hideTrigger();
    translateFlow(screen.getCursorScreenPoint());
  });
  if (!ok) console.warn('[hotkey] Alt+T 注册失败，可能被其他程序占用');
}

function notifyStarted() {
  if (!Notification.isSupported()) return;
  try {
    new Notification({
      title: '划词翻译已在后台运行',
      body: '拖选文字后点「译」或按 Alt+T；点击托盘图标可打开设置',
      icon: path.join(ROOT, 'assets/icon.png'),
      silent: true
    }).show();
  } catch (e) { /* ignore */ }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => openOptions());

  app.whenReady().then(() => {
    if (process.platform === 'win32') app.setAppUserModelId('local.huaci.fanyi');
    setupIpc();
    createTray();
    createCardWindow();
    createTriggerWindow();
    registerHotkey();
    startHook();

    if (process.argv.includes('--settings')) openOptions();
    if (!process.argv.includes('--silent')) notifyStarted();
  });
}

// 关掉设置窗口不退出，托盘常驻
app.on('window-all-closed', () => {});

app.on('before-quit', () => { quitting = true; });

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stopHook();
  if (tray) { tray.destroy(); tray = null; }
});
