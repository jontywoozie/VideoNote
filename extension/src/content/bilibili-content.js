/*
 * B 站页面内容脚本。
 *
 * 它运行在 B 站页面的隔离环境中，但网络请求仍使用当前页面的来源和登录 Cookie，
 * 因此比扩展后台直接请求更接近 B 站播放器自己的请求。
 *
 * M2.2 只负责读取字幕；M2.3 会在这里继续加入播放器跳转控制。
 */

(() => {
  if (globalThis.__videoNoteBilibiliContentInstalled) {
    return;
  }
  globalThis.__videoNoteBilibiliContentInstalled = true;

  const VIDEO_PATH_RE = /\/video\/(BV[0-9A-Za-z]+)/;

  function normalizeSubtitleUrl(url) {
    if (!url) {
      return "";
    }
    if (url.startsWith("//")) {
      return `https:${url}`;
    }
    return url;
  }

  function pickSubtitleTrack(tracks) {
    if (!Array.isArray(tracks) || tracks.length === 0) {
      return null;
    }

    function score(track) {
      const language = String(track.lan || "").toLowerCase();
      let value = 0;

      if (language === "zh-cn" || language === "zh-hans" || language === "zh") {
        value += 120;
      } else if (language.startsWith("zh")) {
        value += 90;
      } else if (language.startsWith("en")) {
        value += 30;
      }

      // 同语言下优先非 AI 轨道；字段含义随 B 站接口可能变化，因此只做弱排序。
      if (track.ai_status === 0 && track.ai_type === 0) {
        value += 5;
      }

      return value;
    }

    return [...tracks].sort((left, right) => score(right) - score(left))[0];
  }

  function getPageContext() {
    const match = location.pathname.match(VIDEO_PATH_RE);
    const pageParam = new URLSearchParams(location.search).get("p");
    const page = Math.max(1, Number.parseInt(pageParam || "1", 10) || 1);

    return {
      bvid: match?.[1] || "",
      page,
    };
  }

  function getContextKey(context) {
    return `${context.bvid}:${context.page}`;
  }

  let currentContextKey = getContextKey(getPageContext());

  function detectContextChange(video, source) {
    const nextContext = getPageContext();
    const nextKey = getContextKey(nextContext);

    if (!nextContext.bvid || nextKey === currentContextKey) {
      return false;
    }

    currentContextKey = nextKey;
    broadcastPlaybackState(video || getMainVideo(), true, {
      contextChanged: true,
      source,
    });
    return true;
  }

  function getMainVideo() {
    const videos = Array.from(document.querySelectorAll("video"));
    const playerContainerSelector =
      "#bilibili-player, #bofqi, .bpx-player-container, .bilibili-player-video";

    return (
      videos.find((video) => video.closest?.(playerContainerSelector)) ||
      videos[0] ||
      null
    );
  }

  function getPlaybackState() {
    const video = getMainVideo();
    if (!video) {
      throw {
        code: "VIDEO_NOT_FOUND",
        message: "当前页面没有找到 HTML5 视频播放器。",
      };
    }

    return {
      ...getPageContext(),
      currentTime: video.currentTime,
      duration: Number.isFinite(video.duration) ? video.duration : null,
      paused: video.paused,
    };
  }

  let lastPlaybackBroadcastAt = 0;

  function broadcastPlaybackState(video, force = false, extra = {}) {
    if (!video || !chrome.runtime?.id) {
      return;
    }

    const now = Date.now();
    if (!force && now - lastPlaybackBroadcastAt < 180) {
      return;
    }
    lastPlaybackBroadcastAt = now;

    const payload = {
      type: "VIDEO_PLAYBACK_UPDATE",
      ...getPageContext(),
      currentTime: video.currentTime,
      duration: Number.isFinite(video.duration) ? video.duration : null,
      paused: video.paused,
      ...extra,
    };

    try {
      chrome.runtime.sendMessage(payload, () => {
        // 侧边栏未打开时没有接收方，lastError 属于预期情况。
        void chrome.runtime.lastError;
      });
    } catch {
      // 扩展重载后旧内容脚本的 runtime 上下文可能失效，忽略本次广播。
    }
  }

  let playbackTrackerInstalled = false;

  function installPlaybackTracker() {
    if (playbackTrackerInstalled) {
      return;
    }
    playbackTrackerInstalled = true;

    const handlePlaybackEvent = (event) => {
      const video = event.target;
      if (!(video instanceof HTMLVideoElement) || video !== getMainVideo()) {
        return;
      }

      if (detectContextChange(video, event.type)) {
        return;
      }

      const isSeek = event.type === "seeked" || event.type === "seeking";
      broadcastPlaybackState(
        video,
        isSeek || event.type === "play",
        isSeek ? { seeked: true } : {}
      );
    };

    for (const eventName of [
      "timeupdate",
      "seeking",
      "seeked",
      "play",
      "pause",
      "loadedmetadata",
    ]) {
      document.addEventListener(eventName, handlePlaybackEvent, true);
    }
  }

  installPlaybackTracker();

  let navigationTrackerInstalled = false;

  function installNavigationTracker() {
    if (navigationTrackerInstalled) {
      return;
    }
    navigationTrackerInstalled = true;

    const notifyNavigation = () => {
      detectContextChange(getMainVideo(), "navigation");
    };

    for (const methodName of ["pushState", "replaceState"]) {
      const originalMethod = window.history[methodName];
      if (typeof originalMethod !== "function") {
        continue;
      }

      window.history[methodName] = function (...args) {
        const result = originalMethod.apply(this, args);
        window.setTimeout(notifyNavigation, 0);
        return result;
      };
    }

    window.addEventListener("popstate", notifyNavigation);
  }

  installNavigationTracker();

  async function fetchJson(url) {
    let response;
    try {
      response = await fetch(url, {
        method: "GET",
        credentials: "include",
        headers: {
          Accept: "application/json",
        },
      });
    } catch (error) {
      throw {
        code: "NETWORK_ERROR",
        message: `请求 B 站接口失败：${error.message}`,
      };
    }

    if (!response.ok) {
      throw {
        code: "HTTP_ERROR",
        message: `B 站接口返回 HTTP ${response.status}`,
      };
    }

    try {
      return await response.json();
    } catch {
      throw {
        code: "INVALID_JSON",
        message: "B 站接口返回的不是有效 JSON，可能触发了风控或登录失效。",
      };
    }
  }

  async function fetchSubtitleDocument(url) {
    const subtitleUrl = normalizeSubtitleUrl(url);

    // 字幕 CDN 链接通常自带临时 auth_key，不需要再带 B 站 Cookie。
    try {
      const response = await fetch(subtitleUrl, { credentials: "omit" });
      if (response.ok) {
        return await response.json();
      }
    } catch {
      // 继续尝试带 Cookie 的方式。
    }

    const response = await fetch(subtitleUrl, { credentials: "include" });
    if (!response.ok) {
      throw {
        code: "SUBTITLE_DOWNLOAD_FAILED",
        message: `字幕文件下载失败：HTTP ${response.status}`,
      };
    }
    return response.json();
  }

  async function resolveCid(bvid) {
    const pageParam = new URLSearchParams(location.search).get("p");
    const requestedPage = Math.max(
      1,
      Number.parseInt(pageParam || "1", 10) || 1
    );

    let title = document.title.replace(/_?哔哩哔哩_bilibili$/, "");
    let firstError = null;

    try {
      const pageList = await fetchJson(
        `https://api.bilibili.com/x/player/pagelist?bvid=${encodeURIComponent(bvid)}`
      );

      if (pageList.code === 0 && Array.isArray(pageList.data) && pageList.data.length) {
        const page = pageList.data[requestedPage - 1] || pageList.data[0];
        if (page?.cid) {
          return {
            cid: page.cid,
            page: requestedPage,
            title,
            pages: pageList.data.length,
          };
        }
      }

      firstError = firstError || {
        code: "PAGE_LIST_ERROR",
        message: pageList.message || "无法获取分 P 信息",
        bilibiliCode: pageList.code,
      };
    } catch (error) {
      firstError = error;
    }

    // 兼容单 P 视频和 pagelist 被风控的情况：view 接口也会返回 cid/pages。
    try {
      const view = await fetchJson(
        `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`
      );

      if (view.code === 0 && view.data?.cid) {
        const pages = Array.isArray(view.data.pages) ? view.data.pages : [];
        const page = pages[requestedPage - 1];
        return {
          cid: page?.cid || view.data.cid,
          page: requestedPage,
          title: view.data.title || title,
          pages: pages.length || 1,
        };
      }

      throw {
        code: "VIEW_ERROR",
        message: view.message || "无法获取视频信息",
        bilibiliCode: view.code,
      };
    } catch (error) {
      if (firstError) {
        throw firstError;
      }
      throw error;
    }
  }

  async function fetchPlayerData(bvid, cid) {
    const query = `bvid=${encodeURIComponent(bvid)}&cid=${encodeURIComponent(cid)}`;
    const endpoints = [
      `https://api.bilibili.com/x/player/wbi/v2?${query}`,
      `https://api.bilibili.com/x/player/v2?${query}`,
    ];

    let lastError = null;

    for (const url of endpoints) {
      try {
        const player = await fetchJson(url);
        if (player.code === 0) {
          return player.data;
        }

        lastError = {
          code: "PLAYER_API_ERROR",
          message: player.message || "播放器接口返回错误",
          bilibiliCode: player.code,
        };

        // -352 通常是风控/校验失败；换旧接口再试一次。
        if (player.code !== -352 && player.code !== -403) {
          break;
        }
      } catch (error) {
        lastError = error;
      }
    }

    throw lastError || {
      code: "PLAYER_API_ERROR",
      message: "无法获取播放器信息",
    };
  }

  async function extractCurrentVideoSubtitle() {
    const match = location.pathname.match(VIDEO_PATH_RE);
    if (!match) {
      return {
        ok: false,
        code: "NOT_VIDEO",
        message: "当前页面不是 B 站视频播放页。",
      };
    }

    const bvid = match[1];

    let videoContext;
    try {
      videoContext = await resolveCid(bvid);
    } catch (error) {
      return {
        ok: false,
        code: error.code || "CID_RESOLVE_FAILED",
        message: `无法解析视频 cid：${error.message || "未知错误"}`,
        bilibiliCode: error.bilibiliCode,
      };
    }

    let playerData;
    try {
      playerData = await fetchPlayerData(bvid, videoContext.cid);
    } catch (error) {
      return {
        ok: false,
        code: error.code || "PLAYER_REQUEST_FAILED",
        message: `无法获取字幕列表：${error.message || "未知错误"}`,
        bilibiliCode: error.bilibiliCode,
      };
    }

    const subtitleInfo = playerData?.subtitle || {};
    const tracks = Array.isArray(subtitleInfo.subtitles)
      ? subtitleInfo.subtitles
      : [];

    if (tracks.length === 0) {
      const loggedIn = Boolean(playerData?.login_mid);
      return {
        ok: false,
        code: "NO_SUBTITLE_TRACK",
        loggedIn,
        message: loggedIn
          ? [
              "没有读取到 B 站字幕轨道。VideoNote 暂不支持语音识别，只能使用视频自带的 CC/AI 字幕。",
              "请按以下顺序检查：",
              "1. 在 B 站播放器的“字幕”菜单中确认该视频是否有字幕，并手动开启一次；",
              "2. 如果字幕刚生成或页面刚加载，等待几秒后点击“重新读取字幕”；",
              "3. 如果视频确实没有字幕，请更换带 CC/AI 字幕的视频。",
            ].join("\n")
          : "当前浏览器未登录 B 站，或登录态未生效。请先在 B 站页面登录，并在播放器中手动打开一次字幕后点击“重新读取字幕”。",
        context: {
          bvid,
          cid: videoContext.cid,
          title: videoContext.title,
        },
      };
    }

    const selectedTrack = pickSubtitleTrack(tracks);
    if (!selectedTrack?.subtitle_url) {
      return {
        ok: false,
        code: "INVALID_SUBTITLE_TRACK",
        message: "字幕轨道缺少 subtitle_url。",
      };
    }

    let raw;
    try {
      raw = await fetchSubtitleDocument(selectedTrack.subtitle_url);
    } catch (error) {
      return {
        ok: false,
        code: error.code || "SUBTITLE_DOWNLOAD_FAILED",
        message: error.message || "字幕文件下载失败。",
      };
    }

    if (!raw || !Array.isArray(raw.body)) {
      return {
        ok: false,
        code: "INVALID_BCC_DOCUMENT",
        message: "字幕文件不是预期的 BCC JSON（缺少 body 数组）。",
      };
    }

    const videoUrl = new URL(`/video/${bvid}`, location.origin);
    if (videoContext.page > 1) {
      videoUrl.searchParams.set("p", String(videoContext.page));
    }

    return {
      ok: true,
      data: {
        source: "bilibili",
        bvid,
        cid: videoContext.cid,
        page: videoContext.page,
        url: videoUrl.toString(),
        title: videoContext.title,
        language: selectedTrack.lan_doc || selectedTrack.lan || "未知语言",
        languageCode: selectedTrack.lan || "",
        trackCount: tracks.length,
        cueCount: raw.body.length,
        raw,
      },
    };
  }

  function waitForVideoMetadata(video) {
    if (Number.isFinite(video.duration) || video.readyState >= 1) {
      return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
      const timeoutId = window.setTimeout(() => {
        cleanup();
        reject(new Error("等待视频元数据超时。"));
      }, 3000);

      function cleanup() {
        window.clearTimeout(timeoutId);
        video.removeEventListener("loadedmetadata", handleLoaded);
      }

      function handleLoaded() {
        cleanup();
        resolve();
      }

      video.addEventListener("loadedmetadata", handleLoaded, { once: true });
    });
  }

  async function seekVideo(seconds) {
    const requestedTime = Number(seconds);
    if (!Number.isFinite(requestedTime) || requestedTime < 0) {
      throw {
        code: "INVALID_SEEK_TIME",
        message: "跳转时间必须是不小于 0 的数字。",
      };
    }

    const video = getMainVideo();
    if (!video) {
      throw {
        code: "VIDEO_NOT_FOUND",
        message: "当前页面没有找到 HTML5 视频播放器。",
      };
    }

    await waitForVideoMetadata(video);

    const duration = Number.isFinite(video.duration) ? video.duration : null;
    const targetTime = duration
      ? Math.min(requestedTime, Math.max(0, duration - 0.05))
      : requestedTime;

    // 设置 currentTime 后，B站自定义播放器通常会同步进度条和字幕。
    video.currentTime = targetTime;

    // 侧边栏点击经过消息传递后不一定仍保留页面播放手势，
    // 因此自动播放可能被浏览器拦截；跳转本身已经完成，用户可手动点播放。
    const playPromise = video.play?.();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {});
    }

    broadcastPlaybackState(video, true, { seeked: true });

    return {
      requestedTime,
      currentTime: video.currentTime,
      duration,
      paused: video.paused,
    };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "GET_BILIBILI_SUBTITLE") {
      extractCurrentVideoSubtitle()
        .then(sendResponse)
        .catch((error) => {
          sendResponse({
            ok: false,
            code: error.code || "UNKNOWN_CONTENT_ERROR",
            message: error.message || "内容脚本发生未知错误。",
          });
        });

      // 异步 sendResponse 必须返回 true，让消息通道保持打开。
      return true;
    }

    if (message?.type === "GET_VIDEO_PLAYBACK") {
      try {
        sendResponse({ ok: true, data: getPlaybackState() });
      } catch (error) {
        sendResponse({
          ok: false,
          code: error.code || "PLAYBACK_STATE_FAILED",
          message: error.message || "读取播放状态失败。",
        });
      }
      return false;
    }

    if (message?.type === "SEEK_VIDEO") {
      seekVideo(message.seconds)
        .then((data) => sendResponse({ ok: true, data }))
        .catch((error) => {
          sendResponse({
            ok: false,
            code: error.code || "SEEK_FAILED",
            message: error.message || "视频跳转失败。",
          });
        });

      return true;
    }

    return false;
  });
})();
