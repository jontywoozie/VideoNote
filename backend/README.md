# VideoNote Backend

VideoNote 第一版后端。

当前进度：**M2.4.3 Dify 视频问答**。已支持字幕解析、结构化笔记、自测题、带字幕引用的多轮问答和证据不足拒答；问答生成可切换为 Dify Workflow 编排。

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

在 `.env` 中填写 DeepSeek 配置；如果使用 M2.4.3 的 Dify 问答，还需要填写 Dify 配置：

```env
DEEPSEEK_API_KEY=你的 Key
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-flash

QA_PROVIDER=dify
DIFY_BASE_URL=https://api.dify.ai
DIFY_API_KEY=你的 Dify Workflow API Key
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

当前共 44 个测试，覆盖字幕解析、API、模型状态、笔记生成、题目校验、词项检索、多轮追问、Dify Workflow 请求适配、拒答和时间补全。测试中的模型与 HTTP 调用均为 Mock，不会真实消耗 Token。

## 4. 启动服务

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

打开 Swagger 文档：<http://127.0.0.1:8000/docs>

## 5. 接口

### `GET /api/health`

健康检查。

### `GET /api/llm/status`

返回模型配置状态，不返回 API Key。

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

返回 `answered`、`answer` 和带时间戳/原文的 `evidence`。如果检索不到相关字幕、模型判断无法回答，或回答没有有效 `cue_ids`，后端统一返回：

```json
{
  "answered": false,
  "answer": "视频里没有提到相关内容。",
  "evidence": []
}
```

当前检索是无外部依赖的中文二元组 + BM25-lite；多轮指代通过最近用户问题辅助检索，对话历史由请求方携带，后端暂不保存会话。

`QA_PROVIDER=dify` 时，检索后的字幕上下文、问题、历史和标题会作为输入传给 Dify Workflow；Dify 只负责模型 Prompt 编排，返回的 `cue_ids` 仍由后端校验。设为 `deepseek` 时继续使用后端内置 Prompt 直接调用 DeepSeek。

## 6. 命令行真实生成

笔记和题目会真实调用 DeepSeek；问答命令遵循 `QA_PROVIDER`，使用 Dify 时会调用对应 Workflow：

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
