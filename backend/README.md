# VideoNote Backend

VideoNote 第一版后端。

当前进度：**M3 Markdown 导出与问答体验优化**。已支持字幕解析、结构化笔记、自测题、带字幕引用的多轮问答、视频外编程常识补充、无法回答时拒答，以及将当前生成结果导出为 Markdown。问答默认由 FastAPI 使用内置 Prompt 直接调用模型；Dify Workflow 保留为可选 Provider。

## 1. 创建虚拟环境并安装依赖

在 `backend` 目录执行：

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

## 2. 配置模型 Key

复制环境变量示例：

```powershell
Copy-Item .env.example .env
```

在 `.env` 中填写模型配置。`DEEPSEEK_*` 是保留下来的历史变量名，但可指向任意 OpenAI 兼容服务；Base URL 填 API 根地址（通常到 `/v1`），不要填完整 `/chat/completions`。若使用者通过扩展设置页填写自己的 Key，后端 `.env` 中的模型 Key 可以留空。问答默认使用 Python 后端直连模型，只有需要启用 Dify Workflow 时，才额外填写 Dify 配置并把 `QA_PROVIDER` 设为 `dify` 或 `auto`：

```env
DEEPSEEK_API_KEY=你的 Key
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-flash

# auto：有 DIFY_API_KEY 时走 Dify，否则走 Python 直连；也可强制 deepseek 或 dify。
QA_PROVIDER=auto
DIFY_BASE_URL=https://api.dify.ai
DIFY_API_KEY=
DIFY_QA_TIMEOUT_SECONDS=90
DIFY_USER=videonote-local
```

`.env` 已被 `.gitignore` 忽略，不要把真实 Key 提交到 Git 或发到聊天中。

Dify Workflow 的节点、变量、Prompt、DSL 导入文件和输出映射步骤见 [`DIFY_QA.md`](./DIFY_QA.md)。可直接导入 [`../dify/VideoNote-QA-Workflow.yml`](../dify/VideoNote-QA-Workflow.yml)。

检查连通性：

```powershell
.\.venv\Scripts\python.exe -m scripts.check_llm
```

## 3. 运行测试

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

当前共 66 个测试，覆盖字幕解析、API、模型状态、扩展 BYOK 请求头、Base URL 归一化、JSON 模式兼容降级、QA Provider 选择、笔记生成、题目校验、词项检索、短视频全量上下文、多轮追问、Dify Workflow 请求适配、视频外补充答案、拒答、时间补全和 Markdown 导出。测试中的模型与 HTTP 调用均为 Mock，不会真实消耗 Token。

## 4. 启动服务

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

打开 Swagger 文档：<http://127.0.0.1:8000/docs>

## 5. 接口

### `GET /api/health`

健康检查。

### `GET /api/llm/status`

返回服务端默认模型配置状态，不返回 API Key。

### `POST /api/llm/test`

使用服务端 `.env` 或本次请求头中的模型配置发送一次最小请求，用于验证 Key、Base URL 和模型名。

扩展可通过以下请求头为单次生成请求传入使用者自己的模型配置：

```text
X-LLM-Api-Key: 使用者的 API Key
X-LLM-Base-Url: https://api.deepseek.com
X-LLM-Model: deepseek-flash
```

这些值只在当前请求内通过 ContextVar 使用，不会写入 `.env`、数据库或日志。只要请求携带了任意 `X-LLM-*` 覆盖项，问答就优先走 Python 直连模型，而不是服务端配置的 Dify Workflow。

### `POST /api/subtitles/parse`

解析 B 站 BCC 字幕。请求体：

```json
{
  "raw": {
    "body": [
      {"from": 12.4, "to": 15.8, "content": "我们先看第一个方法"}
    ]
  }
}
```

### `POST /api/notes/generate`

基于字幕生成结构化笔记。请求体与解析接口一致，并可传入标题：

```json
{
  "title": "示例课程",
  "raw": {
    "body": [
      {"from": 12.4, "to": 15.8, "content": "我们先看第一个方法"}
    ]
  }
}
```

返回结构包含：

- `title` / `summary`；
- `sections`：小节标题、开始时间、原文金句和要点；
- 每个要点的 `evidence`：字幕 ID、开始秒数和 `mm:ss` 时间戳。

