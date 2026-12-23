# Dify 视频问答可选配置指南

Dify 是 VideoNote 问答生成的**可选 Provider**，不是启动后端的必需依赖。默认 `QA_PROVIDER=auto` 且未配置 `DIFY_API_KEY` 时，问答由 FastAPI 使用内置 Prompt 直接调用 DeepSeek/OpenAI 兼容模型；只有显式设置 `QA_PROVIDER=dify`，或在 `auto` 模式下配置了 Dify Key，才会调用 Dify Workflow。

启用 Dify 后，整体分工仍然是“Python 证据链 + Dify 模型编排”：

- **FastAPI 后端负责**：字幕解析、短视频全量上下文/长视频 BM25-lite 检索、相邻字幕扩展、多轮指代辅助、`cue_ids` 校验、时间/原文反查、视频外补充答案标记和无法回答时统一拒答。
- **Dify Workflow 负责**：Prompt 编排、模型选择和模型调用。
- **浏览器扩展负责**：聊天界面、携带最近对话、渲染证据时间戳和跳转。

因此这里创建的是 **Workflow**，不是 Chatflow。对话历史由 FastAPI/扩展按当前字幕请求携带，Dify 不需要保存会话，也不需要连接知识库。

## 0. 快速导入 DSL

仓库已提供 Workflow DSL：

```text
dify/VideoNote-QA-Workflow.yml
```

在 Dify 工作室选择“导入 DSL 文件”，上传该文件。导入后请检查：

1. LLM 节点中的模型是否为你当前 Dify 已安装并配置 Key 的模型；默认填写的是 DeepSeek 插件标识和 `deepseek-chat`，如果你的 Dify 没有该插件或模型名不同，直接在节点中切换。
2. 开始节点包含 `question`、`context`、`history`、`title` 四个变量。
3. 结束节点输出变量名为 `qa_json`，值来自 LLM 节点正文。
4. 点击“发布”，再到“访问 API”创建 Workflow API Key。

该 DSL 按 Dify 1.x 的 `app.version: 0.7.0` 工作流结构生成。若你的 Dify 版本因 DSL 差异无法导入，按下面的手动步骤创建即可。

## 1. 创建 Workflow 应用

在 Dify 中新建一个 **Workflow（工作流）** 应用，例如命名为 `VideoNote QA`。

工作流只需要三个核心节点：

```text
开始节点 → LLM 节点 → 输出/结束节点
```

## 2. 配置开始节点输入变量

在“开始”节点添加以下输入字段。字段名必须与后端传入的 `inputs` 完全一致：

| 变量名 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `question` | Paragraph / 长文本 | 是 | 用户本轮问题 |
| `context` | Paragraph / 长文本 | 是 | 短视频为全量字幕，长视频为检索出的字幕片段；每行包含 `cue_id`、时间和原文 |
| `history` | Paragraph / 长文本 | 否 | 最近对话的纯文本，只用于理解指代 |
| `title` | Text / 短文本 | 否 | 当前视频标题 |

## 3. 配置 LLM 节点

在 LLM 节点中选择你在 Dify 已配置好的模型。温度建议设置为 `0.1` 或较低值。

### System Prompt

可直接复制以下内容：

```text
你是 VideoNote 的视频学习问答助手。回答优先依据提供的视频字幕；对话历史只用于理解“它、这个方法、刚才说的”等指代。

请按问题来源选择回答方式：

1. video：字幕中有足以直接支撑答案的内容。answer 简洁清楚，并通过 cue_ids 引用字幕 ID；不要自己生成 mm:ss 时间戳。
2. supplement：字幕没有直接讲到，但问题与视频主题、编程语言、工具或练习内容紧密相关，且答案可靠、适合初学者。answer_source 返回 "supplement"，cue_ids 返回空数组，并明确这是视频外补充。
3. 无关、不确定或没有把握时，answered 返回 false，answer 留空，answer_source 为 "video"，cue_ids 为空数组。

只返回 JSON，不要返回 Markdown 代码块、解释文字或代码围栏。

JSON 结构：
{
  "answered": true,
  "answer_source": "video",
  "answer": "答案正文",
  "cue_ids": ["c0001"]
}
```

### User Prompt

在 Dify 输入框中通过变量选择器插入开始节点变量，逻辑如下。不要把示例中的 `{question}` 当成普通字符串手动保留，应替换成 Dify 变量引用：

