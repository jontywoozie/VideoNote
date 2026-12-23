import {
  checkHealth,
  getApiBase,
  parseSubtitles,
  saveApiBase,
} from "../src/api.js";
import { readSubtitleFromActiveTab, seekActiveTab } from "../src/bilibili-tab.js";
import { SAMPLE_BCC } from "../src/sample-bcc.js";

const elements = {
  apiBase: document.querySelector("#apiBase"),
  saveBaseButton: document.querySelector("#saveBaseButton"),
  healthButton: document.querySelector("#healthButton"),
  healthPill: document.querySelector("#healthPill"),
  settingsMessage: document.querySelector("#settingsMessage"),

  readBilibiliButton: document.querySelector("#readBilibiliButton"),
  bilibiliMessage: document.querySelector("#bilibiliMessage"),
  videoMeta: document.querySelector("#videoMeta"),

  subtitleInput: document.querySelector("#subtitleInput"),
  fillSampleButton: document.querySelector("#fillSampleButton"),
  parseButton: document.querySelector("#parseButton"),
  parseMessage: document.querySelector("#parseMessage"),
  seekMessage: document.querySelector("#seekMessage"),
  cueResult: document.querySelector("#cueResult"),
};

function setMessage(element, text, type = "") {
  element.textContent = text;
  element.className = `message ${type}`.trim();
}

function setHealthPill(text, type) {
  elements.healthPill.textContent = text;
  elements.healthPill.className = `pill pill-${type}`;
}

function setLoading(button, loading, loadingText) {
  if (loading) {
    button.dataset.originalText = button.textContent;
    button.textContent = loadingText;
    button.disabled = true;
  } else {
    button.textContent = button.dataset.originalText || button.textContent;
    button.disabled = false;
  }
}

function appendMetaRow(label, value) {
  const row = document.createElement("div");
  row.className = "meta-row";

  const labelElement = document.createElement("span");
  labelElement.className = "meta-label";
  labelElement.textContent = label;

  const valueElement = document.createElement("span");
  valueElement.className = "meta-value";
  valueElement.textContent = value || "-";

  row.append(labelElement, valueElement);
  elements.videoMeta.appendChild(row);
}

function renderVideoMeta(data) {
  elements.videoMeta.hidden = false;
  elements.videoMeta.replaceChildren();

  appendMetaRow("标题", data.title);
  appendMetaRow("编号", `${data.bvid} / cid:${data.cid}`);
  appendMetaRow("语言", data.language);
  appendMetaRow("原始条数", String(data.cueCount));
}

function renderCues(cues) {
  elements.cueResult.hidden = false;
  elements.cueResult.replaceChildren();

  const summary = document.createElement("p");
  summary.className = "cue-summary";
  summary.textContent = `解析成功，共 ${cues.length} 条有效字幕。以下展示前 20 条：`;
  elements.cueResult.appendChild(summary);

  const list = document.createElement("ol");
  list.className = "cue-list";

  for (const cue of cues.slice(0, 20)) {
    const item = document.createElement("li");
    item.className = "cue-item";

    const meta = document.createElement("span");
    meta.className = "cue-meta";

    const cueId = document.createElement("span");
    cueId.textContent = cue.id;

    const timestampButton = document.createElement("button");
    timestampButton.type = "button";
    timestampButton.className = "timestamp-button";
    timestampButton.dataset.start = String(cue.start);
    timestampButton.dataset.timestamp = cue.timestamp;
    timestampButton.textContent = cue.timestamp;
    timestampButton.title = `跳转到 ${cue.timestamp}`;

    meta.append(cueId, document.createTextNode("·"), timestampButton);

    const text = document.createElement("div");
    text.className = "cue-text";
    text.textContent = cue.text;

    item.append(meta, text);
    list.appendChild(item);
  }

  elements.cueResult.appendChild(list);
}