模型只允许返回 `cue_ids`，后端根据字幕表反查时间和原文。无效引用会被过滤；如果一个小节没有任何有效证据，该小节会被丢弃或返回生成错误。

### `POST /api/quiz/generate`

请求体与笔记生成接口一致，返回 1～5 道单选题。每道题包含：

- 题干和 A-D 选项；
- 正确答案 `answer_key` 与解析；
- `timestamp` 和 `evidence` 字幕证据。

后端会校验选项数量、选项是否重复、答案是否合法以及是否存在有效字幕引用；不合法的题目会被过滤。

### `POST /api/qa/ask`

基于字幕回答用户问题。请求体包含：

```json
{
  "raw": {"body": []},
  "title": "示例视频",
  "question": "这个方法分为几步？",
  "history": [
    {"role": "user", "content": "刚才说的方法是什么？"},
    {"role": "assistant", "content": "是一个两步方法。"}
  ]
}
```

返回 `answered`、`answer`、`source` 和带时间戳/原文的 `evidence`。`source` 为 `video` 时必须有通过校验的字幕引用；`source` 为 `supplement` 时表示视频未直接讲到、由模型补充相关编程常识，此时 `evidence` 为空。模型判断无法回答，或标记为视频内回答却没有有效 `cue_ids` 时，后端统一返回：

```json
{
  "answered": false,
  "answer": "视频里没有提到相关内容。",
  "source": "none",
  "evidence": []
}
```

短视频会直接使用全量字幕作为上下文；长视频使用无外部依赖的中文二元组 + BM25-lite 检索，并通过最近用户问题辅助多轮指代。对话历史由请求方携带，后端暂不保存会话。

问答生成提供方由 `QA_PROVIDER` 控制：

- `auto`（默认）：配置了 `DIFY_API_KEY` 时使用 Dify，否则使用后端内置 Prompt 直接调用 DeepSeek/OpenAI 兼容接口。
- `deepseek`：始终由 Python 后端直接调用模型，不依赖 Dify。
- `dify`：始终调用 Dify Workflow；缺少 `DIFY_API_KEY` 时返回明确的 503 配置错误。

使用 Dify 时，检索后的字幕上下文、问题、历史和标题会作为输入传给 Workflow；无论使用哪种 Provider，返回的 `cue_ids` 都由后端校验，证据、来源标记和拒答规则保持一致。

### `POST /api/export/markdown`

无状态导出当前学习结果。请求体可包含：

```json
{
  "title": "示例视频",
  "video_url": "https://www.bilibili.com/video/BV...",
  "note": {},
  "quiz": {},
  "qa": [
    {
      "question": "第一步是什么？",
      "answer": "建立知识索引。",
      "answered": true,
      "evidence": []
    }
  ]
}
```

`note`、`quiz`、`qa` 至少需要一项有内容。接口返回 `text/markdown` 文件流和带 UTF-8 文件名的 `Content-Disposition`。该接口不写数据库，也不保存导出内容。

## 6. 命令行真实生成

笔记、题目和默认配置下的问答都会真实调用 DeepSeek；问答命令遵循 `QA_PROVIDER`，显式选择 Dify 或 `auto` 命中 Dify 配置时会调用对应 Workflow：

生成笔记：

```powershell
.\.venv\Scripts\python.exe -m scripts.generate_note tests\fixtures\sample_bilibili.json --title "示例视频"
```

生成自测题：

```powershell
.\.venv\Scripts\python.exe -m scripts.generate_quiz tests\fixtures\sample_bilibili.json --title "示例视频"
```

单轮追问：

```powershell
.\.venv\Scripts\python.exe -m scripts.ask tests\fixtures\sample_bilibili.json "视频讲了什么？"
```

这些命令会真实调用 DeepSeek 并消耗少量 Token。

## 7. 字幕格式

当前支持 B 站字幕接口下载后的 BCC JSON：

```json
{
  "body": [
    {"from": 12.4, "to": 15.8, "content": "字幕文本"}
  ]
}
```

每条标准字幕包含：

- `id`：例如 `c0001`；
- `start` / `end`：秒数；
- `text`：合并空白后的文本。

## 8. 真实字幕文件

可在浏览器登录 B 站后，从播放器网络请求中找到字幕 JSON 地址并保存到本地。不要把登录 Cookie、带鉴权参数的字幕链接或个人账号信息提交到 Git。
