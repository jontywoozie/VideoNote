import {
  askVideoQuestion,
  exportMarkdown,
  generateNote,
  generateQuiz,
  getApiBase,
  getLLMSettings,
  parseSubtitles,
  saveApiBase,
  saveLLMSettings,
  testLLMConnection,
} from "../src/api.js";
import {
  getActiveBilibiliContext,
  getVideoPlaybackState,
  isActiveBilibiliVideoPage,
  readSubtitleFromActiveTab,
  seekActiveTab,
} from "../src/bilibili-tab.js";

const elements = {
  readBilibiliButton: document.querySelector("#readBilibiliButton"),
  bilibiliMessage: document.querySelector("#bilibiliMessage"),
  videoMeta: document.querySelector("#videoMeta"),
  cueResult: document.querySelector("#cueResult"),

  generateNoteButton: document.querySelector("#generateNoteButton"),
  noteMessage: document.querySelector("#noteMessage"),
  noteResult: document.querySelector("#noteResult"),

  generateQuizButton: document.querySelector("#generateQuizButton"),
  quizMessage: document.querySelector("#quizMessage"),
  quizResult: document.querySelector("#quizResult"),

  qaForm: document.querySelector("#qaForm"),
  qaInput: document.querySelector("#qaInput"),
  sendQaButton: document.querySelector("#sendQaButton"),
  clearQaButton: document.querySelector("#clearQaButton"),
  chatMessages: document.querySelector("#chatMessages"),
  qaMessage: document.querySelector("#qaMessage"),

  exportControl: document.querySelector("#exportControl"),
  exportMarkdownButton: document.querySelector("#exportMarkdownButton"),
  exportMessage: document.querySelector("#exportMessage"),

  settingsModal: document.querySelector("#settingsModal"),
  openSettingsButton: document.querySelector("#openSettingsButton"),
  closeSettingsButton: document.querySelector("#closeSettingsButton"),
  llmApiKeyInput: document.querySelector("#llmApiKeyInput"),
  llmModelInput: document.querySelector("#llmModelInput"),
  llmModelHelp: document.querySelector("#llmModelHelp"),
  llmProviderSelect: document.querySelector("#llmProviderSelect"),
  llmBaseUrlField: document.querySelector("#llmBaseUrlField"),
  llmBaseUrlInput: document.querySelector("#llmBaseUrlInput"),
  apiBaseInput: document.querySelector("#apiBaseInput"),
  saveSettingsButton: document.querySelector("#saveSettingsButton"),
  testLLMButton: document.querySelector("#testLLMButton"),
  settingsMessage: document.querySelector("#settingsMessage"),

  seekToast: document.querySelector("#seekToast"),
};

let currentSubtitleRaw = null;
let currentVideoTitle = null;
let currentVideoUrl = null;
let currentVideoContext = null;
let lastAttemptedContextKey = "";
let cueController = null;
let subtitleLoadInFlight = false;
let contextReloadTimer = null;
let pendingContextReload = null;
let toastTimer = null;
let qaHistory = [];
let chatMessages = [];
let qaExchanges = [];
let qaLoading = false;
let currentNote = null;
let currentQuiz = null;

function setMessage(element, text, type = "") {
  element.textContent = text;
  element.className = `message ${type}`.trim();
}

function showSeekToast(text, type = "") {
  window.clearTimeout(toastTimer);
  elements.seekToast.hidden = false;
  elements.seekToast.textContent = text;
  elements.seekToast.className = `toast ${type}`.trim();

  if (type === "success") {
    toastTimer = window.setTimeout(() => {
      elements.seekToast.hidden = true;
    }, 2600);
  }
}

function setLoading(button, loading, loadingText) {
  if (loading) {
    button.dataset.originalHtml = button.innerHTML;
    button.textContent = loadingText;
    button.disabled = true;
  } else {
    button.innerHTML = button.dataset.originalHtml || button.textContent;
    button.disabled = false;
  }
}

function isMissingLLMKeyError(error) {
  const message = error?.message || "";
  return /API Key|DEEPSEEK_API_KEY|未配置模型/i.test(message);
}

const LLM_BASE_URL_PRESETS = [
  {
    value: "deepseek",
    url: "https://api.deepseek.com",
    modelPlaceholder: "例如 deepseek-chat",
  },
  {
    value: "openai",
    url: "https://api.openai.com/v1",
    modelPlaceholder: "例如 gpt-4o-mini",
  },
  {
    value: "qwen",
    url: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    modelPlaceholder: "例如 qwen-plus",
  },
  {
    value: "zhipu",
    url: "https://open.bigmodel.cn/api/paas/v4",
    modelPlaceholder: "例如 glm-4-flash",
  },
  {
    value: "moonshot",
    url: "https://api.moonshot.cn/v1",
    modelPlaceholder: "例如 moonshot-v1-8k",
  },
  {
    value: "volcengine",
    url: "https://ark.cn-beijing.volces.com/api/v3",
    modelPlaceholder: "填写模型 ID 或接入点 ID",
  },
];

function normalizeBaseUrlForCompare(url) {
  return (url || "")
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/chat\/completions$/i, "");
}

function detectLLMProvider(baseUrl) {
  const normalized = normalizeBaseUrlForCompare(baseUrl);
  if (!normalized) {
    return "default";
  }

  const matched = LLM_BASE_URL_PRESETS.find(
    (preset) => normalizeBaseUrlForCompare(preset.url) === normalized
  );
  return matched?.value || "custom";
}

function syncProviderFields() {
  const provider = elements.llmProviderSelect.value;
  const preset = LLM_BASE_URL_PRESETS.find((item) => item.value === provider);

  if (provider === "custom") {
    elements.llmBaseUrlField.hidden = false;
  } else {
    elements.llmBaseUrlField.hidden = true;
    elements.llmBaseUrlInput.value = preset?.url || "";
  }

  if (provider === "default") {
    elements.llmModelInput.placeholder = "留空则使用后端默认模型";
    elements.llmModelHelp.textContent =
      "使用后端 .env 中配置的模型时可以留空；填写后会覆盖后端模型名。";
    return;
  }

  elements.llmModelInput.placeholder =
    preset?.modelPlaceholder || "填写该服务支持的模型 ID";
  elements.llmModelHelp.textContent =
    "使用自己的 Key 或第三方服务时，建议填写对应模型 ID；留空会回退到后端默认模型名，可能与当前服务商不匹配。";
}

