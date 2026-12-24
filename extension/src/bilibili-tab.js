export const BILIBILI_VIDEO_URL_RE =
  /^https?:\/\/(?:www\.)?bilibili\.com\/video\/(BV[0-9A-Za-z]+)/;

export function isBilibiliVideoUrl(url) {
  return Boolean(url && BILIBILI_VIDEO_URL_RE.test(url));
}

export function parseBilibiliVideoContext(url) {
  if (!isBilibiliVideoUrl(url)) {
    return null;
  }

  try {
    const parsedUrl = new URL(url);
    const match = parsedUrl.pathname.match(/\/video\/(BV[0-9A-Za-z]+)/);
    const page = Math.max(
      1,
      Number.parseInt(parsedUrl.searchParams.get("p") || "1", 10) || 1
    );

    return match ? { bvid: match[1], page } : null;
  } catch {
    return null;
  }
}

async function queryActiveTab() {
  const [tab] = await chrome.tabs.query({
    active: true,
    currentWindow: true,
  });

  return tab || null;
}

async function getActiveTab() {
  const tab = await queryActiveTab();

  if (!tab?.id) {
    throw new Error("找不到当前浏览器标签页。");
  }

  if (!isBilibiliVideoUrl(tab.url)) {
    throw new Error(
      "请先在当前标签页打开 B 站视频播放页（地址形如 bilibili.com/video/BV...）。"
    );
  }

  return tab;
}

export async function isActiveBilibiliVideoPage() {
  return Boolean(await getActiveBilibiliContext());
}

export async function getActiveBilibiliContext() {
  try {
    const tab = await queryActiveTab();
    if (!tab?.id) {
      return null;
    }

    return parseBilibiliVideoContext(tab.url);
  } catch {
    return null;
  }
}

function withTimeout(promise, timeoutMs, message) {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = window.setTimeout(() => {
      const error = new Error(message);
      error.code = "BILIBILI_TIMEOUT";
      reject(error);
    }, timeoutMs);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    window.clearTimeout(timer);
  });
}

async function ensureContentScript(tabId) {
  try {
    await withTimeout(
      chrome.scripting.executeScript({
        target: { tabId },
        files: ["src/content/bilibili-content.js"],
      }),
      10000,
      "注入 B 站读取脚本超时，请刷新 B 站页面后重试。"
    );
  } catch (error) {
    if (error.code === "BILIBILI_TIMEOUT") {
      throw error;
    }
    throw new Error(
      `无法在当前 B 站页面注入读取脚本：${error.message}。请刷新 B 站页面后重试。`
    );
  }
}

async function sendToBilibiliTab(message, unavailableMessage) {
  const tab = await getActiveTab();
  await ensureContentScript(tab.id);

  let response;
  try {
    response = await withTimeout(
      chrome.tabs.sendMessage(tab.id, message),
      20000,
      "B 站页面响应超时，请刷新视频页或点击“重新读取字幕”。"
    );
  } catch (error) {
    if (error.code === "BILIBILI_TIMEOUT") {
      throw error;
    }
    throw new Error(unavailableMessage);
  }

  if (!response) {
    throw new Error(unavailableMessage);
  }

  if (!response.ok) {
    const error = new Error(response.message || "B 站页面操作失败。");
    error.code = response.code;
    throw error;
  }

  return response.data;
}

export function readSubtitleFromActiveTab() {
  return sendToBilibiliTab(
    { type: "GET_BILIBILI_SUBTITLE" },
    "B 站页面没有响应。请刷新视频页，等待页面加载完成后重试。"
  );
}

export function seekActiveTab(seconds) {
  return sendToBilibiliTab(
    { type: "SEEK_VIDEO", seconds },
    "无法连接 B 站播放器。请刷新视频页，等待播放器加载完成后重试。"
  );
}

export function getVideoPlaybackState() {
  return sendToBilibiliTab(
    { type: "GET_VIDEO_PLAYBACK" },
    "无法读取 B 站播放状态。请刷新视频页后重试。"
  );
}
