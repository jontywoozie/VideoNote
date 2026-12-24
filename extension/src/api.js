export const DEFAULT_API_BASE = "http://127.0.0.1:8000";

const API_BASE_STORAGE_KEY = "apiBase";
const LLM_API_KEY_STORAGE_KEY = "llmApiKey";
const LLM_BASE_URL_STORAGE_KEY = "llmBaseUrl";
const LLM_MODEL_STORAGE_KEY = "llmModel";

export function normalizeApiBase(apiBase) {
  return (apiBase || DEFAULT_API_BASE).trim().replace(/\/+$/, "");
}

function normalizeOptionalValue(value) {
  return typeof value === "string" ? value.trim() : "";
}

export async function getApiBase() {
  const result = await chrome.storage.local.get(API_BASE_STORAGE_KEY);
  return normalizeApiBase(result[API_BASE_STORAGE_KEY]);
}

export async function saveApiBase(apiBase) {
  const normalized = normalizeApiBase(apiBase);
  await chrome.storage.local.set({ [API_BASE_STORAGE_KEY]: normalized });
  return normalized;
}

export async function getLLMSettings() {
  const result = await chrome.storage.local.get([
    LLM_API_KEY_STORAGE_KEY,
    LLM_BASE_URL_STORAGE_KEY,
    LLM_MODEL_STORAGE_KEY,
  ]);

  return {
    apiKey: normalizeOptionalValue(result[LLM_API_KEY_STORAGE_KEY]),
    baseUrl: normalizeOptionalValue(result[LLM_BASE_URL_STORAGE_KEY]),
    model: normalizeOptionalValue(result[LLM_MODEL_STORAGE_KEY]),
  };
}

export async function saveLLMSettings(settings = {}) {
  const normalized = {
    apiKey: normalizeOptionalValue(settings.apiKey),
    baseUrl: normalizeOptionalValue(settings.baseUrl).replace(/\/+$/, ""),
    model: normalizeOptionalValue(settings.model),
  };

  await chrome.storage.local.set({
    [LLM_API_KEY_STORAGE_KEY]: normalized.apiKey,
    [LLM_BASE_URL_STORAGE_KEY]: normalized.baseUrl,
    [LLM_MODEL_STORAGE_KEY]: normalized.model,
  });

  return normalized;
}

async function buildLLMHeaders(settingsOverride) {
  const settings = settingsOverride || (await getLLMSettings());
  const headers = {};

  if (settings.apiKey) {
    headers["X-LLM-Api-Key"] = settings.apiKey;
  }
  if (settings.baseUrl) {
    headers["X-LLM-Base-Url"] = settings.baseUrl;
  }
  if (settings.model) {
    headers["X-LLM-Model"] = settings.model;
  }

  return headers;
}

async function requestJson(apiBase, path, options = {}) {
  const url = `${normalizeApiBase(apiBase)}${path}`;
  const { llm, headers: optionHeaders, ...fetchOptions } = options;
  const llmHeaders = await buildLLMHeaders(llm);

  let response;
  try {
    response = await fetch(url, {
      ...fetchOptions,
      headers: {
        "Content-Type": "application/json",
        ...llmHeaders,
        ...(optionHeaders || {}),
      },
    });
  } catch (error) {
    throw new Error(
      `无法连接后端：${url}。请确认本地 FastAPI 已启动，且地址和端口正确。`
    );
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const detail = data?.detail;
    if (typeof detail === "string" && detail) {
      throw new Error(detail);
    }
    throw new Error(`接口请求失败（HTTP ${response.status}）`);
  }

  return data;
}

export function checkHealth(apiBase) {
  return requestJson(apiBase, "/api/health");
}

export function testLLMConnection(apiBase, settings) {
  return requestJson(apiBase, "/api/llm/test", {
    method: "POST",
    body: "{}",
    llm: settings,
  });
}

export function parseSubtitles(apiBase, rawSubtitle) {
  return requestJson(apiBase, "/api/subtitles/parse", {
    method: "POST",
    // raw 既可以是 BCC JSON 字符串，也可以是已经解析成对象的字幕文档。
    body: JSON.stringify({ raw: rawSubtitle }),
  });
}

export function generateNote(apiBase, rawSubtitle, title) {
  return requestJson(apiBase, "/api/notes/generate", {
    method: "POST",
    body: JSON.stringify({
      raw: rawSubtitle,
      title: title || null,
    }),
  });
}

export function generateQuiz(apiBase, rawSubtitle, title) {
  return requestJson(apiBase, "/api/quiz/generate", {
    method: "POST",
    body: JSON.stringify({
      raw: rawSubtitle,
      title: title || null,
    }),
  });
}

export function askVideoQuestion(apiBase, payload) {
  return requestJson(apiBase, "/api/qa/ask", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

function parseExportFilename(disposition, fallback = "videonote-export.md") {
  if (!disposition) {
    return fallback;
  }

  const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1]);
    } catch {
      // 编码异常时继续使用普通 filename 或默认值。
    }
  }

  const asciiMatch = disposition.match(/filename="?([^";]+)"?/i);
  if (asciiMatch?.[1]) {
    return asciiMatch[1];
  }

  return fallback;
}

export async function exportMarkdown(apiBase, payload) {
  const url = `${normalizeApiBase(apiBase)}/api/export/markdown`;
  const llmHeaders = await buildLLMHeaders();

  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...llmHeaders,
      },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    throw new Error(
      `无法连接后端：${url}。请确认 FastAPI 已启动，且地址和端口正确。`
    );
  }

  if (!response.ok) {
    const data = await response.json().catch(() => null);
    const detail = data?.detail;
    throw new Error(
      typeof detail === "string" && detail
        ? detail
        : `导出失败（HTTP ${response.status}）`
    );
  }

  const blob = await response.blob();
  const filename = parseExportFilename(
    response.headers.get("Content-Disposition")
  );

  return { blob, filename };
}