elements.llmProviderSelect.addEventListener("change", () => {
  syncProviderFields();
  if (elements.llmProviderSelect.value === "custom") {
    elements.llmBaseUrlInput.focus();
  }
});

async function openSettings() {
  const [llmSettings, apiBase] = await Promise.all([
    getLLMSettings(),
    getApiBase(),
  ]);

  elements.llmApiKeyInput.value = llmSettings.apiKey;
  elements.llmModelInput.value = llmSettings.model;
  elements.llmBaseUrlInput.value = llmSettings.baseUrl;
  elements.llmProviderSelect.value = detectLLMProvider(llmSettings.baseUrl);
  syncProviderFields();
  elements.apiBaseInput.value = apiBase;
  setMessage(elements.settingsMessage, "");
  elements.settingsModal.hidden = false;
  elements.llmApiKeyInput.focus();
}

function closeSettings() {
  elements.settingsModal.hidden = true;
}

async function persistSettingsFromForm() {
  const llmSettings = await saveLLMSettings({
    apiKey: elements.llmApiKeyInput.value,
    model: elements.llmModelInput.value,
    baseUrl: elements.llmBaseUrlInput.value,
  });
  const apiBase = await saveApiBase(elements.apiBaseInput.value);
  return { llmSettings, apiBase };
}

elements.openSettingsButton.addEventListener("click", () => {
  void openSettings();
});

elements.closeSettingsButton.addEventListener("click", closeSettings);

elements.settingsModal.addEventListener("click", (event) => {
  if (event.target === elements.settingsModal) {
    closeSettings();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !elements.settingsModal.hidden) {
    closeSettings();
  }
});

elements.saveSettingsButton.addEventListener("click", async () => {
  try {
    await persistSettingsFromForm();
    setMessage(elements.settingsMessage, "设置已保存。", "success");
    window.setTimeout(() => {
      if (!elements.settingsModal.hidden) {
        closeSettings();
      }
    }, 650);
  } catch (error) {
    setMessage(elements.settingsMessage, `保存失败：${error.message}`, "error");
  }
});

elements.testLLMButton.addEventListener("click", async () => {
  setLoading(elements.testLLMButton, true, "测试中...");
  setMessage(elements.settingsMessage, "正在请求模型服务...", "");

  try {
    const { apiBase } = await persistSettingsFromForm();
    const result = await testLLMConnection(apiBase);
    setMessage(
      elements.settingsMessage,
      `连接成功，当前模型：${result.model || "默认模型"}。`,
      "success"
    );
  } catch (error) {
    setMessage(elements.settingsMessage, error.message, "error");
  } finally {
    setLoading(elements.testLLMButton, false);
  }
});

function hasExportableContent() {
  const hasNote = Boolean(
    currentNote &&
      (currentNote.title ||
        currentNote.summary ||
        (currentNote.sections && currentNote.sections.length > 0))
  );
  const hasQuiz = Boolean(currentQuiz?.questions?.length);
  const hasQA = qaExchanges.length > 0;

  return hasNote || hasQuiz || hasQA;
}

function updateExportAvailability() {
  if (!elements.exportMarkdownButton || !elements.exportControl) {
    return;
  }

  const canExport = hasExportableContent();
  const hint = canExport
    ? ""
    : "先生成笔记、题目或完成一次问答，再导出 Markdown";

  elements.exportMarkdownButton.classList.toggle("is-disabled", !canExport);
  elements.exportMarkdownButton.setAttribute("aria-disabled", String(!canExport));
  elements.exportControl.dataset.tip = hint;
}

function createTimestampButton(start, timestamp, cueId = "") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "timestamp-button";
  button.dataset.start = String(start);
  button.dataset.timestamp = timestamp;
  button.textContent = timestamp;
  button.title = cueId ? `跳转到 ${timestamp}（${cueId}）` : `跳转到 ${timestamp}`;
  return button;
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

function renderEvidence(evidence) {
  if (!Array.isArray(evidence) || evidence.length === 0) {
    return null;
  }

  const row = document.createElement("div");
  row.className = "evidence-row";

  const label = document.createElement("span");
  label.className = "evidence-label";
  label.textContent = "时间";

  const list = document.createElement("span");
  list.className = "evidence-list";

  // 一组证据可能包含多个相邻字幕，界面上只展示最早的起始时间，减少按钮干扰。
  const primaryEvidence = evidence[0];
  list.appendChild(
    createTimestampButton(
      primaryEvidence.start,
      primaryEvidence.timestamp,
      primaryEvidence.cue_id
    )
  );

  row.append(label, list);
  return row;
}

const CUE_INITIAL_RENDER_COUNT = 120;
const CUE_BATCH_RENDER_COUNT = 200;
let cueRenderToken = 0;

function createCueItem(cue, index) {
  const item = document.createElement("li");
  item.className = "cue-item";
  item.dataset.cueIndex = String(index);
  item.dataset.start = String(cue.start);
  item.dataset.timestamp = cue.timestamp;
  item.tabIndex = 0;
  item.title = `点击跳转到 ${cue.timestamp}`;
  item.setAttribute(
    "aria-label",
    `字幕 ${cue.id}，${cue.timestamp}，点击跳转到视频对应时间`
  );

  const meta = document.createElement("span");
  meta.className = "cue-meta";

  const cueId = document.createElement("span");
  cueId.className = "cue-id";
  cueId.textContent = cue.id;

  const timestampButton = createTimestampButton(
    cue.start,
    cue.timestamp,
    cue.id
  );

  meta.append(cueId, document.createTextNode("·"), timestampButton);

  const text = document.createElement("div");
  text.className = "cue-text";
  text.textContent = cue.text;

  item.append(meta, text);
  return item;
}