```text
视频标题：{title}

以下是检索到的视频字幕片段：
{context}

最近对话：
{history}

本轮问题：{question}

请严格按约定 JSON 返回。
```

如果 `history` 或 `title` 为空，Dify 会传入空字符串，不影响调用。

## 4. 配置输出节点

在输出/结束节点添加一个输出变量：

- 变量名：`qa_json`
- 类型：String / 文本
- 值：选择上一步 LLM 节点生成的正文文本（通常是 `text` 输出）

后端会优先读取 `data.outputs.qa_json`。同时也兼容 `result`、`answer`、`output`、`text` 等常见输出变量名，但推荐统一使用 `qa_json`，避免后续 Dify 版本字段变化。

发布 Workflow。

## 5. 配置 FastAPI 环境变量

在 `backend/.env` 中填写。若希望强制使用 Dify，设置 `QA_PROVIDER=dify`；若希望保留“有 Dify Key 才用 Dify”的自动策略，可设置 `QA_PROVIDER=auto`：

```env
QA_PROVIDER=dify
DIFY_BASE_URL=https://api.dify.ai
DIFY_API_KEY=你的 Dify Workflow API Key
DIFY_QA_TIMEOUT_SECONDS=90
DIFY_USER=videonote-local
```

如果想完全回到 Python 直连，设置 `QA_PROVIDER=deepseek` 并重启后端即可；Dify 配置和 DSL 可以保留，不会被删除。

说明：

- `DIFY_API_KEY` 是 Workflow 应用的 API Secret，在 Dify 应用的“访问 API / API Access”页面创建。
- 自建 Dify 时，`DIFY_BASE_URL` 可以填根地址（例如 `http://127.0.0.1`），也可以填 Dify API 页面展示的基础地址（例如 `http://127.0.0.1/v1`）；后端会自动归一化到 `/v1/workflows/run`。
- Key 只保存在 FastAPI 所在机器的 `backend/.env`，不能写进浏览器扩展。
- 修改 `.env` 后需要重启 FastAPI。

## 6. 验证

### 后端测试

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

测试不会真实请求 Dify，Dify HTTP 调用使用 Mock。

### Swagger 验证

启动后端：

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

打开 `http://127.0.0.1:8000/docs`，调用 `POST /api/qa/ask`：

```json
{
  "title": "测试视频",
  "question": "这个方法分为几步？",
  "history": [],
  "raw": {
    "body": [
      {"from": 0, "to": 3, "content": "这个方法分为两个步骤。"},
      {"from": 3, "to": 8, "content": "第一步是建立知识索引。"}
    ]
  }
}
```

视频内答案会返回 `answered=true`、`source="video"` 和带 `text/timestamp` 的证据；视频未讲到但属于相关编程常识时，会返回 `source="supplement"` 且 `evidence=[]`。

### 扩展验证

1. 重新加载扩展并读取真实视频字幕。
2. 在“视频问答”卡片提问。
3. 回答下方出现证据时间戳，点击后可跳转 B 站。
4. 继续追问“第一步具体做什么？”等依赖上下文的问题。
5. 问视频未讲到但与学习主题相关的编程常识（例如 Python 是否有 `++`）时，可显示“视频外补充”答案且没有时间证据；问无关或不确定的话题时，仍返回固定拒答。

## 7. 常见错误

- **503：未配置 `DIFY_API_KEY`**：当前生效 Provider 是 Dify。检查 `QA_PROVIDER=dify/auto` 与 `DIFY_API_KEY`，或改为 `QA_PROVIDER=deepseek` 后重启后端。
- **401 / invalid api key**：确认使用的是该 Workflow 应用的 API Key，而不是 Dify 登录密码。
- **400 / 变量不存在**：检查开始节点变量名是否为 `question`、`context`、`history`、`title`。
- **未返回问答 JSON**：检查结束节点是否把 LLM 正文映射到 `qa_json`。
- **Dify 返回内容被 Markdown 包裹**：后端 JSON 提取会尝试去除代码块，但仍建议在 Prompt 中明确“只返回 JSON”。
- **视频内回答被后端拒答**：通常是 `answer_source="video"` 但 `cue_ids` 为空、ID 不属于当前字幕，或答案文本为空；这是预期的证据保护机制。
- **视频外补充没有生效**：确认 Dify 系统提示包含 `supplement` 模式和 `answer_source` 字段。更新 `dify/VideoNote-QA-Workflow.yml` 后需重新导入，或在 Dify 工作室手动同步该提示词并重新发布。
