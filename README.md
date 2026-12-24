# VideoNote

把带 CC/AI 字幕的 B 站视频，转成**带时间引用的笔记、自测题、问答和 Markdown 文档**的桌面学习工具。

当前版本采用「浏览器扩展 + 本地 Python 后端」的本地优先方案：扩展负责读取 B 站字幕、控制播放和展示学习结果；FastAPI 负责字幕规范化、模型调用、证据校验和 Markdown 导出。项目暂不提供云端账号、数据库、历史同步或服务端部署版本。

> 支持范围：桌面版 Chrome / Edge，以及本身提供 B 站 CC 字幕或 AI 字幕的视频。  
> 当前**不做无字幕视频的语音识别（ASR）**，也不提供手动字幕导入入口。

## 功能概览

- 打开侧边栏后自动读取当前 B 站视频字幕，不修改播放进度。
- 切换分 P、整页跳转、切换 B 站标签后自动检测并读取新上下文；快速连切时只追读最后停留的视频。
- 字幕列表支持虚拟分批渲染、滚动加载、收起、高度调整和播放跟随高亮。
- 点击字幕、笔记、题目或答案中的时间戳，可跳转回 B 站对应播放时间。
- 基于当前字幕生成结构化笔记、单选题和连续问答。
- 问答区分：
  - `视频内容`：答案必须能由字幕证据支持，并显示时间戳；
  - `视频外补充`：与视频主题相关的模型补充内容，不附带视频时间证据；
  - 无法回答时明确拒答，避免编造视频中不存在的时间引用。
- 将当前笔记、题目和问答导出为 Markdown 文件。
- 支持使用者在扩展中配置自己的模型 API Key、模型名和 OpenAI 兼容 Base URL。
- 后端无状态：不保存字幕、生成结果、问答历史或 API Key。

## 工作原理

```text
B 站视频页面
    │  content script 读取字幕 / 控制 <video>
    ▼
VideoNote 侧边栏（MV3 扩展）
    │  HTTP + X-LLM-* 请求头
    ▼
本地 FastAPI 后端
    │  字幕解析、检索、证据校验、Markdown 渲染
    ▼
Python 直连模型（默认）或可选 Dify Workflow
```

扩展不会绕过 B 站登录态或风控；字幕仍通过浏览器当前登录会话获取。

## 快速开始

### 1. 启动本地后端

在项目根目录打开 PowerShell：

```powershell
cd .\backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

如果只通过扩展设置页使用自己的 API Key，可以先不填写后端 Key。若希望后端也保留一份默认 Key：

```powershell
Copy-Item .env.example .env
```

编辑 `backend/.env`，填写：

```env
DEEPSEEK_API_KEY=你的 Key
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-flash
QA_PROVIDER=deepseek
```

启动服务：

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

健康检查地址：<http://127.0.0.1:8000/api/health>。  
接口文档地址：<http://127.0.0.1:8000/docs>。

### 2. 加载浏览器扩展

1. 打开 `chrome://extensions/` 或 `edge://extensions/`。
2. 打开「开发者模式」。
3. 点击「加载已解压的扩展程序」。
4. 选择项目中的 [`extension`](./extension) 目录。
5. 打开一个带 CC/AI 字幕的 B 站视频，点击工具栏中的 VideoNote 图标打开侧边栏。

更新扩展代码后，需要在扩展管理页点击「重新加载」，并建议刷新已经打开的 B 站页面。

> 直接用浏览器打开 `extension/sidepanel/index.html` 的 `file://` 页面不能完整使用扩展 API；请通过扩展管理页加载。

### 3. 配置自己的模型 Key

如果后端 `.env` 没有配置默认 Key，点击侧边栏右上角的齿轮按钮：

1. 填写 API Key；
2. 模型名称可留空，或填写所用 OpenAI 兼容服务的模型 ID；
3. 使用第三方中转时填写对应 Base URL；
4. 点击「测试连接」，成功后保存。

