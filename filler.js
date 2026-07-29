// Applier fill engine. Injected on demand; safe to inject repeatedly.
(() => {
  if (window.__applierFill) {
    window.__applierFill();
    return;
  }

  // Rules are checked in order; the first match wins, so specific patterns
  // (e.g. "linkedin") must come before generic ones (e.g. "website/url").
  const TEXT_RULES = [
    { key: "schoolEmail", re: /(school|university|college|student|academic).{0,12}e-?mail|e-?mail.{0,12}(school|university|college|student|academic)/ },
    { key: "email", re: /e-?mail/ },
    { key: "phone", re: /phone|mobile|\bcell\b|\btel\b/ },
    { key: "firstName", re: /first.?name|given.?name|\bfname\b/ },
    { key: "lastName", re: /last.?name|family.?name|surname|\blname\b/ },
    { key: "fullName", re: /full.?name|legal.?name|your.?name|complete.?name/, exact: ["name"] },
    { key: "linkedin", re: /linked.?in/ },
    { key: "github", re: /git.?hub/ },
    { key: "website", re: /website|portfolio|personal.?site|\burl\b/ },
    { key: "workAuth", re: /authoriz|legally.{0,20}work|eligible.{0,20}work|right to work/ },
    { key: "sponsorship", re: /sponsor/ },
    { key: "over18", re: /\b18\b|eighteen/ },
    { key: "address2", re: /address.?(line)?.?2|\bapt\b|suite|unit.?number/ },
    { key: "address1", re: /address.?(line)?.?1|street|\baddress\b/ },
    { key: "city", re: /\bcity\b|\btown\b/ },
    { key: "zip", re: /\bzip\b|postal/ },
    { key: "country", re: /country|nationality/ },
    { key: "state", re: /\bstate\b|province|region/ },
    { key: "school", re: /school|university|college|institution|alma.?mater/ },
    { key: "major", re: /major|field.?of.?study|discipline|concentration/ },
    { key: "degree", re: /degree|qualification/ },
    { key: "gpa", re: /\bgpa\b|grade.?point/ },
    { key: "gradYear", re: /grad(uation)?.?year|year.?of.?grad|class.?of|end.?year/ },
    { key: "gradDate", re: /graduat/ },
    { key: "pronouns", re: /pronoun/ },
    { key: "gender", re: /gender|\bsex\b/ },
    { key: "hispanic", re: /hispanic|latin/ },
    { key: "race", re: /\brace\b|ethnic/ },
    { key: "veteran", re: /veteran/ },
    { key: "disability", re: /disab/ },
    { key: "hearAbout", re: /hear.?about|how.?did.?you.?(hear|find)|referral.?source/ },
    { key: "salary", re: /salary|compensation|desired.?pay/ },
    { key: "availableDate", re: /start.?date|date.?available|available.?to.?start|earliest.?start/ },
    { key: "location", re: /location|based/ }
  ];

  // Question patterns for radio groups / yes-no dropdowns, matched against
  // the question text near the group.
  const QUESTION_RULES = [
    { key: "workAuth", re: /authoriz|legally.{0,20}work|eligible.{0,20}work|right to work/ },
    { key: "sponsorship", re: /sponsor/ },
    { key: "over18", re: /\b18\b|eighteen/ },
    { key: "hispanic", re: /hispanic|latin/ },
    { key: "gender", re: /gender|\bsex\b/ },
    { key: "race", re: /\brace\b|ethnic/ },
    { key: "veteran", re: /veteran/ },
    { key: "disability", re: /disab/ }
  ];

  const norm = (s) => (s || "").replace(/\s+/g, " ").trim().toLowerCase();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function labelTextFor(el) {
    let text = "";
    if (el.id) {
      const lab = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (lab) text += " " + lab.textContent;
    }
    const wrapping = el.closest("label");
    if (wrapping) text += " " + wrapping.textContent;
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
      for (const id of labelledBy.split(/\s+/)) {
        const ref = document.getElementById(id);
        if (ref) text += " " + ref.textContent;
      }
    }
    return norm(text);
  }

  // Custom widgets (react-select etc.) often keep the visible label as a
  // sibling a few levels up rather than associating it properly.
  function nearbyLabelText(el) {
    let node = el.parentElement;
    for (let i = 0; i < 4 && node; i++, node = node.parentElement) {
      const lab = node.querySelector("label");
      if (lab && norm(lab.textContent)) return norm(lab.textContent);
    }
    return "";
  }

  function descriptorFor(el) {
    let desc = norm(
      [
        el.getAttribute("autocomplete"),
        labelTextFor(el),
        el.getAttribute("aria-label"),
        el.getAttribute("placeholder"),
        el.name,
        el.id,
        el.getAttribute("data-testid")
      ].join(" ")
    );
    if (!desc || /^(off|on)$/.test(desc)) desc = nearbyLabelText(el);
    return desc;
  }

  function ruleFor(el) {
    const desc = descriptorFor(el);
    if (!desc || /\bsearch\b/.test(desc)) return null;
    const label = labelTextFor(el).replace(/[*:]/g, "").trim();
    for (const rule of TEXT_RULES) {
      if (rule.re.test(desc)) return rule.key;
      if (rule.exact && rule.exact.includes(label)) return rule.key;
    }
    return null;
  }

  function isVisible(el) {
    return el.getClientRects().length > 0;
  }

  // A text input that is really a dropdown: typing filters a menu of options.
  function isComboboxInput(el) {
    if (el.getAttribute("role") === "combobox") return true;
    const ariaAuto = el.getAttribute("aria-autocomplete");
    if (ariaAuto === "list" || ariaAuto === "both") return true;
    if (el.getAttribute("aria-haspopup") === "listbox") return true;
    if (el.closest('[role="combobox"]')) return true;
    const cls = String(el.className) + " " + String((el.parentElement && el.parentElement.className) || "");
    return /select__|select2|selectize|autocomplete|combobox|typeahead/i.test(cls);
  }

  // Set value the way React/Vue-controlled inputs expect: through the native
  // setter, then fire the events frameworks listen for.
  function setNativeValue(el, value, events = ["input", "change", "blur"]) {
    const proto =
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : el instanceof HTMLSelectElement
          ? HTMLSelectElement.prototype
          : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(el, value);
    for (const type of events) {
      el.dispatchEvent(new Event(type, { bubbles: true }));
    }
  }

  function clickLike(el) {
    el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  }

  function pressEscape(el) {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    el.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape", bubbles: true }));
  }

  function fillInput(el, value) {
    if (el.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    setNativeValue(el, value);
    return true;
  }

  function bestMatch(candidates, want, textOf) {
    const w = norm(want);
    if (!w) return null;
    return (
      candidates.find((c) => textOf(c) === w) ||
      candidates.find((c) => textOf(c).startsWith(w)) ||
      candidates.find((c) => textOf(c).includes(w)) ||
      candidates.find((c) => textOf(c).length > 1 && w.includes(textOf(c)))
    );
  }

  function fillSelect(el, value) {
    const options = Array.from(el.options).filter((o) => o.value !== "");
    const match =
      bestMatch(options, value, (o) => norm(o.textContent)) ||
      bestMatch(options, value, (o) => norm(o.value));
    if (!match || el.value === match.value) return false;
    setNativeValue(el, match.value, ["input", "change"]);
    return true;
  }

  // Options rendered by dropdown widgets (often in a portal at document root).
  function visibleMenuOptions() {
    const sel = '[role="option"], [role="listbox"] li, .select2-results__option, .select__option';
    return Array.from(document.querySelectorAll(sel)).filter(
      (o) => isVisible(o) && norm(o.textContent)
    );
  }

  async function waitForMenuOptions(timeout = 1500) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const opts = visibleMenuOptions();
      if (opts.length > 0) return opts;
      await sleep(120);
    }
    return [];
  }

  // Type into a combobox input, wait for its suggestion menu, click the match.
  async function fillComboboxInput(el, value) {
    el.focus();
    clickLike(el);
    setNativeValue(el, value, ["input"]);
    const options = await waitForMenuOptions();
    const pick = bestMatch(options, value, (o) => norm(o.textContent));
    if (pick) {
      clickLike(pick);
      await sleep(120);
      return true;
    }
    // No menu appeared (or no match): leave the typed text as a plain value.
    el.dispatchEvent(new Event("change", { bubbles: true }));
    pressEscape(el);
    el.blur();
    return true;
  }

  // Workday-style dropdowns: a button that opens a listbox.
  async function fillDropdownButton(btn, profile) {
    const key = ruleFor(btn);
    if (!key) return false;
    const value = profile[key];
    if (value == null || value === "") return false;

    const current = norm(btn.textContent);
    if (current && !/select|choose|please|^-+$|^—/.test(current)) return false; // already answered
    if (current === norm(value)) return false;

    clickLike(btn);
    const options = await waitForMenuOptions();
    const pick = bestMatch(options, value, (o) => norm(o.textContent));
    if (pick) {
      clickLike(pick);
      await sleep(120);
      return true;
    }
    pressEscape(btn);
    return false;
  }

  function questionTextFor(group) {
    const fieldset = group[0].closest("fieldset");
    if (fieldset) {
      const legend = fieldset.querySelector("legend");
      if (legend) return norm(legend.textContent);
    }
    const roleGroup = group[0].closest('[role="group"],[role="radiogroup"]');
    if (roleGroup) {
      const aria = roleGroup.getAttribute("aria-label");
      if (aria) return norm(aria);
    }
    // Fall back to the text of a small common ancestor.
    let node = group[0].parentElement;
    for (let i = 0; i < 4 && node; i++, node = node.parentElement) {
      if (group.every((r) => node.contains(r))) {
        const text = norm(node.textContent);
        if (text.length < 400) return text;
        break;
      }
    }
    return "";
  }

  function radioLabel(radio) {
    return labelTextFor(radio) || norm(radio.value);
  }

  function fillRadioGroup(group, profile) {
    const question = questionTextFor(group);
    if (!question) return false;
    const rule = QUESTION_RULES.find((r) => r.re.test(question));
    if (!rule) return false;
    const want = norm(profile[rule.key]);
    if (!want) return false;
    if (group.some((r) => r.checked)) return false;
    const pick =
      group.find((r) => radioLabel(r) === want) ||
      group.find((r) => radioLabel(r).startsWith(want)) ||
      group.find((r) => radioLabel(r).includes(want));
    if (!pick) return false;
    pick.click();
    pick.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  function derived(profile) {
    const p = { ...profile };
    if (!p.fullName && (p.firstName || p.lastName)) {
      p.fullName = [p.firstName, p.lastName].filter(Boolean).join(" ");
    }
    if (!p.gradYear && p.gradDate) {
      const m = p.gradDate.match(/\d{4}/);
      if (m) p.gradYear = m[0];
    }
    if (!p.location && p.city) {
      p.location = [p.city, p.state].filter(Boolean).join(", ");
    }
    return p;
  }

  function showToast(count) {
    const old = document.getElementById("applier-toast");
    if (old) old.remove();
    const toast = document.createElement("div");
    toast.id = "applier-toast";
    toast.textContent =
      count > 0 ? `Applier: filled ${count} field${count === 1 ? "" : "s"}` : "Applier: no matching fields found";
    toast.style.cssText =
      "position:fixed;top:16px;right:16px;z-index:2147483647;background:#1a7f37;color:#fff;" +
      "padding:10px 16px;border-radius:8px;font:14px/1.4 system-ui,sans-serif;box-shadow:0 4px 12px rgba(0,0,0,.25);";
    if (count === 0) toast.style.background = "#57606a";
    document.documentElement.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
  }

  window.__applierFill = async function () {
    const stored = await chrome.storage.sync.get("profile");
    const profile = derived(stored.profile || {});
    let filled = 0;

    const fields = document.querySelectorAll("input, textarea, select");
    const radioGroups = new Map();
    const comboboxQueue = [];

    for (const el of fields) {
      const type = (el.type || "").toLowerCase();
      if (["hidden", "password", "file", "submit", "button", "image", "checkbox"].includes(type)) continue;
      const isSelect = el instanceof HTMLSelectElement;
      // Hidden <select>s still get filled: widgets like select2 hide the real
      // select behind a styled control but listen for its change event.
      if (!isVisible(el) && !isSelect) continue;
      if (el.disabled || el.readOnly) continue;

      if (type === "radio") {
        const groupKey = el.name || el.closest("fieldset,[role='radiogroup']") || el.parentElement;
        if (!radioGroups.has(groupKey)) radioGroups.set(groupKey, []);
        radioGroups.get(groupKey).push(el);
        continue;
      }

      const key = ruleFor(el);
      if (!key) continue;
      const value = profile[key];
      if (value == null || value === "") continue;

      if (isSelect) {
        if (fillSelect(el, value)) filled++;
      } else if (isComboboxInput(el)) {
        comboboxQueue.push([el, String(value)]); // handled one at a time below
      } else {
        if (el.value && el.value.trim() !== "") continue; // never overwrite what's already there
        if (fillInput(el, String(value))) filled++;
      }
    }

    for (const group of radioGroups.values()) {
      if (fillRadioGroup(group, profile)) filled++;
    }

    // Custom dropdowns are interacted with sequentially, since opening one
    // menu closes another.
    for (const [el, value] of comboboxQueue) {
      if (el.value && el.value.trim() !== "") continue;
      if (await fillComboboxInput(el, value)) filled++;
    }

    const dropdownButtons = document.querySelectorAll(
      'button[aria-haspopup="listbox"], [role="combobox"]:not(input):not(select):not(textarea)'
    );
    for (const btn of dropdownButtons) {
      if (!isVisible(btn) || btn.disabled) continue;
      if (btn.querySelector("input, select, textarea")) continue; // wrapper of a combobox input already handled
      if (await fillDropdownButton(btn, profile)) filled++;
    }

    if (filled > 0 || window === window.top) showToast(filled);
  };

  window.__applierFill();
})();
