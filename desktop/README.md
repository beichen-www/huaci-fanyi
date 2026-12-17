# 划词翻译 · 桌面版

浏览器扩展的桌面版，Electron 实现，**全系统划词**：在任意程序里**拖选文字** → 点「译」或按 `Alt + T` → 弹出译文卡片（可在设置里限定触发范围，默认排除资源管理器）。托盘常驻，无后端、无账号，设置与缓存都存在本机。

## 运行

```bash
cd desktop
npm install     # 已装好 node_modules 可跳过
npm start       # 启动（启动后托盘出现蓝色「译」图标，不弹主窗口）
```

> 如果 `npm install` 时 Electron 二进制下载失败（国内网络常见），
> 先 `set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/` 再装，
> 或手动下载 `electron-v45.7.0-win32-x64.zip` 解压到 `node_modules/electron/dist`
> 并把 `electron.exe` 写进 `node_modules/electron/path.txt`。

已打包好的 Windows 产物在 `desktop/dist/`：

| 文件 | 说明 |
|---|---|
| `划词翻译 Setup 1.0.0.exe` | 安装版（NSIS，可选安装目录，创建桌面快捷方式） |
| `划词翻译 1.0.0.exe` | 便携版（免安装，双击即用） |
| `win-unpacked/划词翻译.exe` | 解压版目录，可直接运行 |

重新打包（需联网下载 Electron / NSIS 工具链；国内网络可先设置 `ELECTRON_MIRROR` 与 `ELECTRON_BUILDER_BINARIES_MIRROR` 指向 npmmirror）：

```bash
npm run dist
```

带设置窗口启动（调试用）：`electron . --settings`；静默启动（不弹系统通知）：`electron . --silent`。

## 用法

| 操作 | 效果 |
|---|---|
| 拖选文字 | 光标旁出现蓝色「译」按钮（仅限触发范围内的应用） |
| 点「译」或按 `Alt + T` | 抓取当前选区并翻译，弹出卡片 |
| 卡片「复制译文」 | 写入剪贴板 |
| 卡片「朗读」 | 系统 TTS 朗读（离线可用） |
| `Esc` / 点卡片外任意处 | 关闭卡片和按钮 |
| 左键点托盘图标 | 打开设置窗口 |
| 右键托盘图标 | 启用/暂停划词翻译、设置…、清空缓存、退出 |

## 设置

- **翻译服务**：MyMemory（免 Key，默认）、DeepSeek（需 Key，长句更准）、Google（国内多不通，仅备用）。失败时自动按顺序回退。
- **目标语言**：简中 / 繁中 / 英 / 日 / 韩 / 法 / 德 / 俄。
- **触发范围**：默认「排除列表中的应用」，列表里预置 `explorer.exe`（资源管理器里拖选不弹「译」）。可切换为「所有应用」或「仅列表中的应用」；列表按程序 exe 名匹配，可逐条删除，点「添加当前应用」后 3 秒内切到目标程序即可自动加入。范围只影响「译」按钮，`Alt + T` 始终可用。
- **启用翻译**：总开关，与托盘菜单里的勾选项同步。
- **缓存**：同一段文字再次选中直接秒出，最多保留 600 条，超出自动淘汰旧的。
- 配置保存在 `%APPDATA%\划词翻译\huaci-data.json`，DeepSeek Key 只存本机，不上传任何第三方。

## 实现要点

- `src/main.js`：托盘、全局鼠标/键盘钩子（`uiohook-napi`）、`Alt+T` 全局快捷键、卡片/「译」按钮/设置三个窗口、IPC。拖选按按下-松开位移判定（≥6px），单击/双击一律不触发；用 `koffi` 调 `GetForegroundWindow/GetClassNameW`，在桌面（`Progman`/`WorkerW`）上框选一律不弹「译」，再用 `QueryFullProcessImageNameW` 取前台进程 exe 名，按设置里的触发范围做白名单/黑名单过滤。
- `src/capture.js`：抓选区——备份剪贴板 → 清空 → 注入 `Ctrl+C` → 轮询读取 → 还原剪贴板；会等修饰键松开再注入，避免 `Alt+T` 触发时变成 `Ctrl+Alt+C`。
- `src/translator.js`：三个引擎的请求、语言检测、长文本分段（MyMemory 480 字符/段）、缓存与回退，逻辑与原浏览器扩展一致。
- `src/store.js`：本地 JSON 配置与缓存读写。
- `src/windows/`：卡片（`card.*`）、「译」按钮（`trigger.*`）、设置页（`options.*`）。

「译」按钮窗口是不可激活的置顶小窗（`focusable: false`），点击它不会抢走源程序的焦点和选区高亮；卡片用 `showInactive` 显示，同样不抢焦点。

## 已知限制

- 管理员权限的窗口（任务管理器、以管理员身份运行的程序）抓不到，需要本程序也以管理员身份运行。
- 全屏独占游戏、部分 UWP 应用可能无法触发或复制。
- 抓取依赖模拟 `Ctrl+C`：若源程序禁用了复制或复制极慢，会提示「没有获取到选中文字」。
- 剪贴板会被短暂清空并还原，所有文本/HTML 等格式都会恢复；不保留图片类剪贴板历史。
- 单次翻译上限 2000 字符，超出截断。
- 未做代码签名，首次运行 Windows SmartScreen 可能提示。