function findCueIndex(cues, time) {
  let low = 0;
  let high = cues.length - 1;
  let answer = -1;

  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (cues[middle].start <= time + 0.05) {
      answer = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }

  return answer;
}

function renderCues(cues) {
  cueRenderToken += 1;
  const token = cueRenderToken;

  elements.cueResult.hidden = false;
  elements.cueResult.classList.remove("is-collapsed");
  elements.cueResult.replaceChildren();

  let renderedCount = 0;
  let hasPlaybackTime = false;
  let activeIndex = -1;
  let activeElement = null;
  let followPlayback = true;
  let revealTargetIndex = -1;
  let revealRunning = false;

  const toolbar = document.createElement("div");
  toolbar.className = "cue-toolbar";

  const headingGroup = document.createElement("div");
  headingGroup.className = "cue-heading-group";

  const summary = document.createElement("p");
  summary.className = "cue-summary";
  summary.textContent = "字幕解析成功";

  const count = document.createElement("span");
  count.className = "cue-count";

  headingGroup.append(summary, count);

  const collapseButton = document.createElement("button");
  collapseButton.type = "button";
  collapseButton.className = "secondary button-small cue-collapse-button";
  collapseButton.textContent = "收起列表";
  collapseButton.setAttribute("aria-expanded", "true");

  toolbar.append(headingGroup, collapseButton);

  const scrollArea = document.createElement("div");
  scrollArea.className = "cue-scroll";

  const list = document.createElement("ol");
  list.className = "cue-list";
  scrollArea.appendChild(list);

  const footer = document.createElement("div");
  footer.className = "cue-footer";

  const followStatus = document.createElement("span");
  followStatus.className = "cue-follow-status";

  const followDot = document.createElement("i");
  followDot.className = "cue-follow-dot";
  followDot.setAttribute("aria-hidden", "true");

  const followText = document.createElement("span");
  followText.className = "cue-follow-text";

  followStatus.append(followDot, followText);

  const resumeButton = document.createElement("button");
  resumeButton.type = "button";
  resumeButton.className = "secondary cue-resume-button";
  resumeButton.textContent = "回到当前播放";
  resumeButton.hidden = true;

  const loadHint = document.createElement("span");
  loadHint.className = "cue-load-hint";

  footer.append(followStatus, resumeButton, loadHint);
  elements.cueResult.append(toolbar, scrollArea, footer);

  function updateFooter() {
    const total = cues.length;
    const remaining = total - renderedCount;

    count.textContent = `已显示 ${renderedCount}/${total} 条`;

    if (!hasPlaybackTime) {
      followText.textContent = "播放视频后自动跟随";
    } else if (followPlayback) {
      followText.textContent = "跟随播放中";
    } else {
      followText.textContent = "已暂停跟随";
    }

    followStatus.classList.toggle("is-on", followPlayback && hasPlaybackTime);
    followStatus.classList.toggle(
      "is-paused",
      !followPlayback && hasPlaybackTime
    );
    resumeButton.hidden = followPlayback;

    if (revealRunning) {
      loadHint.textContent = "正在定位字幕...";
    } else if (remaining > 0) {
      loadHint.textContent = "下滑自动加载更多";
    } else {
      loadHint.textContent = "已加载全部字幕";
    }
  }

  function applyActiveHighlight() {
    const nextElement =
      activeIndex >= 0 && activeIndex < renderedCount
        ? list.querySelector(`[data-cue-index="${activeIndex}"]`)
        : null;

    if (activeElement && activeElement !== nextElement) {
      activeElement.classList.remove("is-active");
      activeElement.removeAttribute("aria-current");
    }

    if (nextElement) {
      nextElement.classList.add("is-active");
      nextElement.setAttribute("aria-current", "true");
    }

    activeElement = nextElement;
  }

  function appendBatch(batchSize) {
    if (renderedCount >= cues.length) {
      return;
    }

    const end = Math.min(renderedCount + batchSize, cues.length);
    const fragment = document.createDocumentFragment();

    for (let index = renderedCount; index < end; index += 1) {
      fragment.appendChild(createCueItem(cues[index], index));
    }

    list.appendChild(fragment);
    renderedCount = end;
    applyActiveHighlight();
    updateFooter();
  }

  function scrollActiveIntoView() {
    if (!followPlayback || activeIndex < 0) {
      return;
    }

    if (elements.cueResult.classList.contains("is-collapsed")) {
      return;
    }

    applyActiveHighlight();
    if (!activeElement) {
      return;
    }

    // 只调整字幕容器自身的 scrollTop，避免 scrollIntoView 连带外层页面跳动。
    const containerRect = scrollArea.getBoundingClientRect();
    const itemRect = activeElement.getBoundingClientRect();
    const edgeGap = 8;

    if (itemRect.top < containerRect.top + edgeGap) {
      scrollArea.scrollTop -=
        containerRect.top + edgeGap - itemRect.top;
    } else if (itemRect.bottom > containerRect.bottom - edgeGap) {
      scrollArea.scrollTop +=
        itemRect.bottom - containerRect.bottom + edgeGap;
    }
  }

  async function runRevealLoop() {
    if (revealRunning || token !== cueRenderToken) {
      return;
    }

    revealRunning = true;
    updateFooter();

    try {
      while (
        token === cueRenderToken &&
        renderedCount <= revealTargetIndex &&
        renderedCount < cues.length
      ) {
        appendBatch(CUE_BATCH_RENDER_COUNT);
        await new Promise((resolve) => window.requestAnimationFrame(resolve));
      }
    } finally {
      if (token === cueRenderToken) {
        revealRunning = false;
        revealTargetIndex = -1;
        updateFooter();
        scrollActiveIntoView();
      }
    }
  }

  function scheduleReveal(targetIndex) {
    if (
      targetIndex < 0 ||
      targetIndex >= cues.length ||
      targetIndex < renderedCount
    ) {
      return;
    }

    revealTargetIndex = Math.max(revealTargetIndex, targetIndex);
    if (!revealRunning) {
      window.requestAnimationFrame(runRevealLoop);
    }
  }

  function maybeLoadMore() {
    if (token !== cueRenderToken || revealRunning || renderedCount >= cues.length) {
      return;
    }

    const distanceToBottom =
      scrollArea.scrollHeight -
      scrollArea.scrollTop -
      scrollArea.clientHeight;

    if (distanceToBottom < 180) {
      appendBatch(CUE_BATCH_RENDER_COUNT);
      window.requestAnimationFrame(maybeLoadMore);
    }
  }

  function pauseFollowForUserIntent() {
    if (!followPlayback) {
      return;
    }

    followPlayback = false;
    updateFooter();
  }

  function resumeFollow() {
    followPlayback = true;
    updateFooter();

    if (activeIndex >= renderedCount) {
      scheduleReveal(activeIndex);
    } else {
      window.requestAnimationFrame(scrollActiveIntoView);
    }
  }

  collapseButton.addEventListener("click", () => {
    const collapsed = elements.cueResult.classList.toggle("is-collapsed");
    collapseButton.textContent = collapsed ? "展开列表" : "收起列表";
    collapseButton.setAttribute("aria-expanded", String(!collapsed));

    if (!collapsed && followPlayback) {
      window.requestAnimationFrame(scrollActiveIntoView);
    }
  });

  resumeButton.addEventListener("click", resumeFollow);

  scrollArea.addEventListener("scroll", maybeLoadMore, { passive: true });
  scrollArea.addEventListener("wheel", pauseFollowForUserIntent, {
    passive: true,
  });
  scrollArea.addEventListener("touchmove", pauseFollowForUserIntent, {
    passive: true,
  });
  scrollArea.addEventListener("pointerdown", pauseFollowForUserIntent);
  scrollArea.addEventListener("keydown", (event) => {
    if (
      event.key.startsWith("Arrow") ||
      event.key === "PageUp" ||
      event.key === "PageDown" ||
      event.key === "Home" ||
      event.key === "End" ||
      event.key === " "
    ) {
      pauseFollowForUserIntent();
    }
  });

  appendBatch(CUE_INITIAL_RENDER_COUNT);

  return {
    setPlaybackTime(time, options = {}) {
      if (!Number.isFinite(time) || cues.length === 0) {
        return;
      }

      const externalSeek = Boolean(options.externalSeek);
      hasPlaybackTime = true;

      // 用户直接操作 B 站进度条属于明确的定位意图，应恢复自动跟随。
      if (externalSeek) {
        followPlayback = true;
      }

      const nextIndex = findCueIndex(cues, time);
      const indexChanged = nextIndex !== activeIndex;
      activeIndex = nextIndex;
      updateFooter();

      if (nextIndex < 0) {
        return;
      }

      if (!followPlayback) {
        if (indexChanged) {
          applyActiveHighlight();
        }
        return;
      }

      if (nextIndex >= renderedCount) {
        scheduleReveal(nextIndex);
        return;
      }

      applyActiveHighlight();

      // 正常播放时提前补充后续字幕，避免每跨过一批都等待加载。
      if (nextIndex + 30 >= renderedCount) {
        scheduleReveal(
          Math.min(
            cues.length - 1,
            renderedCount + CUE_BATCH_RENDER_COUNT - 1
          )
        );
      }

      if (indexChanged || externalSeek) {
        scrollActiveIntoView();
      }
    },

    resumeFollow,
  };
}

