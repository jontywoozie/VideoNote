# VideoNote 浏览器扩展

VideoNote 的桌面浏览器端，基于无构建步骤的 Chrome / Edge Manifest V3 扩展实现。当前版本为 `0.7.1`。

扩展负责：

- 从当前 B 站视频页读取 CC/AI 字幕；
- 控制视频跳转、播放状态读取和字幕跟随高亮；
- 展示字幕、笔记、自测题、问答和 Markdown 导出入口；
- 将使用者自己的模型配置通过请求头临时发送给本地后端。

字幕解析、模型生成、证据校验和 Markdown 文件生成由 [`../backend`](../backend) 完成，使用前需要先启动本地 FastAPI 服务。

## 功能

- 打开侧边栏且当前标签为 B 站视频页时自动读取字幕，不修改播放进度。
- 支持分 P 切换、整页跳转、浏览器标签切换和窗口重新聚焦后的上下文检测。
- 字幕列表支持固定高度滚动、拖拽调整高度、滚动到底部附近自动分批渲染。
- 播放时自动高亮当前字幕并滚动到可视区域；手动翻看字幕后暂停跟随，可一键回到当前播放位置。
- 点击整条字幕或任意时间戳可跳转 B 站视频；选择字幕文本时不会误触发跳转。
- 基于字幕生成结构化笔记、单选题和连续问答。
- 问答中的视频内答案显示时间证据；视频外的编程常识补充会标记为「视频外补充」。
- 将当前笔记、题目和问答导出为 Markdown。
- 顶部四个标签为「字幕 / 笔记 / 题目 / 问答」，支持键盘左右方向键切换。
- 右上角设置弹窗支持配置 API Key、模型名、OpenAI 兼容 Base URL 和后端地址。

## 目录结构

```text
extension/
├── manifest.json
├── package.json
├── README.md
├── sidepanel/
│   ├── index.html
│   ├── sidepanel.js
│   └── styles.css
└── src/
    ├── api.js
    ├── background.js
    ├── bilibili-tab.js
    ├── sample-bcc.js
    └── content/
        └── bilibili-content.js
```

## 1. 启动后端

默认后端地址为 `http://127.0.0.1:8000`。在 [`../backend`](../backend) 目录完成依赖安装并启动：

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

可访问 <http://127.0.0.1:8000/api/health> 确认服务正常。

## 2. 加载扩展

### Chrome

1. 打开 `chrome://extensions/`。
2. 打开右上角「开发者模式」。
3. 点击「加载已解压的扩展程序」。
4. 选择本目录：`E:\a_Program\VideoNote\extension`。
5. 点击工具栏中的 VideoNote 图标打开侧边栏。

### Edge

1. 打开 `edge://extensions/`。
2. 打开左下角「开发人员模式」。
3. 点击「加载解压缩的扩展」。
4. 选择同一个 `extension` 目录。

更新代码后，在扩展卡片上点击「重新加载」，并刷新已经打开的 B 站视频页。

> 不要直接以 `file://` 方式打开 `sidepanel/index.html` 作为最终使用方式；该页面缺少完整的 `chrome.tabs`、`chrome.storage`、内容脚本和扩展消息能力。

## 3. 配置模型 Key

如果后端 `.env` 已配置 `DEEPSEEK_API_KEY`，扩展可以不填 Key。

如果希望每个使用者使用自己的 Key，点击侧边栏右上角齿轮：

1. 填写 API Key；
2. 模型名称可留空，或填写模型服务支持的模型 ID；
3. 使用第三方中转或 OpenAI 兼容服务时填写 Base URL；
4. 点击「测试连接」，成功后保存。

Key 保存在浏览器 `chrome.storage.local`，请求时通过以下请求头发送给本地后端：

```text
X-LLM-Api-Key
X-LLM-Base-Url
X-LLM-Model
```

后端只在当前请求内使用这些配置，不写入 `.env`、数据库或日志。携带扩展模型配置时，问答会走 Python 直连模型，而不是服务端可选的 Dify。

## 使用说明

1. 打开一个本身带有 CC/AI 字幕的 B 站视频。
2. 如果播放器中有字幕开关，建议先手动开启一次字幕。
3. 打开 VideoNote 侧边栏，等待自动读取和后端解析；也可以点击「重新读取字幕」。
4. 在字幕页跟随播放或点击时间戳跳转。
5. 切换到笔记、题目或问答标签生成学习内容。
6. 点击顶部导出按钮下载 Markdown。

切换视频或重新解析字幕后，当前内存中的笔记、题目、问答和聊天记录会清空；需要保留时请先导出。

## 视频切换检测

扩展通过多种方式尽量避免漏掉上下文变化：

- 内容脚本监听 B 站 SPA 路由、分 P 切换和播放器事件；
- 侧边栏监听 `chrome.tabs.onUpdated` 与 `chrome.tabs.onActivated`；
- 侧边栏重新获得焦点或从隐藏状态恢复时立即检查；
- 侧边栏打开期间每秒轻量查询一次活动标签 URL 作为兜底。

检测到新的 BV 号或分 P 后会防抖读取；加载过程中继续切换时，只追读最后停留的上下文。同一个读取失败的视频不会无限自动重试，可在检查字幕状态后手动点击「重新读取字幕」。

Chrome / Edge 的侧边栏按浏览器窗口隔离。如果切换到另一个独立浏览器窗口，需要在该窗口中也打开 VideoNote 侧边栏。

## 常见问题

### 无法连接后端

确认 FastAPI 已启动且端口为 `8000`。如果修改过后端端口，在扩展设置的「后端地址」中同步修改。

### 未读取到 CC/AI 字幕

当前版本只支持 B 站自带的 CC/AI 字幕，不做语音识别（ASR）。请确认：

- 视频本身提供字幕；
- 浏览器已登录 B 站；
- 播放器字幕菜单中可以看到并手动开启字幕；
- 字幕刚加载或链接过期时，等待几秒后点击「重新读取字幕」。

### 内容脚本无响应或跳转失败

刷新 B 站视频页，等待播放器完全加载后重试。特殊嵌入页或 B 站播放器结构改版可能需要额外适配。

### 切换视频后没有更新

先在扩展管理页重新加载扩展，并刷新 B 站页面。若仍可复现，右键侧边栏选择「检查」，把 Console 中的报错和操作步骤记录下来。

### 模型请求失败

- `401`：API Key 错误、过期或未正确保存；
- `403`：Key 没有该模型或 Base URL 的访问权限；
- `429`：触发限流或账户额度不足；
- 超时：检查网络、模型服务状态或第三方中转可用性。

## 本地开发检查

扩展没有打包和编译步骤。修改 JavaScript 后可执行语法检查：

```powershell
Get-Content -Raw .\sidepanel\sidepanel.js | node --input-type=module --check
Get-Content -Raw .\src\bilibili-tab.js | node --input-type=module --check
node --check .\src\content\bilibili-content.js
```

修改 `manifest.json`、权限或内容脚本后，必须在扩展管理页重新加载扩展，并刷新 B 站页面。

## 相关文档

- 项目总览与快速开始：[`../README.md`](../README.md)
- 后端接口、环境变量和测试：[`../backend/README.md`](../backend/README.md)
- 可选 Dify Provider：[`../backend/DIFY_QA.md`](../backend/DIFY_QA.md)
