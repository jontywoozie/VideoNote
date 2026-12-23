export const DEFAULT_API_BASE = "http://127.0.0.1:8000";

const STORAGE_KEY = "apiBase";

export function normalizeApiBase(apiBase) {
  return (apiBase || DEFAULT_API_BASE).trim().replace(/\/+$/, "");
}

export async function getApiBase() {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  return normalizeApiBase(result[STORAGE_KEY]);
}

export async function saveApiBase(apiBase) {
  const normalized = normalizeApiBase(apiBase);
  await chrome.storage.local.set({ [STORAGE_KEY]: normalized });
  return normalized;
}

async function requestJson(apiBase, path, options = {}) {
  const url = `${normalizeApiBase(apiBase)}${path}`;

  let response;
  try {
    response = await fetch(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
    });
  } catch (error) {
    throw new Error(
      `无法连接后端：${url}。请确认 FastAPI 已启动，且地址和端口正确。`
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

  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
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