function renderNote(note) {
  elements.noteResult.hidden = false;
  elements.noteResult.replaceChildren();

  const title = document.createElement("h3");
  title.className = "note-title";
  title.textContent = note.title || currentVideoTitle || "视频笔记";

  const summary = document.createElement("p");
  summary.className = "note-summary";
  summary.textContent = note.summary || "";

  elements.noteResult.append(title, summary);

  for (const section of note.sections || []) {
    const sectionElement = document.createElement("section");
    sectionElement.className = "note-section";

    const headingRow = document.createElement("div");
    headingRow.className = "note-heading-row";

    const heading = document.createElement("h4");
    heading.className = "note-heading";
    heading.textContent = section.heading;

    headingRow.append(
      heading,
      createTimestampButton(section.start, section.timestamp, section.quote_cue_id)
    );
    sectionElement.appendChild(headingRow);

    if (section.quote) {
      const quote = document.createElement("blockquote");
      quote.className = "note-quote";
      quote.textContent = `“${section.quote}”`;
      sectionElement.appendChild(quote);
    }

    if (Array.isArray(section.points) && section.points.length > 0) {
      const pointList = document.createElement("ul");
      pointList.className = "note-points";

      for (const point of section.points) {
        const pointItem = document.createElement("li");
        pointItem.className = "note-point";

        const text = document.createElement("div");
        text.textContent = point.text;
        pointItem.appendChild(text);

        const evidenceRow = renderEvidence(point.evidence);
        if (evidenceRow) {
          pointItem.appendChild(evidenceRow);
        }

        pointList.appendChild(pointItem);
      }

      sectionElement.appendChild(pointList);
    }

    elements.noteResult.appendChild(sectionElement);
  }
}

function createQuizOption(option, questionId) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "quiz-option";
  button.dataset.questionId = questionId;
  button.dataset.optionKey = option.key;

  const key = document.createElement("span");
  key.className = "quiz-option-key";
  key.textContent = option.key;

  const text = document.createElement("span");
  text.className = "quiz-option-text";
  text.textContent = option.text;

  button.append(key, text);
  return button;
}

