/* 本地持久化：设置 + 翻译缓存，存在 userData/huaci-data.json */
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const DEFAULTS = {
  provider: 'mymemory',      // mymemory | deepseek | google
  target: 'zh-CN',
  deepseekKey: '',
  deepseekModel: 'deepseek-chat',
  mymemoryEmail: '',
  enabled: true,
  appFilterMode: 'blacklist',   // all | whitelist | blacklist
  appList: ['explorer.exe']     // 触发「译」按钮的应用程序 exe 名，不区分大小写
};

const CACHE_PREFIX = 'cache:';
const CACHE_MAX = 600;

let file = null;
let data = null;

function load() {
  if (data) return data;
  file = path.join(app.getPath('userData'), 'huaci-data.json');
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    data = {};
  }
  data.settings = Object.assign({}, DEFAULTS, data.settings || {});
  const s = data.settings;
  if (!['all', 'whitelist', 'blacklist'].includes(s.appFilterMode)) s.appFilterMode = 'all';
  if (!Array.isArray(s.appList)) s.appList = [];
  s.appList = s.appList.map((x) => String(x).trim()).filter(Boolean);
  data.cache = data.cache && typeof data.cache === 'object' ? data.cache : {};
  return data;
}

function persist() {
  try {
    fs.writeFileSync(file, JSON.stringify(data));
  } catch (e) {
    console.error('[store] 写入失败:', e.message);
  }
}

function getSettings() {
  return Object.assign({}, load().settings);
}

function saveSettings(patch) {
  const d = load();
  d.settings = Object.assign({}, DEFAULTS, d.settings, patch || {});
  persist();
  return Object.assign({}, d.settings);
}

function cacheGet(key) {
  const v = load().cache[CACHE_PREFIX + key];
  return typeof v === 'string' ? v : null;
}

function cacheSet(key, value) {
  const d = load();
  d.cache[CACHE_PREFIX + key] = value;
  const keys = Object.keys(d.cache);
  if (keys.length > CACHE_MAX) {
    const drop = keys.slice(0, Math.floor(keys.length / 2));
    for (const k of drop) delete d.cache[k];
  }
  persist();
}

function cacheClear() {
  const d = load();
  const n = Object.keys(d.cache).length;
  d.cache = {};
  persist();
  return n;
}

module.exports = { DEFAULTS, getSettings, saveSettings, cacheGet, cacheSet, cacheClear };
