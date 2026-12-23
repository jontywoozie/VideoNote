# VideoNote 浏览器扩展

当前阶段：**M2.1 扩展骨架与后端连通**。

这是一个无构建步骤的 Chrome / Edge Manifest V3 扩展。点击工具栏图标会打开右侧边栏；当前支持配置 FastAPI 地址、健康检查和手动粘贴 B 站 BCC 字幕 JSON 进行解析验证。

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
    └── sample-bcc.js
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

## M2.1 验证清单

1. 扩展卡片显示 VideoNote 0.1.0，没有 manifest 错误。
2. 点击扩展图标后打开侧边栏。
3. 默认后端地址为 `http://127.0.0.1:8000`，点击“保存”后刷新侧边栏仍保留。
4. 后端启动时点击“检查健康状态”，显示“后端在线”。
5. 点击“填入测试字幕”，再点击“解析字幕”，显示 3 条字幕及 `c0001`、`00:00` 等信息。
6. 停止后端后再次健康检查，显示明确的连接失败提示，而不是页面崩溃。

## 下一步

M2.2 将识别当前 B 站视频标签页，获取 `bvid`、`cid` 和字幕地址，减少手动复制 JSON。