function revealQuizAnswer(questionElement, selectedKey = null) {
  if (questionElement.dataset.answered === "true") {
    return;
  }

  const answerKey = questionElement.dataset.answerKey;
  const optionButtons = questionElement.querySelectorAll(".quiz-option");

  for (const button of optionButtons) {
    button.disabled = true;
    button.classList.toggle("correct", button.dataset.optionKey === answerKey);

    if (
      selectedKey &&
      button.dataset.optionKey === selectedKey &&
      selectedKey !== answerKey
    ) {
      button.classList.add("wrong");
    }
  }

  const result = questionElement.querySelector(".quiz-answer-result");
  result.textContent = selectedKey
    ? selectedKey === answerKey
      ? "回答正确。"
      : `回答错误，正确答案是 ${answerKey}。`
    : `正确答案是 ${answerKey}。`;

  questionElement.querySelector(".quiz-feedback").hidden = false;
  questionElement.querySelector(".quiz-reveal-button").hidden = true;
  questionElement.dataset.answered = "true";
}

function renderQuiz(quiz) {
  elements.quizResult.hidden = false;
  elements.quizResult.replaceChildren();

  const questions = Array.isArray(quiz.questions) ? quiz.questions : [];
  if (questions.length === 0) {
    const empty = document.createElement("p");
    empty.className = "quiz-empty";
    empty.textContent = "模型本次没有返回有效题目，请重新生成。";
    elements.quizResult.appendChild(empty);
    return;
  }

  questions.forEach((question, index) => {
    const article = document.createElement("article");
    article.className = "quiz-question";
    article.dataset.questionId = question.id;
    article.dataset.answerKey = question.answer_key;

    const headingRow = document.createElement("div");
    headingRow.className = "note-heading-row";

    const heading = document.createElement("h4");
    heading.className = "note-heading";
    heading.textContent = `第 ${index + 1} 题`;

    const firstEvidence = Array.isArray(question.evidence)
      ? question.evidence[0]
      : null;
    const timestampButton = createTimestampButton(
      question.start,
      question.timestamp,
      firstEvidence?.cue_id || ""
    );
    headingRow.append(heading, timestampButton);
    article.appendChild(headingRow);

    const questionText = document.createElement("p");
    questionText.className = "quiz-question-text";
    questionText.textContent = question.question;
    article.appendChild(questionText);

    const options = document.createElement("div");
    options.className = "quiz-options";
    for (const option of question.options || []) {
      options.appendChild(createQuizOption(option, question.id));
    }
    article.appendChild(options);

    const actions = document.createElement("div");
    actions.className = "row quiz-actions";
    const revealButton = document.createElement("button");
    revealButton.type = "button";
    revealButton.className = "secondary quiz-reveal-button";
    revealButton.textContent = "直接查看答案";
    actions.appendChild(revealButton);
    article.appendChild(actions);

    const feedback = document.createElement("div");
    feedback.className = "quiz-feedback";
    feedback.hidden = true;

    const answerResult = document.createElement("p");
    answerResult.className = "quiz-answer-result";
    feedback.appendChild(answerResult);

    if (question.explanation) {
      const explanation = document.createElement("p");
      explanation.className = "quiz-explanation";
      explanation.textContent = question.explanation;
      feedback.appendChild(explanation);
    }

    const evidenceRow = renderEvidence(question.evidence);
    if (evidenceRow) {
      feedback.appendChild(evidenceRow);
    }

    article.appendChild(feedback);
    elements.quizResult.appendChild(article);
  });
}

function renderChat() {
  elements.chatMessages.replaceChildren();

  if (chatMessages.length === 0) {
    const empty = document.createElement("p");
    empty.className = "chat-empty";
    empty.textContent = "读取字幕后，可在这里针对视频内容连续提问。";
    elements.chatMessages.appendChild(empty);
    return;
  }

  for (const message of chatMessages) {
    const wrapper = document.createElement("div");
    wrapper.className = `chat-message chat-message-${message.role}`;

    const bubble = document.createElement("div");
    bubble.className = "chat-bubble";
    if (message.error) {
      bubble.classList.add("chat-bubble-error");
    }

    if (message.source === "supplement") {
      const sourceBadge = document.createElement("span");
      sourceBadge.className = "chat-source-badge";
      sourceBadge.textContent = "视频外补充";
      bubble.appendChild(sourceBadge);
    }

    const text = document.createElement("p");
    text.className = "chat-text";
    text.textContent = message.content;
    bubble.appendChild(text);

    const evidenceRow = renderEvidence(message.evidence);
    if (evidenceRow) {
      bubble.appendChild(evidenceRow);
    }

    wrapper.appendChild(bubble);
    elements.chatMessages.appendChild(wrapper);
  }

  elements.chatMessages.scrollTop = elements.chatMessages.scrollHeight;
}

function resetQaConversation() {
  qaHistory = [];
  chatMessages = [];
  qaExchanges = [];
  qaLoading = false;
  elements.qaInput.value = "";
  elements.qaInput.disabled = false;
  elements.sendQaButton.disabled = false;
  elements.sendQaButton.textContent = "发送";
  setMessage(elements.qaMessage, "");
  renderChat();
  updateExportAvailability();
}

function setQaLoading(loading) {
  qaLoading = loading;
  elements.qaInput.disabled = loading;
  elements.sendQaButton.disabled = loading;
  elements.sendQaButton.textContent = loading ? "思考中..." : "发送";
}

function resetGeneratedResults() {
  currentNote = null;
  currentQuiz = null;

  elements.noteResult.hidden = true;
  elements.noteResult.replaceChildren();
  elements.quizResult.hidden = true;
  elements.quizResult.replaceChildren();

  setMessage(elements.noteMessage, "");
  setMessage(elements.quizMessage, "");
  setMessage(elements.exportMessage, "");
  resetQaConversation();
}

document.addEventListener("click", (event) => {
  const quizOption = event.target.closest(".quiz-option");
  if (quizOption && !quizOption.disabled) {
    const questionElement = quizOption.closest(".quiz-question");
    revealQuizAnswer(questionElement, quizOption.dataset.optionKey);
    return;
  }

  const revealButton = event.target.closest(".quiz-reveal-button");
  if (revealButton && !revealButton.disabled) {
    revealQuizAnswer(revealButton.closest(".quiz-question"));
  }
});

