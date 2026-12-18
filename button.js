// Puts a "Fill with Applier" button on pages that contain a job application.
// Runs in every frame: an embedded form (Greenhouse in an iframe) is only
// visible from inside its own frame, so each frame reports what it finds and
// the top frame draws the single button.
(() => {
  const IS_TOP = window === window.top;
  const HOST_ID = "applier-button";
  const LABEL = "⚡ Fill with Applier";

  // Sites that only host job applications. Here any personal field is enough;
  // elsewhere the form also has to ask for something only an employer would.
  const ATS_HOSTS =
    /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|myworkdaysite\.com|smartrecruiters\.com|icims\.com|jobvite\.com|workable\.com|taleo\.net|applytojob\.com|breezy\.hr|recruitee\.com|teamtailor\.com|pinpointhq\.com|avature\.net|ats\.rippling\.com|recruiting\.paylocity\.com|jobs\.dayforcehcm\.com)$/;

  const EMAIL = /e-?mail/;
  const PERSONAL =
    /\bname\b|(first|last|full|legal|given|family).?name|phone|linked.?in|git.?hub|school|university|degree|gender|ethnic|\brace\b|veteran|disab|sponsor|authoriz/;
  const JOB_ONLY =
    /linked.?in|resume|résumé|\bcv\b|cover.?letter|sponsorship|authorized.{0,20}work|veteran|desired.?(salary|pay)/;
  const RESUME = /resume|résumé|\bcv\b|curriculum vitae/;
  const IGNORE = /search|filter|keyword/;

  const FIELD_SELECTOR =
    'input:not([type="hidden"]):not([type="password"]):not([type="search"]):not([type="submit"]):not([type="button"]),' +
    'textarea, select, button[aria-haspopup], [role="combobox"]';

  const norm = (s) => (s || "").replace(/\s+/g, " ").trim().toLowerCase();

  function describe(el) {
    const parts = ["aria-label", "placeholder", "name", "id", "autocomplete", "data-automation-id"].map((a) =>
      el.getAttribute(a)
    );
    for (const label of el.labels || []) parts.push(label.textContent);
    for (const id of (el.getAttribute("aria-labelledby") || "").split(/\s+/)) {
      if (id) parts.push(document.getElementById(id)?.textContent);
    }
    return norm(parts.join(" "));
  }

  // Upload boxes are usually hidden behind a styled button, with the word
  // "Resume" somewhere in the small block around them.
  function isResumeUpload(el) {
    let node = el;
    for (let i = 0; i < 4 && node; i++, node = node.parentElement) {
      const text = norm(node.textContent);
      if (text.length > 300) return false;
      if (RESUME.test(text)) return true;
    }
    return RESUME.test(describe(el));
  }

  function hasApplicationForm() {
    let emails = 0;
    let personal = 0;
    let jobOnly = false;
    for (const el of document.querySelectorAll(FIELD_SELECTOR)) {
      if (el.type === "file") {
        jobOnly = jobOnly || isResumeUpload(el);
        continue;
      }
      const text = describe(el);
      const isEmail = EMAIL.test(text);
      const isPersonal = !isEmail && PERSONAL.test(text);
      const isJobOnly = JOB_ONLY.test(text);
      if ((!isEmail && !isPersonal && !isJobOnly) || IGNORE.test(text)) continue;
      if (!el.getClientRects().length) continue;
      if (isEmail) emails++;
      if (isPersonal) personal++;
      if (isJobOnly) jobOnly = true;
    }
    // An email box alone is a login or a job-alert signup, not an application.
    if (ATS_HOSTS.test(location.hostname)) return personal > 0;
    return jobOnly && personal > 0 && personal + emails >= 2;
  }

  // ---- The button itself (top frame only) ----

  let host = null;
  let dismissed = false;
  let formHere = false;
  const framesWithForm = new Set();

  function buildButton() {
    const el = document.createElement("div");
    el.id = HOST_ID;
    // Sits above the bottom corner, where reCAPTCHA badges and chat bubbles live.
    el.style.cssText =
      "all:initial!important;position:fixed!important;right:20px!important;bottom:90px!important;z-index:2147483646!important;";
    // A shadow root keeps the page's CSS off the button, and keeps the button
    // out of the fill engine's own search for fields.
    const root = el.attachShadow({ mode: "closed" });
    root.innerHTML = `
      <style>
        .wrap { display: flex; border-radius: 999px; overflow: hidden; background: #1a7f37;
          box-shadow: 0 4px 14px rgba(0,0,0,.3); }
        button { all: unset; box-sizing: border-box; cursor: pointer; color: #fff;
          font: 600 14px/1.2 system-ui, sans-serif; }
        button:hover { background: #116329; }
        button:focus-visible { outline: 2px solid #fff; outline-offset: -4px; border-radius: 999px; }
        button:disabled { cursor: progress; background: #57606a; }
        .fill { padding: 12px 10px 12px 18px; }
        .hide { padding: 12px 14px 12px 10px; font-weight: 400; }
        @media print { .wrap { display: none; } }
      </style>
      <div class="wrap">
        <button class="fill" type="button"></button>
        <button class="hide" type="button" title="Hide until the page is reloaded" aria-label="Hide Applier button">✕</button>
      </div>`;
    const fill = root.querySelector(".fill");
    fill.textContent = LABEL;

    // isTrusted: only a real press counts, so a page cannot click the button
    // from script and collect the saved profile.
    fill.addEventListener("click", async (event) => {
      if (!event.isTrusted) return;
      fill.disabled = true;
      fill.textContent = "Filling…";
      try {
        await chrome.runtime.sendMessage({ type: "fill" });
        fill.textContent = LABEL;
      } catch (e) {
        // The extension was updated or reloaded under this tab, which cuts the
        // old button off from it.
        fill.textContent = chrome.runtime?.id ? LABEL : "Refresh page to use Applier";
      }
      fill.disabled = false;
    });
    root.querySelector(".hide").addEventListener("click", () => {
      dismissed = true;
      render();
    });
    return el;
  }

  function render() {
    const show = !dismissed && (formHere || framesWithForm.size > 0);
    if (!show) {
      host?.remove();
      return;
    }
    host = host || buildButton();
    if (!host.isConnected) document.documentElement.appendChild(host);
  }

  if (IS_TOP) {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (msg?.type !== "frame-form") return;
      if (msg.found) framesWithForm.add(msg.frameId);
      else framesWithForm.delete(msg.frameId);
      render();
      sendResponse(true);
    });
  }

  // ---- Watching the page ----

  function check() {
    const found = hasApplicationForm();
    if (IS_TOP) {
      formHere = found;
      // A removed iframe never gets to say its form is gone.
      if (framesWithForm.size && !document.querySelector("iframe")) framesWithForm.clear();
      render();
    } else if (found !== formHere) {
      report(found);
    }
  }

  // A frame can be ready before the page around it is listening, so the news
  // only counts as told once the top frame has answered.
  async function report(found) {
    try {
      if (await chrome.runtime.sendMessage({ type: "frame-form", found })) {
        formHere = found;
        return;
      }
    } catch (e) {
      /* treated the same as no answer */
    }
    scheduleCheck(1000);
  }

  // Most application sites render the form late, and swap it between steps
  // without a page load. Checks are spaced out so busy pages stay cheap.
  let timer = null;
  function scheduleCheck(delay) {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      // Cut off by an extension reload: stop watching.
      if (!chrome.runtime?.id) return observer.disconnect();
      check();
    }, delay);
  }
  const observer = new MutationObserver(() => scheduleCheck(700));
  observer.observe(document.documentElement, { childList: true, subtree: true });
  check();
})();
