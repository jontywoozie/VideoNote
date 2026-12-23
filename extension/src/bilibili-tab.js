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

export async function readSubtitleFromActiveTab() {
  const tab = await getActiveTab();
  await ensureContentScript(tab.id);

  let response;
  try {
    response = await chrome.tabs.sendMessage(tab.id, {
      type: "GET_BILIBILI_SUBTITLE",
    });
  } catch {
    throw new Error("B 站页面没有响应。请刷新视频页，等待页面加载完成后重试。");
  }

  if (!response) {
    throw new Error("没有收到 B 站字幕读取结果，请刷新视频页后重试。");
  }

  if (!response.ok) {
    const error = new Error(response.message || "读取 B 站字幕失败。");
    error.code = response.code;
    error.context = response.context;
    throw error;
  }

  return response.data;
}
