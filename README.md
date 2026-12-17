# 本地划词翻译（浏览器扩展）

选中文字 → 点「译」或按 `Alt + T` → 弹出译文卡片。纯本地运行，无后端、无账号。

## 一、安装（2 分钟）

1. Chrome 地址栏输入 `chrome://extensions/`（Edge 是 `edge://extensions/`）
2. 右上角打开 **开发者模式**
3. 点 **加载已解压的扩展程序**，选择本文件夹 `huaci-fanyi`
4. 打开任意网页，选中一段英文，旁边出现蓝色「译」按钮即成功

装完不需要重启浏览器；按钮不出现就 `Ctrl+R` 刷新页面。

## 二、用法

| 操作 | 效果 |
|---|---|
| 选中文字 | 出现「译」按钮 |
| 点「译」或 `Alt + T` | 翻译并弹出卡片 |
| 「复制译文」 | 写入剪贴板 |
| 「朗读」 | 系统 TTS 朗读（浏览器内置，离线可用） |
| `Esc` / 点空白处 | 关闭 |

## 三、三个引擎（本机实测结论）

| 引擎 | 需要 Key | 实测结果 | 建议 |
|---|---|---|---|
| **MyMemory** | 否 | ✅ 可达，2718ms，中英互译正常 | **默认**，装上即用 |
| **DeepSeek** | 是 | ✅ 网络可达（401 仅表示未配 Key） | 长句、技术文档质量最好 |
| **Google 免费端点** | 否 | ❌ 12 秒超时，本网络不通 | 仅作备用，别指望 |

失败会自动降级：`你选的引擎 → MyMemory → DeepSeek(已配Key时) → Google`，卡片标题会标注「（降级）」。

### MyMemory 免费额度

匿名约 5000 字符/天，填邮箱可提到约 5 万字符/天（设置页可填）。超了会提示，切 DeepSeek 即可。

### 配 DeepSeek（推荐长期用）

1. 去 <https://platform.deepseek.com/api_keys> 创建 Key
2. 扩展设置页选 DeepSeek，粘贴 `sk-...`，模型填 `deepseek-chat`
3. 点「测试翻译」验证，显示成功即可

翻译一百万字大约几毛钱，日常划词基本感觉不到消耗。

## 四、文件结构

```
huaci-fanyi/
├── manifest.json     MV3 清单：权限、入口、host_permissions
├── content.js        注入页面：监听选区、画 UI（Shadow DOM 隔离）
├── background.js     Service Worker：跨域请求、缓存、降级调度
├── options.html/js   设置页
├── popup.html/js     点图标的小弹窗
└── README.md
```

## 五、实现要点（也是踩坑记录）

1. **为什么请求放后台**
   content script 跑在页面的源里，受该页 CORS 限制；Service Worker 有 `host_permissions` 才能跨域。内容脚本只发消息。

2. **为什么 UI 放 Shadow DOM**
   直接插 `<div>` 会被网站自己的 CSS 搞变形。Shadow DOM 天然样式隔离，副作用是 `e.target` 会被重定向成宿主元素，判断点击来源要用 `e.composedPath()`。

3. **为什么监听 `mouseup` 而不是 `selectionchange`**
   `selectionchange` 拖选过程高频触发且拿不到鼠标坐标；`mouseup` 一次触发，还带 `clientX/clientY` 用于定位。

4. **`onMessage` 里异步 `sendResponse` 必须 `return true`**
   否则消息通道立刻关闭，前端永远收不到回复。MV3 第一大坑。

5. **缓存 key 用 djb2 哈希**
   原文可能几百字，直接当 key 会让 storage 膨胀。哈希后 8 字符左右，冲突概率对翻译场景可接受。上限 600 条，超了淘汰一半。

6. **MyMemory 必须先判语种再决定 directions**
   它不支持 `auto`。原文已经是中文时若仍传 `|zh-CN` 会返回 null，所以要检测 CJK 占比后反向翻成英文。

7. **MyMemory 单次上限约 500 字符**
   按句子边界切块（`/[^.!?。！？\n]+/`），再逐块请求拼接，不会把单词截断。

## 六、局限

- **只覆盖浏览器内**。桌面软件（VS Code、PDF 阅读器、微信）里选中的文字抓不到。
- 扫描版 PDF 没有文字层，选不中，翻译不了。
- Google 引擎在国内基本不可用，留着只为切换网络时能兜底。
- 设计成"点一下才翻"，不是选中即译，避免打扰正常阅读。想要即译可把 `content.js` 里 `showTrigger` 直接换成 `doTranslate`。

## 七、桌面版（全系统划词）

桌面版已经实现，在 [`desktop/`](desktop/README.md)：Electron 托盘常驻，任意程序里拖选文字 → 点「译」或按 `Alt + T` → 出译文卡片（可设置触发范围，默认排除资源管理器）。运行方式、设置与限制见 [desktop/README.md](desktop/README.md)。

<details>
<summary>当初的选型笔记</summary>

## 八、选型笔记

浏览器扩展管不到桌面程序，两条路：

**方案 A：Electron / Tauri 常驻托盘**（和你现有技术栈一致）

```
全局鼠标钩子（uiohook-napi）
  → 检测"按下拖动 → 松开"
  → 备份剪贴板 → 模拟 Ctrl+C → 读剪贴板 → 还原剪贴板
  → 无边框置顶窗口显示译文
```

坑：管理员权限窗口（任务管理器）抓不到；UWP 应用要特殊处理；游戏全屏失效；必须先备份剪贴板否则用户复制的内容被冲掉。

**方案 B：AutoHotkey**
`~LButton Up` 触发 `Send ^c`，调接口，`ToolTip` 显示。二十行能跑，界面简陋。

**纯离线翻译**：本地跑 LibreTranslate，把 `background.js` 里的 URL 指向 `http://localhost:5000/translate`，中英模型约 1 GB，纯 CPU 可跑，不需要任何 Key。