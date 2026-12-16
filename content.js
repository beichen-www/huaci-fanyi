/* 划词翻译 — 内容脚本
 * 职责：监听选区、显示小图标、显示译文卡片、朗读、复制。
 * 关键点：所有 UI 放在 Shadow DOM 里，页面 CSS 影响不到，反过来也不污染页面。
 */
(() => {
  if (window.__HCFY_LOADED__) return;
  window.__HCFY_LOADED__ = true;

  const HOST_ID = '__huaci_fanyi_host__';
  const MAX_LEN = 2000;
  const MIN_LEN = 1;

  let host = null;
  let shadow = null;
  let trigger = null;
  let card = null;
  let currentText = '';
  let reqSeq = 0;

  /* ---------------- 样式（隔离在 Shadow DOM 内） ---------------- */
  const CSS = `
    * { box-sizing: border-box; margin: 0; padding: 0; }
    .trigger {
      position: fixed; width: 28px; height: 28px; border-radius: 8px;
      background: linear-gradient(135deg,#4d6bfe,#7b5cff); color: #fff;
      display: flex; align-items: center; justify-content: center;
      font: 700 13px/1 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif;
      cursor: pointer; pointer-events: auto; user-select: none;
      box-shadow: 0 3px 10px rgba(77,107,254,.45);
      transition: transform .12s ease;
    }
    .trigger:hover { transform: scale(1.12); }
    .trigger:active { transform: scale(.95); }

    .card {
      position: fixed; width: 384px; max-width: calc(100vw - 20px);
      background: #fff; color: #1f2328; border-radius: 12px;
      box-shadow: 0 10px 36px rgba(0,0,0,.2), 0 0 0 1px rgba(0,0,0,.05);
      pointer-events: auto; overflow: hidden;
      font: 14px/1.68 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;
    }
    .head {
      display: flex; align-items: center; gap: 8px;
      padding: 9px 12px; background: #f6f7f9; border-bottom: 1px solid #e8eaed;
    }
    .dot { width: 7px; height: 7px; border-radius: 50%; background: #4d6bfe; flex: 0 0 auto; }
    .meta {
      font-size: 11.5px; color: #6b7280; letter-spacing: .02em;
      flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .close {
      border: 0; background: none; cursor: pointer; color: #9aa0a6;
      font-size: 17px; line-height: 1; padding: 2px 4px; border-radius: 4px; flex: 0 0 auto;
    }
    .close:hover { background: #e8eaed; color: #1f2328; }

    .body { padding: 13px 14px; white-space: pre-wrap; word-break: break-word; }
    .body.loading { color: #6b7280; display: flex; align-items: center; gap: 8px; }
    .spinner {
      width: 13px; height: 13px; border: 2px solid #d7dbff; border-top-color: #4d6bfe;
      border-radius: 50%; animation: spin .7s linear infinite; flex: 0 0 auto;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    .body.err { color: #b42318; background: #fef3f2; }

    .origin {
      margin: 0 14px; padding: 9px 10px; background: #fafbfc; border-radius: 8px;
      border-left: 3px solid #dfe3e8; color: #6b7280; font-size: 12.5px;
      max-height: 96px; overflow: auto; white-space: pre-wrap; word-break: break-word;
    }
    .foot {
      display: flex; gap: 8px; padding: 11px 14px 13px;
    }
    .btn {
      flex: 1; padding: 7px 0; border: 1px solid #dfe3e8; background: #fff;
      border-radius: 7px; cursor: pointer; font-size: 12.5px; color: #43454a;
      font-family: inherit; transition: all .12s;
    }
    .btn:hover { background: #eef1ff; border-color: #4d6bfe; color: #4d6bfe; }
    .btn:active { transform: scale(.98); }
    .hidden { display: none !important; }
  `;

  /* ---------------- 初始化容器 ---------------- */
  function ensureHost() {
    if (host && host.isConnected) return;
    host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText =
      'all:initial;position:fixed;left:0;top:0;width:0;height:0;' +
      'pointer-events:none;z-index:2147483647;';
    shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    shadow.appendChild(style);
    document.documentElement.appendChild(host);
  }

  /* ---------------- 取当前选中文本（含输入框） ---------------- */
  function getSelectedText() {
    const ae = document.activeElement;
    if (ae && (ae.tagName === 'TEXTAREA' ||
        (ae.tagName === 'INPUT' && /^(text|search|url|tel)$/i.test(ae.type)))) {
      try {
        const s = ae.value.slice(ae.selectionStart, ae.selectionEnd);
        if (s && s.trim()) return s;
      } catch (e) { /* ignore */ }
    }
    const sel = window.getSelection();
    const t = sel ? sel.toString() : '';
    return t && t.trim() ? t : '';
  }

  /* ---------------- 定位：自动避让视口边缘 ---------------- */
  function place(el, x, y, offset) {
    offset = offset || 10;
    el.style.left = '0px';
    el.style.top = '0px';
    el.style.visibility = 'hidden';
    const r = el.getBoundingClientRect();
    let left = x + offset;
    let top = y + offset;
    if (left + r.width > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - r.width - 8);
    }
    if (top + r.height > window.innerHeight - 8) {
      top = Math.max(8, y - r.height - offset);
    }
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    el.style.visibility = 'visible';
  }

  /* ---------------- 小图标 ---------------- */
  function showTrigger(x, y) {
    ensureHost();
    hideCard();
    if (!trigger) {
      trigger = document.createElement('div');
      trigger.className = 'trigger';
      trigger.textContent = '译';
      trigger.title = '翻译选中文字（Alt+T）';
      trigger.addEventListener('mousedown', (e) => e.preventDefault());
      trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        doTranslate();
      });
      shadow.appendChild(trigger);
    }
    trigger.classList.remove('hidden');
    place(trigger, x, y, 8);
  }

  function hideTrigger() {
    if (trigger) trigger.classList.add('hidden');
  }

  /* ---------------- 译文卡片 ---------------- */
  function buildCard() {
    card = document.createElement('div');
    card.className = 'card hidden';
    card.innerHTML = `
      <div class="head">
        <span class="dot"></span>
        <span class="meta">翻译中</span>
        <button class="close" title="关闭 (Esc)">×</button>
      </div>
      <div class="body loading"><span class="spinner"></span><span class="txt">正在翻译…</span></div>
      <div class="origin hidden"></div>
      <div class="foot hidden">
        <button class="btn" data-act="copy">复制译文</button>
        <button class="btn" data-act="speak">朗读</button>
      </div>`;

    card.addEventListener('mousedown', (e) => e.stopPropagation());
    card.addEventListener('click', (e) => {
      const act = e.target && e.target.dataset && e.target.dataset.act;
      if (e.target.classList.contains('close')) { hideCard(); return; }
      if (act === 'copy') copyText(card.querySelector('.body .txt').textContent);
      if (act === 'speak') speak(card.querySelector('.body .txt').textContent);
    });
    shadow.appendChild(card);
  }

  function hideCard() {
    if (card) card.classList.add('hidden');
  }

  function copyText(text) {
    if (!text) return;
    navigator.clipboard.writeText(text).then(() => {
      const btn = card.querySelector('[data-act="copy"]');
      const old = btn.textContent;
      btn.textContent = '已复制 ✓';
      setTimeout(() => { btn.textContent = old; }, 1200);
    }).catch(() => {
      // 某些页面禁用了 clipboard API，用老办法兜底
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0;';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    });
  }

  function speak(text) {
    if (!('speechSynthesis' in window) || !text) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.slice(0, 500));
    // 含中文用中文音色，否则英文
    u.lang = /[\u4e00-\u9fa5]/.test(text) ? 'zh-CN' : 'en-US';
    u.rate = 0.95;
    window.speechSynthesis.speak(u);
  }

  /* ---------------- 与后台通信 ---------------- */
  function sendMessage(msg) {
    return new Promise((resolve, reject) => {
      if (!chrome.runtime || !chrome.runtime.id) {
        reject(new Error('扩展已重载，请刷新页面后再试'));
        return;
      }
      chrome.runtime.sendMessage(msg, (res) => {
        const err = chrome.runtime.lastError;
        if (err) reject(new Error(err.message));
        else resolve(res);
      });
    });
  }

  /* ---------------- 主流程 ---------------- */
  async function doTranslate() {
    const text = currentText;
    if (!text) return;

    hideTrigger();
    ensureHost();
    if (!card) buildCard();

    const bodyEl = card.querySelector('.body');
    const txtEl = card.querySelector('.body .txt');
    const originEl = card.querySelector('.origin');
    const footEl = card.querySelector('.foot');
    const metaEl = card.querySelector('.meta');

    card.classList.remove('hidden');
    bodyEl.className = 'body loading';
    bodyEl.innerHTML = '<span class="spinner"></span><span class="txt">正在翻译…</span>';
    originEl.classList.add('hidden');
    footEl.classList.add('hidden');
    metaEl.textContent = '翻译中';

    place(card, lastX, lastY, 10);

    const mySeq = ++reqSeq;
    try {
      const res = await sendMessage({ type: 'translate', text });
      if (mySeq !== reqSeq) return; // 已被新请求覆盖
      if (!res || !res.ok) throw new Error((res && res.error) || '翻译失败');

      bodyEl.className = 'body';
      bodyEl.innerHTML = '<span class="txt"></span>';
      bodyEl.querySelector('.txt').textContent = res.text;

      originEl.textContent = text.length > 300 ? text.slice(0, 300) + '…' : text;
      originEl.classList.remove('hidden');
      footEl.classList.remove('hidden');
      metaEl.textContent = res.provider + (res.cached ? ' · 缓存' : '');
    } catch (e) {
      if (mySeq !== reqSeq) return;
      bodyEl.className = 'body err';
      bodyEl.innerHTML = '<span class="txt"></span>';
      bodyEl.querySelector('.txt').textContent = '出错：' + e.message;
      metaEl.textContent = '失败';
    }
    // 高度变了，重新贴边
    place(card, lastX, lastY, 10);
  }

  /* ---------------- 事件绑定 ---------------- */
  let lastX = 0;
  let lastY = 0;

  document.addEventListener('mouseup', (e) => {
    if (host && (e.target === host || e.composedPath().includes(host))) return;
    lastX = e.clientX;
    lastY = e.clientY;

    setTimeout(() => {
      const text = getSelectedText();
      if (!text || text.length < MIN_LEN) { hideTrigger(); return; }
      currentText = text.slice(0, MAX_LEN);
      showTrigger(lastX, lastY);
    }, 10);
  }, true);

  // 点空白处收起
  document.addEventListener('mousedown', (e) => {
    if (host && e.composedPath().includes(host)) return;
    hideTrigger();
    hideCard();
  }, true);

  // Alt + T 直接翻译
  document.addEventListener('keydown', (e) => {
    if (e.altKey && (e.key === 't' || e.key === 'T')) {
      const text = getSelectedText();
      if (!text) return;
      e.preventDefault();
      currentText = text.slice(0, MAX_LEN);
      const sel = window.getSelection();
      if (sel && sel.rangeCount) {
        const r = sel.getRangeAt(0).getBoundingClientRect();
        lastX = r.left + r.width / 2;
        lastY = r.bottom;
      }
      doTranslate();
    }
    if (e.key === 'Escape') { hideTrigger(); hideCard(); }
  }, true);

  // 滚动时收起图标（卡片保留，方便对照原文）
  window.addEventListener('scroll', () => hideTrigger(), { passive: true, capture: true });

  // 右键可选：选中后右键菜单里也能翻译（这里不注册菜单，保持轻量）
})();