Key 只保存在当前浏览器的 `chrome.storage.local`，并通过 `X-LLM-Api-Key`、`X-LLM-Base-Url`、`X-LLM-Model` 请求头临时传给本地后端。后端不会将其写入 `.env`、数据库或日志。

## 使用流程

1. 在 B 站打开带字幕的视频，必要时先在播放器字幕菜单中手动开启一次 CC/AI 字幕。
2. 打开 VideoNote 侧边栏，等待自动读取和解析；也可以点击「重新读取字幕」。
3. 在「字幕」标签中跟随播放、点击句子跳转。
4. 在「笔记」「题目」「问答」标签中生成学习内容。
5. 点击顶部导出按钮，将当前笔记、题目和问答保存为 Markdown。

重新解析字幕或切换到新视频时，当前内存中的笔记、题目、问答和导出状态会被清空。需要保留结果时，请先导出 Markdown。

## 模型提供方

默认推荐使用 Python 后端直接调用 OpenAI 兼容模型，不依赖 Dify。

`QA_PROVIDER` 支持：

- `auto`：检测到 `DIFY_API_KEY` 时使用 Dify，否则使用 Python 直连；
- `deepseek`：始终由 FastAPI 内置 Prompt 和客户端直接调用模型；
- `dify`：始终使用 Dify Workflow，缺少配置时返回明确错误。

只要扩展请求携带任意 `X-LLM-*` 覆盖项，本次请求就会走 Python 直连，避免误用服务端配置的 Dify。Dify 仍是可选能力，配置方式见 [`backend/DIFY_QA.md`](./backend/DIFY_QA.md)。

## 当前限制

- 只支持 B 站网页版视频和可通过当前登录态获取的 CC/AI 字幕。
- 无字幕视频不会进行语音识别；未登录、字幕接口风控或字幕链接过期时，可登录、手动开启字幕后重试。
- 必须运行本地 FastAPI 后端才能解析字幕和调用模型。
- 笔记、题目、问答和对话历史只存在于扩展页面内存中，不做持久化；关闭侧边栏或重新解析后会丢失。
- 后端默认面向本机开发，CORS 配置较宽松且没有用户鉴权，不建议直接暴露到公网。

## 测试与开发

后端测试：

```powershell
cd .\backend
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

扩展为无构建原生 MV3 工程，可对修改过的 JS 做语法检查：

```powershell
Get-Content -Raw .\extension\sidepanel\sidepanel.js | node --input-type=module --check
node --check .\extension\src\content\bilibili-content.js
```

更多扩展安装、界面验收和故障排查说明见 [`extension/README.md`](./extension/README.md)。  
后端接口、环境变量和命令行脚本说明见 [`backend/README.md`](./backend/README.md)。

## 目录结构

```text
VideoNote/
├── extension/          # Chrome / Edge Manifest V3 扩展
│   ├── sidepanel/      # 侧边栏页面、样式和交互逻辑
│   └── src/            # B 站内容脚本、标签页通信和 API 客户端
├── backend/            # FastAPI 后端、模型生成、检索、测试和导出
├── dify/               # 可选 Dify Workflow DSL
└── README.md
```

## 常见问题

**提示无法连接后端？**  
确认 FastAPI 已在 `8000` 端口启动，并访问 `http://127.0.0.1:8000/api/health`；如果修改过端口，在扩展设置中同步修改后端地址。

**提示没有读取到字幕？**  
确认视频本身有 CC/AI 字幕、浏览器已登录 B 站，并在播放器字幕菜单中手动开启一次字幕后点击「重新读取字幕」。

**切换视频后没有自动更新？**  
重新加载扩展并刷新 B 站页面。同一个读取失败的视频不会无限自动重试，可手动点击「重新读取字幕」；切换到新的视频或分 P 后会重新自动读取。

**模型请求返回 401/403/429？**  
分别检查 API Key 是否正确、Key 是否有该模型权限，以及账户额度或限流状态；扩展设置中的「测试连接」可用于快速验证。
