/* 弹窗逻辑 */
const $ = (id) => document.getElementById(id);

const LANG = {
  'zh-CN': '简体中文', 'zh-TW': '繁体中文', 'en': '英语', 'ja': '日语',
  'ko': '韩语', 'fr': '法语', 'de': '德语', 'ru': '俄语'
};

function providerName(p) {
  if (p === 'deepseek') return 'DeepSeek';
  if (p === 'google') return 'Google';
  return 'MyMemory';
}

async function refresh() {
  const { settings } = await chrome.storage.local.get('settings');
  const s = settings || { provider: 'mymemory', target: 'zh-CN', enabled: true };
  $('provider').textContent = providerName(s.provider);
  $('target').textContent = LANG[s.target] || s.target;
  $('state').textContent = s.enabled === false ? '已暂停' : '运行中';
}

$('openOptions').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
  window.close();
});

$('toggle').addEventListener('click', async () => {
  const { settings } = await chrome.storage.local.get('settings');
  const s = Object.assign({ provider: 'google', target: 'zh-CN', enabled: true }, settings || {});
  s.enabled = s.enabled === false;
  await chrome.storage.local.set({ settings: s });
  await refresh();
  // 提示需要刷新页面才生效的情况
  $('state').textContent = s.enabled ? '运行中（刷新页面生效）' : '已暂停（刷新页面生效）';
});

$('clear').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'clearCache' }, (res) => {
    $('state').textContent = res && res.ok ? `已清 ${res.removed} 条` : '清空失败';
  });
});

refresh();