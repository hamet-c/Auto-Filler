async function fillTab(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: ["filler.js"]
    });
  } catch (e) {
    // Pages like chrome:// or the Web Store can't be scripted; nothing to do.
  }
}

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "fill-page") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab && tab.id) fillTab(tab.id);
});

// The popup hands its Fill button here so it can close before the fill runs.
// While the popup is open it holds window focus, and Chrome drops the
// focus/blur events a form needs before it treats a field as entered. The
// short delay gives the page time to take focus back once the popup is gone.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return;

  if (msg.type === "fill" && msg.tabId) {
    setTimeout(() => fillTab(msg.tabId), 100);
    return;
  }

  // The on-page button. It waits for the reply to know the fill has finished.
  if (msg.type === "fill" && sender.tab) {
    fillTab(sender.tab.id).then(() => sendResponse(true));
    return true;
  }

  // A form inside an iframe: pass the news to the top frame, which draws the button.
  if (msg.type === "frame-form" && sender.tab) {
    chrome.tabs
      .sendMessage(
        sender.tab.id,
        { type: "frame-form", found: msg.found, frameId: sender.frameId },
        { frameId: 0 }
      )
      .then(() => sendResponse(true))
      .catch(() => sendResponse(false));
    return true;
  }
});
