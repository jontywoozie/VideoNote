import {
  checkHealth,
  getApiBase,
  parseSubtitles,
  saveApiBase,
} from "../src/api.js";
import { SAMPLE_BCC } from "../src/sample-bcc.js";

const elements = {
  apiBase: document.querySelector("#apiBase"),
  saveBaseButton: document.querySelector("#saveBaseButton"),
  healthButton: document.querySelector("#healthButton"),
  healthPill: document.querySelector("#healthPill"),
  settingsMessage: document.querySelector("#settingsMessage"),
  subtitleInput: document.querySelector("#subtitleInput"),
  fillSampleButton: document.querySelector("#fillSampleButton"),
  parseButton: document.querySelector("#parseButton"),
  parseMessage: document.querySelector("#parseMessage"),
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

function renderCues(cues) {
  elements.cueResult.hidden = false;
  elements.cueResult.replaceChildren();

  const summary = document.createElement("p");
  summary.className = "cue-summary";
  summary.textContent = `解析成功，共 ${cues.length} 条字幕。以下展示前 20 条：`;
  elements.cueResult.appendChild(summary);

  const list = document.createElement("ol");
  list.className = "cue-list";

  for (const cue of cues.slice(0, 20)) {
    const item = document.createElement("li");
    item.className = "cue-item";

    const meta = document.createElement("span");
    meta.className = "cue-meta";
    meta.textContent = `${cue.id} · ${cue.timestamp}`;

    const text = document.createElement("div");
    text.className = "cue-text";
    text.textContent = cue.text;

    item.append(meta, text);
    list.appendChild(item);
  }

  elements.cueResult.appendChild(list);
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

  const apiBase = await getApiBase();
  setLoading(elements.parseButton, true, "解析中...");
  setMessage(elements.parseMessage, "正在请求后端解析...", "");
  elements.cueResult.hidden = true;

  try {
    const result = await parseSubtitles(apiBase, subtitleText);
    renderCues(result.cues);
    setMessage(
      elements.parseMessage,
      `解析完成：${result.cues.length} 条有效字幕。`,
      "success"
    );
  } catch (error) {
    elements.cueResult.hidden = true;
    setMessage(elements.parseMessage, error.message, "error");
  } finally {
    setLoading(elements.parseButton, false);
  }
});

initialize();
