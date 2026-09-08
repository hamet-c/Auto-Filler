const fields = document.querySelectorAll("[data-key]");
const status = document.getElementById("status");

async function load() {
  const { profile = {} } = await chrome.storage.sync.get("profile");
  for (const el of fields) {
    el.value = profile[el.dataset.key] || "";
  }
}

async function save() {
  const profile = {};
  for (const el of fields) {
    const v = el.value.trim();
    if (v) profile[el.dataset.key] = v;
  }
  await chrome.storage.sync.set({ profile });
  status.textContent = "Saved";
  setTimeout(() => (status.textContent = ""), 1500);
}

document.getElementById("save").addEventListener("click", save);

document.getElementById("fill").addEventListener("click", async () => {
  await save();
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id || (tab.url && !/^(https?|file):/i.test(tab.url))) {
    status.textContent = "Can't fill this page";
    return;
  }
  // Ask the background to run the fill and close first. While this popup is
  // open it holds window focus, and Chrome drops the focus/blur events the
  // page's form needs before it accepts a value; closing hands focus back.
  await chrome.runtime.sendMessage({ type: "fill", tabId: tab.id });
  window.close();
});

// Save automatically when a field loses focus, so closing the popup never loses data.
for (const el of fields) {
  el.addEventListener("change", save);
}

load();
