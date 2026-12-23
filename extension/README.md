# VideoNote 浏览器扩展

当前阶段：**M2.2 自动读取 B 站字幕**。

这是一个无构建步骤的 Chrome / Edge Manifest V3 扩展。点击工具栏图标会打开右侧边栏，支持：

- 配置 FastAPI 地址并检查后端健康状态；
- 读取当前 B 站视频页的 CC / AI 字幕并交给后端解析；
- 手动粘贴 B 站 BCC JSON 作为兜底；
- 展示解析后的 `c0001` 字幕 ID 和时间戳。

## 目录结构

```text
extension/
├── manifest.json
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

## 启动后端

在 `backend` 目录运行：

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

## 加载扩展

### Chrome

1. 打开 `chrome://extensions/`。
2. 打开右上角“开发者模式”。
3. 点击“加载已解压的扩展程序”。
4. 选择 `E:\a_Program\VideoNote\extension` 目录。
5. 点击工具栏中的 VideoNote 图标，侧边栏应打开。

### Edge

1. 打开 `edge://extensions/`。
2. 打开左下角“开发人员模式”。
3. 点击“加载解压缩的扩展”。
4. 选择同一个 `extension` 目录。

更新代码后，在扩展卡片上点击“重新加载”；已经打开的 B 站视频页建议刷新一次。

## M2.2 自动读取字幕验证清单

1. 在 Edge 中登录 B 站。
2. 打开一个本身存在 CC 字幕或 AI 字幕的视频，并确认播放器里能看到字幕选项。
3. 打开 VideoNote 侧边栏，点击“读取当前视频字幕”。
4. 成功时应显示视频标题、`bvid/cid`、字幕语言和原始字幕条数。
5. 随后自动请求后端解析，显示 `c0001`、`00:00` 等规范化结果。

## 常见失败情况

- **当前页面不是 B 站视频播放页**：请打开形如 `https://www.bilibili.com/video/BV...` 的页面。
- **内容脚本没有响应**：刷新 B 站页面，等待页面加载完成后重试。
- **未登录或字幕列表为空**：B 站字幕接口依赖登录态，且可能触发风控。请确认当前 Edge 配置已登录，并在播放器中手动打开一次字幕。
- **视频本身没有字幕**：第一版不做 ASR，可使用手动粘贴 BCC JSON 兜底。
- **字幕 URL 过期**：字幕下载链接带临时 `auth_key`，请重新点击读取。

## M2.1 手动解析验证

1. 点击“填入测试字幕”。
2. 点击“解析字幕”，显示 3 条字幕及 `c0001`、`00:00` 等信息。
3. 停止后端后再次请求，应显示明确的连接失败提示，而不是页面崩溃。

## 下一步

M2.3 将通过内容脚本控制 B 站播放器，实现点击笔记或题目证据时间戳后跳转到对应播放位置。
