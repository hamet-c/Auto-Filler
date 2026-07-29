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
  if (!tab || !tab.id) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      files: ["filler.js"]
    });
    window.close();
  } catch (e) {
    status.textContent = "Can't fill this page";
  }
});

// Save automatically when a field loses focus, so closing the popup never loses data.
for (const el of fields) {
  el.addEventListener("change", save);
}

load();
