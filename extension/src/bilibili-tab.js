export const BILIBILI_VIDEO_URL_RE =
  /^https?:\/\/(?:www\.)?bilibili\.com\/video\/(BV[0-9A-Za-z]+)/;

export function isBilibiliVideoUrl(url) {
  return Boolean(url && BILIBILI_VIDEO_URL_RE.test(url));
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({
    active: true,
    currentWindow: true,
  });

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

async function ensureContentScript(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["src/content/bilibili-content.js"],
    });
  } catch (error) {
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
    response = await chrome.tabs.sendMessage(tab.id, message);
  } catch {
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
