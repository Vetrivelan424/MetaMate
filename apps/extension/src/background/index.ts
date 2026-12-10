// F04 lifecycle scaffold. T03/T04 add scoped inspection and command execution.
chrome.runtime.onInstalled.addListener(() => {
  void chrome.storage.local.set({ workerState: "unpaired" });
});

chrome.action.onClicked.addListener(() => {
  void chrome.action.setBadgeText({ text: "SETUP" });
  void chrome.action.setBadgeBackgroundColor({ color: "#526579" });
});
