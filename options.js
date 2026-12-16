/* 设置页逻辑 */
const DEFAULTS = {
  provider: 'mymemory',
  target: 'zh-CN',
  deepseekKey: '',
  deepseekModel: 'deepseek-chat',
  mymemoryEmail: '',
  enabled: true
};

const $ = (id) => document.getElementById(id);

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

async function load() {
  const { settings } = await chrome.storage.local.get('settings');
  const s = Object.assign({}, DEFAULTS, settings || {});
  paintProvider(s.provider);
  $('target').value = s.target;
  $('enabled').value = s.enabled ? '1' : '0';
  $('deepseekKey').value = s.deepseekKey || '';
  $('deepseekModel').value = s.deepseekModel || 'deepseek-chat';
  $('mymemoryEmail').value = s.mymemoryEmail || '';
}

function collect() {
  const on = document.querySelector('.radio.on');
  return {
    provider: on ? on.dataset.provider : 'mymemory',
    target: $('target').value,
    enabled: $('enabled').value === '1',
    deepseekKey: $('deepseekKey').value.trim(),
    deepseekModel: $('deepseekModel').value.trim() || 'deepseek-chat',
    mymemoryEmail: $('mymemoryEmail').value.trim()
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
  await chrome.storage.local.set({ settings: s });
  tip('已保存 ✓ 刷新页面后生效', 'ok');
});

$('test').addEventListener('click', async () => {
  await chrome.storage.local.set({ settings: collect() });
  tip('测试中…', '');
  chrome.runtime.sendMessage({ type: 'test' }, (res) => {
    if (chrome.runtime.lastError) {
      tip('后台未响应：' + chrome.runtime.lastError.message, 'err');
      return;
    }
    if (res && res.ok) tip(`${res.provider} 成功：${res.text.slice(0, 30)}`, 'ok');
    else tip('失败：' + ((res && res.error) || '未知错误'), 'err');
  });
});

$('clear').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'clearCache' }, (res) => {
    if (res && res.ok) tip('已清空 ' + res.removed + ' 条缓存', 'ok');
    else tip('清空失败', 'err');
  });
});

load();