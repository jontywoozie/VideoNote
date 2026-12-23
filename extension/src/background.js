// 点击扩展图标时直接打开侧边栏，而不是弹出一个小窗口。
if (chrome.sidePanel?.setPanelBehavior) {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((error) => console.error("设置侧边栏行为失败：", error));
}