async function seekToVideoTime(seconds, timestamp, triggerElement = null) {
  const targetSeconds = Number(seconds);
  if (!Number.isFinite(targetSeconds) || targetSeconds < 0) {
    showSeekToast("无效的视频时间。", "error");
    return;
  }

  // 任何时间戳跳转都代表用户明确要回到视频时间线，恢复字幕自动跟随。
  cueController?.resumeFollow();

  const originalText = triggerElement?.textContent || "";
  if (triggerElement instanceof HTMLButtonElement) {
    triggerElement.disabled = true;
    triggerElement.textContent = "跳转中";
  }

  showSeekToast(`正在跳转到 ${timestamp}...`);

  try {
    await seekActiveTab(targetSeconds);
    showSeekToast(
      `已跳转到 ${timestamp}。若视频暂停，可在 B 站页面手动播放。`,
      "success"
    );
  } catch (error) {
    showSeekToast(error.message, "error");
  } finally {
    if (triggerElement instanceof HTMLButtonElement) {
      triggerElement.disabled = false;
      triggerElement.textContent = originalText;
    }
  }
}

document.addEventListener("click", (event) => {
  const timestampButton = event.target.closest(".timestamp-button");
  if (timestampButton) {
    if (!timestampButton.disabled) {
      void seekToVideoTime(
        timestampButton.dataset.start,
        timestampButton.dataset.timestamp,
        timestampButton
      );
    }
    return;
  }

  const cueItem = event.target.closest(".cue-item");
  if (!cueItem) {
    return;
  }

  // 用户正在选择字幕文本时，不把选择操作误判为跳转点击。
  const selectedText = window.getSelection?.().toString().trim();
  if (selectedText) {
    return;
  }

  void seekToVideoTime(cueItem.dataset.start, cueItem.dataset.timestamp);
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") {
    return;
  }

  const cueItem = event.target.closest?.(".cue-item");
  if (!cueItem || event.target.closest(".timestamp-button")) {
    return;
  }

  event.preventDefault();
  void seekToVideoTime(cueItem.dataset.start, cueItem.dataset.timestamp);
});

async function parseSubtitleRaw(raw) {
  const apiBase = await getApiBase();

  cueController = null;
  elements.cueResult.hidden = true;
  resetGeneratedResults();

  try {
    const result = await parseSubtitles(apiBase, raw);
    currentSubtitleRaw = raw;
    cueController = renderCues(result.cues);
    return result;
  } catch (error) {
    currentSubtitleRaw = null;
    cueController = null;
    elements.cueResult.hidden = true;
    throw error;
  }
}

function getVideoContextKey(context) {
  if (!context?.bvid) {
    return "";
  }
  return `${context.bvid}:${Number(context.page || 1)}`;
}

function isSameVideoContext(left, right) {
  return (
    Boolean(left?.bvid) &&
    left.bvid === right?.bvid &&
    Number(left.page || 1) === Number(right.page || 1)
  );
}

function isCurrentVideoContext(message) {
  return isSameVideoContext(message, currentVideoContext);
}

function isAttemptedVideoContext(context) {
  return (
    Boolean(context?.bvid) &&
    getVideoContextKey(context) === lastAttemptedContextKey
  );
}

async function processPendingContextReload() {
  if (subtitleLoadInFlight || !pendingContextReload) {
    return;
  }

  const targetContext = pendingContextReload;
  const activeContext = await getActiveBilibiliContext();

  // 防抖和查询期间用户可能又切了一次，始终以浏览器当前 URL 对应的分 P 为准。
  if (!isSameVideoContext(activeContext, targetContext)) {
    if (activeContext && !isCurrentVideoContext(activeContext)) {
      scheduleSubtitleReloadForContext(activeContext);
    } else {
      pendingContextReload = null;
    }
    return;
  }

  if (
    isCurrentVideoContext(activeContext) ||
    isAttemptedVideoContext(activeContext)
  ) {
    pendingContextReload = null;
    return;
  }

  pendingContextReload = null;
  await loadSubtitleFromActiveTab({
    loadingMessage: "检测到视频或分 P 已切换，正在读取新字幕...",
  });
}

function scheduleSubtitleReloadForContext(nextContext) {
  if (
    !nextContext?.bvid ||
    isCurrentVideoContext(nextContext) ||
    (!subtitleLoadInFlight && isAttemptedVideoContext(nextContext))
  ) {
    if (!subtitleLoadInFlight) {
      pendingContextReload = null;
    }
    return;
  }

  pendingContextReload = nextContext;
  window.clearTimeout(contextReloadTimer);
  contextReloadTimer = window.setTimeout(() => {
    contextReloadTimer = null;
    void processPendingContextReload();
  }, 350);
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type !== "VIDEO_PLAYBACK_UPDATE") {
    return;
  }

  if (message.contextChanged) {
    scheduleSubtitleReloadForContext(message);
  }

  if (!isCurrentVideoContext(message)) {
    return;
  }

  cueController?.setPlaybackTime(message.currentTime, {
    externalSeek: Boolean(message.seeked),
  });
});

const NO_SUBTITLE_GUIDANCE =
  "未读取到 CC/AI 字幕：请确认视频带字幕并在播放器中开启后重试，或更换视频。";

function formatSubtitleLoadError(error) {
  if (error?.code === "NO_SUBTITLE_TRACK") {
    return NO_SUBTITLE_GUIDANCE;
  }

  return (
    error?.message ||
    "字幕读取失败。请确认当前是 B 站视频页、视频播放器已加载，然后点击“重新读取字幕”。"
  );
}

async function refreshPlaybackState() {
  if (!currentVideoContext) {
    return;
  }

  try {
    const state = await getVideoPlaybackState();
    if (!isCurrentVideoContext(state)) {
      return;
    }

    cueController?.setPlaybackTime(state.currentTime);
  } catch {
    // 播放状态是增强能力；读取失败时不影响字幕、笔记和时间戳跳转。
  }
}

