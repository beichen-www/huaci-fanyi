const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hcfy', {
  // 设置窗口
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (s) => ipcRenderer.invoke('settings:save', s),
  testTranslate: () => ipcRenderer.invoke('translate:test'),
  clearCache: () => ipcRenderer.invoke('cache:clear'),
  getForegroundExe: () => ipcRenderer.invoke('foreground:getExe'),

  // 译文卡片窗口
  cardResize: (height) => ipcRenderer.send('card:resize', height),
  hideCard: () => ipcRenderer.send('card:hide'),
  copyText: (text) => ipcRenderer.invoke('card:copy', text),
  onCardState: (cb) => ipcRenderer.on('card:state', (_e, data) => cb(data)),

  // 「译」小按钮窗口
  triggerClick: () => ipcRenderer.send('trigger:click')
});
