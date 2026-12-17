/* 设置页逻辑 */
const DEFAULTS = {
  provider: 'mymemory',
  target: 'zh-CN',
  deepseekKey: '',
  deepseekModel: 'deepseek-chat',
  mymemoryEmail: '',
  enabled: true,
  appFilterMode: 'all',
  appList: []
};

const $ = (id) => document.getElementById(id);

let appList = [];

function tip(msg, type) {
  const el = $('tip');
  el.textContent = msg;
  el.className = type || '';
  if (type === 'ok') setTimeout(() => { el.textContent = ''; el.className = ''; }, 3000);
}

function paintProvider(p) {
  document.querySelectorAll('.radio').forEach(r => {
    r.classList.toggle('on', r.dataset.provider === p);
  });
  $('dsPanel').style.display = p === 'deepseek' ? '' : 'none';
  $('mmPanel').style.display = p === 'mymemory' ? '' : 'none';
}

function renderAppList() {
  const ul = $('appList');
  ul.textContent = '';
  if (!appList.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = '列表为空';
    ul.appendChild(li);
    return;
  }
  appList.forEach((name) => {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.textContent = name;
    const del = document.createElement('button');
    del.className = 'del';
    del.title = '删除';
    del.textContent = '×';
    del.addEventListener('click', () => {
      appList = appList.filter((n) => n !== name);
      renderAppList();
    });
    li.append(span, del);
    ul.appendChild(li);
  });
}

function appExists(exe) {
  const low = exe.toLowerCase();
  return appList.some((n) => {
    const m = n.toLowerCase();
    return m === low || (low.endsWith('.exe') && !m.includes('.') && m + '.exe' === low);
  });
}

async function load() {
  const saved = await window.hcfy.getSettings();
  const s = Object.assign({}, DEFAULTS, saved || {});
  paintProvider(s.provider);
  $('target').value = s.target;
  $('enabled').value = s.enabled ? '1' : '0';
  $('deepseekKey').value = s.deepseekKey || '';
  $('deepseekModel').value = s.deepseekModel || 'deepseek-chat';
  $('mymemoryEmail').value = s.mymemoryEmail || '';
  $('appMode').value = s.appFilterMode || 'all';
  appList = (Array.isArray(s.appList) ? s.appList : []).slice();
  renderAppList();
}

function collect() {
  const on = document.querySelector('.radio.on');
  return {
    provider: on ? on.dataset.provider : 'mymemory',
    target: $('target').value,
    enabled: $('enabled').value === '1',
    deepseekKey: $('deepseekKey').value.trim(),
    deepseekModel: $('deepseekModel').value.trim() || 'deepseek-chat',
    mymemoryEmail: $('mymemoryEmail').value.trim(),
    appFilterMode: $('appMode').value,
    appList: appList.slice()
  };
}

document.querySelectorAll('.radio').forEach(r => {
  r.addEventListener('click', () => paintProvider(r.dataset.provider));
});

$('save').addEventListener('click', async () => {
  const s = collect();
  if (s.provider === 'deepseek' && !s.deepseekKey) {
    tip('选了 DeepSeek 就必须填 API Key', 'err');
    return;
  }
  await window.hcfy.saveSettings(s);
  tip('已保存 ✓ 立即生效', 'ok');
});

$('test').addEventListener('click', async () => {
  const s = collect();
  if (s.provider === 'deepseek' && !s.deepseekKey) {
    tip('选了 DeepSeek 就必须填 API Key', 'err');
    return;
  }
  await window.hcfy.saveSettings(s);
  tip('测试中…', '');
  try {
    const res = await window.hcfy.testTranslate();
    if (res && res.ok) tip(`${res.provider} 成功：${res.text.slice(0, 30)}`, 'ok');
    else tip('失败：' + ((res && res.error) || '未知错误'), 'err');
  } catch (e) {
    tip('测试失败：' + (e.message || e), 'err');
  }
});

$('clear').addEventListener('click', async () => {
  try {
    const removed = await window.hcfy.clearCache();
    tip('已清空 ' + (removed || 0) + ' 条缓存', 'ok');
  } catch (e) {
    tip('清空失败', 'err');
  }
});

$('detectApp').addEventListener('click', async () => {
  const btn = $('detectApp');
  const tipEl = $('detectTip');
  if (btn.disabled) return;
  btn.disabled = true;
  tipEl.textContent = '3 秒内切换到目标应用…';
  await new Promise((r) => setTimeout(r, 3000));
  try {
    const exe = await window.hcfy.getForegroundExe();
    if (!exe) {
      tipEl.textContent = '没检测到程序名，请再试一次';
      return;
    }
    if (appExists(exe)) {
      tipEl.textContent = exe + ' 已在列表中';
      return;
    }
    appList.push(exe);
    renderAppList();
    tipEl.textContent = '已加入 ' + exe + '，点「保存设置」生效';
  } catch (e) {
    tipEl.textContent = '检测失败：' + (e.message || e);
  } finally {
    btn.disabled = false;
  }
});

load();