function clearWorkspaceForContextChange() {
  currentSubtitleRaw = null;
  currentVideoTitle = null;
  currentVideoUrl = null;
  currentVideoContext = null;
  cueController = null;

  elements.videoMeta.hidden = true;
  elements.cueResult.hidden = true;
  elements.cueResult.replaceChildren();
  resetGeneratedResults();
}

async function loadSubtitleFromActiveTab({ loadingMessage, force = false } = {}) {
  if (subtitleLoadInFlight) {
    return;
  }

  if (force) {
    pendingContextReload = null;
    window.clearTimeout(contextReloadTimer);
    contextReloadTimer = null;
  }

  const activeContextBeforeLoad = await getActiveBilibiliContext();
  if (subtitleLoadInFlight) {
    return;
  }
  if (
    !force &&
    activeContextBeforeLoad?.bvid &&
    isAttemptedVideoContext(activeContextBeforeLoad)
  ) {
    return;
  }

  const shouldResetWorkspace =
    activeContextBeforeLoad?.bvid &&
    !isSameVideoContext(activeContextBeforeLoad, currentVideoContext);

  subtitleLoadInFlight = true;
  if (activeContextBeforeLoad?.bvid) {
    lastAttemptedContextKey = getVideoContextKey(activeContextBeforeLoad);
  }
  if (shouldResetWorkspace) {
    clearWorkspaceForContextChange();
  }
  setLoading(elements.readBilibiliButton, true, "读取中...");
  setMessage(
    elements.bilibiliMessage,
    loadingMessage || "正在读取当前 B 站标签页字幕...",
    ""
  );
  elements.videoMeta.hidden = true;

  try {
    const subtitle = await readSubtitleFromActiveTab();
    currentVideoTitle = subtitle.title;
    currentVideoUrl = subtitle.url || null;
    currentVideoContext = {
      bvid: subtitle.bvid,
      page: subtitle.page,
    };
    renderVideoMeta(subtitle);
    setMessage(
      elements.bilibiliMessage,
      `已获取「${subtitle.language}」字幕，正在交给后端规范化...`,
      ""
    );

    const parsed = await parseSubtitleRaw(subtitle.raw);
    setMessage(
      elements.bilibiliMessage,
      `字幕读取并解析完成，共 ${parsed.cues.length} 条有效字幕。`,
      "success"
    );

    // 只读取播放器当前时间用于高亮定位，不会修改视频进度或播放状态。
    void refreshPlaybackState();
  } catch (error) {
    elements.videoMeta.hidden = true;
    setMessage(elements.bilibiliMessage, formatSubtitleLoadError(error), "error");
  } finally {
    setLoading(elements.readBilibiliButton, false);
    subtitleLoadInFlight = false;

    // 加载过程中如果又发生分 P 切换，继续追读最后一次切换后的字幕。
    if (pendingContextReload) {
      window.setTimeout(() => void processPendingContextReload(), 0);
    }
  }
}

elements.readBilibiliButton.addEventListener("click", () => {
  void loadSubtitleFromActiveTab({ force: true });
});

elements.generateNoteButton.addEventListener("click", async () => {
  if (currentSubtitleRaw === null) {
    setMessage(
      elements.noteMessage,
      "请先读取当前 B 站视频字幕。",
      "error"
    );
    return;
  }

  const apiBase = await getApiBase();
  setLoading(elements.generateNoteButton, true, "生成中...");
  setMessage(
    elements.noteMessage,
    "模型正在生成笔记，长视频可能需要等待数十秒，请勿关闭侧边栏...",
    ""
  );
  elements.noteResult.hidden = true;
  currentNote = null;

  try {
    const note = await generateNote(
      apiBase,
      currentSubtitleRaw,
      currentVideoTitle
    );
    currentNote = note;
    renderNote(note);
    setMessage(
      elements.noteMessage,
      `笔记生成完成：${note.sections.length} 个小节。点击时间戳可跳转视频。`,
      "success"
    );
  } catch (error) {
    currentNote = null;
    elements.noteResult.hidden = true;
    setMessage(elements.noteMessage, error.message, "error");
    if (isMissingLLMKeyError(error)) {
      await openSettings();
    }
  } finally {
    setLoading(elements.generateNoteButton, false);
    updateExportAvailability();
  }
});

elements.generateQuizButton.addEventListener("click", async () => {
  if (currentSubtitleRaw === null) {
    setMessage(
      elements.quizMessage,
      "请先读取当前 B 站视频字幕。",
      "error"
    );
    return;
  }

  const apiBase = await getApiBase();
  setLoading(elements.generateQuizButton, true, "出题中...");
  setMessage(
    elements.quizMessage,
    "模型正在根据字幕生成选择题，长视频可能需要等待数十秒...",
    ""
  );
  elements.quizResult.hidden = true;
  currentQuiz = null;

  try {
    const quiz = await generateQuiz(
      apiBase,
      currentSubtitleRaw,
      currentVideoTitle
    );
    currentQuiz = quiz;
    renderQuiz(quiz);

    const count = quiz.questions?.length || 0;
    if (count > 0) {
      setMessage(
        elements.quizMessage,
        `自测题生成完成：${count} 道。选择答案后可查看解析和视频证据。`,
        "success"
      );
    } else {
      setMessage(
        elements.quizMessage,
        "模型本次没有返回有效题目，请稍后重新生成。",
        "error"
      );
    }
  } catch (error) {
    currentQuiz = null;
    elements.quizResult.hidden = true;
    setMessage(elements.quizMessage, error.message, "error");
    if (isMissingLLMKeyError(error)) {
      await openSettings();
    }
  } finally {
    setLoading(elements.generateQuizButton, false);
    updateExportAvailability();
  }
});

