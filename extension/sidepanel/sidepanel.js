import {
  askVideoQuestion,
  checkHealth,
  generateNote,
  generateQuiz,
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

  seekToast: document.querySelector("#seekToast"),
};

let currentSubtitleRaw = null;
let currentVideoTitle = null;
let toastTimer = null;
let qaHistory = [];
let chatMessages = [];
let qaLoading = false;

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
  label.textContent = "证据";

  const list = document.createElement("span");
  list.className = "evidence-list";

  for (const item of evidence) {
    list.appendChild(
      createTimestampButton(item.start, item.timestamp, item.cue_id)
    );
  }

  row.append(label, list);
  return row;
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
    list.appendChild(item);
  }

  elements.cueResult.appendChild(list);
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
  qaLoading = false;
  elements.qaInput.value = "";
  elements.qaInput.disabled = false;
  elements.sendQaButton.disabled = false;
  elements.sendQaButton.textContent = "发送";
  setMessage(elements.qaMessage, "");
  renderChat();
}

function setQaLoading(loading) {
  qaLoading = loading;
  elements.qaInput.disabled = loading;
  elements.sendQaButton.disabled = loading;
  elements.sendQaButton.textContent = loading ? "思考中..." : "发送";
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

document.addEventListener("click", async (event) => {
  const button = event.target.closest(".timestamp-button");
  if (!button || button.disabled) {
    return;
  }

  const seconds = Number(button.dataset.start);
  const timestamp = button.dataset.timestamp;
  const originalText = button.textContent;

  button.disabled = true;
  button.textContent = "跳转中";
  showSeekToast(`正在跳转到 ${timestamp}...`);

  try {
    await seekActiveTab(seconds);
    showSeekToast(`已跳转到 ${timestamp}。若视频暂停，可在 B 站页面手动播放。`, "success");
  } catch (error) {
    showSeekToast(error.message, "error");
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
});

async function parseSubtitleRaw(raw) {
  const apiBase = await getApiBase();

  setLoading(elements.parseButton, true, "解析中...");
  setMessage(elements.parseMessage, "正在请求后端解析...", "");
  elements.cueResult.hidden = true;
  resetQaConversation();

  try {
    const result = await parseSubtitles(apiBase, raw);
    currentSubtitleRaw = raw;
    renderCues(result.cues);
    setMessage(
      elements.parseMessage,
      `解析完成：${result.cues.length} 条有效字幕。现在可以生成笔记。`,
      "success"
    );
    return result;
  } catch (error) {
    currentSubtitleRaw = null;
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
    currentVideoTitle = subtitle.title;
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

elements.generateNoteButton.addEventListener("click", async () => {
  if (currentSubtitleRaw === null) {
    setMessage(
      elements.noteMessage,
      "请先读取 B 站字幕，或粘贴并解析字幕 JSON。",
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

  try {
    const note = await generateNote(
      apiBase,
      currentSubtitleRaw,
      currentVideoTitle
    );
    renderNote(note);
    setMessage(
      elements.noteMessage,
      `笔记生成完成：${note.sections.length} 个小节。点击时间戳可跳转视频。`,
      "success"
    );
  } catch (error) {
    elements.noteResult.hidden = true;
    setMessage(elements.noteMessage, error.message, "error");
  } finally {
    setLoading(elements.generateNoteButton, false);
  }
});

elements.generateQuizButton.addEventListener("click", async () => {
  if (currentSubtitleRaw === null) {
    setMessage(
      elements.quizMessage,
      "请先读取 B 站字幕，或粘贴并解析字幕 JSON。",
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

  try {
    const quiz = await generateQuiz(
      apiBase,
      currentSubtitleRaw,
      currentVideoTitle
    );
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
    elements.quizResult.hidden = true;
    setMessage(elements.quizMessage, error.message, "error");
  } finally {
    setLoading(elements.generateQuizButton, false);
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
      "请先读取 B 站字幕，或粘贴并解析字幕 JSON。",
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
      evidence: result.evidence,
    });

    qaHistory.push({ role: "user", content: question });
    qaHistory.push({ role: "assistant", content: result.answer });
    qaHistory = qaHistory.slice(-12);

    if (result.answered) {
      setMessage(elements.qaMessage, "回答中的时间戳可以点击跳转。", "success");
    } else {
      setMessage(elements.qaMessage, "后端未找到足够证据，已统一拒答。", "");
    }
  } catch (error) {
    chatMessages.push({
      role: "assistant",
      content: `请求失败：${error.message}`,
      error: true,
    });
    setMessage(elements.qaMessage, error.message, "error");
  } finally {
    renderChat();
    setQaLoading(false);
    elements.qaInput.focus();
  }
});

elements.clearQaButton.addEventListener("click", () => {
  resetQaConversation();
  elements.qaInput.focus();
});

renderChat();
initialize();
