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
chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === "fill" && msg.tabId) setTimeout(() => fillTab(msg.tabId), 100);
});