elements.qaForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (qaLoading) {
    return;
  }

  const question = elements.qaInput.value.trim();
  if (!question) {
    setMessage(elements.qaMessage, "请输入要询问的问题。", "error");
    return;
  }

  if (currentSubtitleRaw === null) {
    setMessage(
      elements.qaMessage,
      "请先读取当前 B 站视频字幕。",
      "error"
    );
    return;
  }

  setMessage(elements.qaMessage, "");
  chatMessages.push({ role: "user", content: question });
  renderChat();
  elements.qaInput.value = "";
  setQaLoading(true);

  try {
    const apiBase = await getApiBase();
    const result = await askVideoQuestion(apiBase, {
      raw: currentSubtitleRaw,
      question,
      title: currentVideoTitle,
      history: qaHistory,
    });

    chatMessages.push({
      role: "assistant",
      content: result.answer,
      source: result.source,
      evidence: result.evidence,
    });

    qaHistory.push({ role: "user", content: question });
    qaHistory.push({ role: "assistant", content: result.answer });
    qaHistory = qaHistory.slice(-12);

    qaExchanges.push({
      question,
      answer: result.answer,
      answered: result.answered,
      source: result.source,
      evidence: result.evidence,
    });

    if (result.answered && result.source === "supplement") {
      setMessage(
        elements.qaMessage,
        "视频未直接讲到，已按相关编程知识补充；该回答不附带视频时间引用。",
        ""
      );
    } else if (result.answered) {
      setMessage(elements.qaMessage, "回答中的时间戳可以点击跳转。", "success");
    } else {
      setMessage(elements.qaMessage, "后端未找到足够依据，已统一拒答。", "");
    }
  } catch (error) {
    chatMessages.push({
      role: "assistant",
      content: `请求失败：${error.message}`,
      error: true,
    });
    setMessage(elements.qaMessage, error.message, "error");
    if (isMissingLLMKeyError(error)) {
      await openSettings();
    }
  } finally {
    renderChat();
    setQaLoading(false);
    updateExportAvailability();
    elements.qaInput.focus();
  }
});

elements.clearQaButton.addEventListener("click", () => {
  resetQaConversation();
  elements.qaInput.focus();
});

elements.exportMarkdownButton.addEventListener("click", async () => {
  if (!hasExportableContent()) {
    const message = "请先生成笔记、自测题或完成一次问答，再导出 Markdown。";
    setMessage(elements.exportMessage, message, "error");
    showSeekToast(message, "error");
    updateExportAvailability();
    return;
  }

  const hasNote = Boolean(
    currentNote &&
      (currentNote.title ||
        currentNote.summary ||
        (currentNote.sections && currentNote.sections.length > 0))
  );
  const hasQuiz = Boolean(currentQuiz?.questions?.length);
  const hasQA = qaExchanges.length > 0;

  const apiBase = await getApiBase();
  setLoading(elements.exportMarkdownButton, true, "导出中...");
  setMessage(elements.exportMessage, "正在生成 Markdown 文件...", "");
  showSeekToast("正在生成 Markdown 文件...");

  try {
    const { blob, filename } = await exportMarkdown(apiBase, {
      title: currentVideoTitle,
      video_url: currentVideoUrl,
      note: hasNote ? currentNote : null,
      quiz: hasQuiz ? currentQuiz : null,
      qa: hasQA ? qaExchanges : [],
    });

    const objectUrl = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 1000);

    const successMessage = `已导出 ${filename}。若浏览器未弹出下载，请检查下载拦截设置。`;
    setMessage(elements.exportMessage, successMessage, "success");
    showSeekToast(successMessage, "success");
  } catch (error) {
    setMessage(elements.exportMessage, error.message, "error");
    showSeekToast(error.message, "error");
  } finally {
    setLoading(elements.exportMarkdownButton, false);
    updateExportAvailability();
  }
});

const tabButtons = Array.from(document.querySelectorAll(".tab-button[data-tab]"));
const tabPanels = Array.from(document.querySelectorAll(".tab-panel[data-panel]"));

function activateTab(tabName, { moveFocus = false } = {}) {
  const activeButton = tabButtons.find((button) => button.dataset.tab === tabName);

  tabButtons.forEach((button) => {
    const isActive = button === activeButton;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-selected", String(isActive));
    button.tabIndex = isActive ? 0 : -1;
  });

  tabPanels.forEach((panel) => {
    panel.hidden = panel.dataset.panel !== tabName;
  });

  if (moveFocus && activeButton) {
    activeButton.focus();
  }
}

tabButtons.forEach((button, index) => {
  button.addEventListener("click", () => {
    activateTab(button.dataset.tab);
  });

  button.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") {
      return;
    }

    event.preventDefault();
    const direction = event.key === "ArrowRight" ? 1 : -1;
    const nextIndex = (index + direction + tabButtons.length) % tabButtons.length;
    activateTab(tabButtons[nextIndex].dataset.tab, { moveFocus: true });
  });
});

function syncActiveTabContext() {
  void (async () => {
    const context = await getActiveBilibiliContext();
    if (context?.bvid) {
      scheduleSubtitleReloadForContext(context);
    }
  })();
}

if (chrome.tabs?.onUpdated) {
  chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
    if (!tab?.active) {
      return;
    }
    if (changeInfo.status === "complete" || typeof changeInfo.url === "string") {
      syncActiveTabContext();
    }
  });
}

if (chrome.tabs?.onActivated) {
  chrome.tabs.onActivated.addListener(syncActiveTabContext);
}

// 标签事件在不同 Chrome 版本、侧边栏生命周期和整页跳转时序下可能丢失；
// 侧边栏可见时用低频轮询兜底，只查询活动标签 URL，不向页面注入脚本。
window.addEventListener("focus", syncActiveTabContext);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    syncActiveTabContext();
  }
});
window.setInterval(syncActiveTabContext, 1000);

activateTab("video");
renderChat();
updateExportAvailability();

void (async function autoLoadSubtitle() {
  if (await isActiveBilibiliVideoPage()) {
    await loadSubtitleFromActiveTab();
  }
})();
