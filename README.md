# VideoNote

把带字幕的 B 站视频变成可跳转、可复习、可导出的笔记、题目和问答。

## 能解决什么问题

- **自动读取字幕**：打开侧边栏即可获取当前视频的 CC/AI 字幕，切换分 P 或视频后自动更新。
- **边看边定位**：字幕跟随播放高亮，点击字幕、笔记或题目中的时间戳可跳回视频对应位置。
- **生成学习内容**：基于字幕生成结构化笔记、自测题和连续问答。
- **导出复习资料**：将笔记、题目和问答导出为 Markdown。
- **使用自己的模型 Key**：可在扩展设置中配置 API Key、模型和兼容接口地址。

## 使用方法

### 1. 启动后端

进入 `backend` 目录：

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

如果不使用扩展里的个人 Key，可复制 `.env.example` 为 `.env`，并填写 `DEEPSEEK_API_KEY`。

### 2. 加载扩展

1. 打开 `chrome://extensions/` 或 `edge://extensions/`。
2. 开启开发者模式。
3. 选择「加载已解压的扩展程序」，加载 [`extension`](./extension) 目录。
4. 打开带字幕的 B 站视频，点击扩展图标打开侧边栏。

### 3. 开始学习

1. 等待字幕自动读取，或点击「重新读取字幕」。
2. 使用字幕、笔记、题目和问答功能。
3. 点击顶部导出按钮保存 Markdown。

没有后端默认 Key 时，点击侧边栏右上角齿轮，填写自己的模型 API Key 并测试连接。

## 当前限制

- 只支持带 B 站 CC/AI 字幕的视频，**不做无字幕视频语音识别**。
- 需要在本机运行 Python 后端。
- 笔记、题目和问答仅保存在当前页面内存中，重新解析或关闭页面后会清空，请及时导出 Markdown。
- 仅支持桌面版 Chrome / Edge 和 B 站网页版。

## 常见问题

**无法连接后端？**

确认后端已在 `8000` 端口启动；修改过端口时，在扩展设置中同步后端地址。

**提示没有字幕？**

确认视频本身带 CC/AI 字幕、已登录 B 站，并在播放器中手动开启字幕后重试。

**切换视频后未更新？**

重新加载扩展并刷新 B 站页面；同一个失败视频可手动点击「重新读取字幕」。

**模型请求失败？**

检查 API Key、模型权限、账户额度和网络；可在扩展设置中点击「测试连接」。

更多接口和配置说明见 [`backend/README.md`](./backend/README.md)，扩展安装细节见 [`extension/README.md`](./extension/README.md)。