elements.cueResult.addEventListener("click", async (event) => {
  const button = event.target.closest(".timestamp-button");
  if (!button || button.disabled) {
    return;
  }

  const seconds = Number(button.dataset.start);
  const timestamp = button.dataset.timestamp;
  const originalText = button.textContent;

  button.disabled = true;
  button.textContent = "跳转中";
  setMessage(elements.seekMessage, `正在跳转到 ${timestamp}...`, "");

  try {
    await seekActiveTab(seconds);
    setMessage(
      elements.seekMessage,
      `已发送跳转指令：${timestamp}。如果视频暂停，可在 B 站页面手动播放。`,
      "success"
    );
  } catch (error) {
    setMessage(elements.seekMessage, error.message, "error");
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
});

async function parseSubtitleRaw(raw) {
  const apiBase = await getApiBase();

  setLoading(elements.parseButton, true, "解析中...");
  setMessage(elements.parseMessage, "正在请求后端解析...", "");
  setMessage(elements.seekMessage, "", "");
  elements.cueResult.hidden = true;

  try {
    const result = await parseSubtitles(apiBase, raw);
    renderCues(result.cues);
    setMessage(
      elements.parseMessage,
      `解析完成：${result.cues.length} 条有效字幕。`,
      "success"
    );
    return result;
  } catch (error) {
    elements.cueResult.hidden = true;
    setMessage(elements.parseMessage, error.message, "error");
    throw error;
  } finally {
    setLoading(elements.parseButton, false);
  }
}

async function initialize() {
  elements.apiBase.value = await getApiBase();
}

elements.saveBaseButton.addEventListener("click", async () => {
  const saved = await saveApiBase(elements.apiBase.value);
  elements.apiBase.value = saved;
  setMessage(elements.settingsMessage, "后端地址已保存。", "success");
});

elements.healthButton.addEventListener("click", async () => {
  const apiBase = await saveApiBase(elements.apiBase.value);
  elements.apiBase.value = apiBase;
  setLoading(elements.healthButton, true, "检查中...");
  setHealthPill("检查中", "muted");

  try {
    const result = await checkHealth(apiBase);
    if (result.status !== "ok") {
      throw new Error(`健康检查返回异常：${JSON.stringify(result)}`);
    }

    setHealthPill("后端在线", "success");
    setMessage(elements.settingsMessage, "FastAPI 服务连接正常。", "success");
  } catch (error) {
    setHealthPill("连接失败", "error");
    setMessage(elements.settingsMessage, error.message, "error");
  } finally {
    setLoading(elements.healthButton, false);
  }
});

elements.readBilibiliButton.addEventListener("click", async () => {
  setLoading(elements.readBilibiliButton, true, "读取中...");
  setMessage(elements.bilibiliMessage, "正在读取当前 B 站标签页字幕...", "");
  elements.videoMeta.hidden = true;

  try {
    const subtitle = await readSubtitleFromActiveTab();
    renderVideoMeta(subtitle);
    setMessage(
      elements.bilibiliMessage,
      `已获取「${subtitle.language}」字幕，正在交给后端规范化...`,
      "success"
    );

    await parseSubtitleRaw(subtitle.raw);
  } catch (error) {
    elements.videoMeta.hidden = true;
    setMessage(
      elements.bilibiliMessage,
      `${error.message} 可展开下方手动导入区域粘贴 BCC JSON。`,
      "error"
    );
  } finally {
    setLoading(elements.readBilibiliButton, false);
  }
});

elements.fillSampleButton.addEventListener("click", () => {
  elements.subtitleInput.value = SAMPLE_BCC;
  setMessage(elements.parseMessage, "已填入内置测试字幕。", "");
});

elements.parseButton.addEventListener("click", async () => {
  const subtitleText = elements.subtitleInput.value.trim();
  if (!subtitleText) {
    setMessage(elements.parseMessage, "请先粘贴 BCC 字幕 JSON。", "error");
    return;
  }

  try {
    await parseSubtitleRaw(subtitleText);
  } catch {
    // 错误已经展示在解析消息区域。
  }
});

initialize();
