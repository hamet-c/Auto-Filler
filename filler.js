// Applier fill engine. Injected on demand; safe to inject repeatedly.
(() => {
  // Deliberately no "already loaded, reuse it" shortcut here. A tab that ran an
  // earlier build still holds that build's function, and calling it would keep
  // applying stale logic after the extension is updated -- so every injection
  // installs this copy.

  // Rules are checked in order; the first match wins, so specific patterns
  // (e.g. "linkedin") must come before generic ones (e.g. "website/url").
  const TEXT_RULES = [
    { key: "schoolEmail", re: /(school|university|college|student|academic).{0,12}e-?mail|e-?mail.{0,12}(school|university|college|student|academic)/ },
    { key: "email", re: /e-?mail/ },
    // Must precede phone: "Phone Extension" would otherwise receive the whole
    // number. No profile value exists for this key, so the field is left alone.
    // "ext" is matched as its own token (also in ids like "phone_ext") so words
    // like "text"/"external" don't trip it.
    { key: "phoneExtension", re: /extension|(^|[^a-z])ext([^a-z]|$)/ },
    // Same idea for the pickers that sit beside a phone box (Workday's "Phone
    // Device Type" and "Country Phone Code"): they are about the phone, but
    // the number itself is never one of their options.
    { key: "phoneDetail", re: /phone.{0,12}(type|code)|(country|device).{0,12}phone|(dial|calling).?code/ },
    { key: "phone", re: /phone|mobile|\bcell\b|\btel\b/ },
    { key: "firstName", re: /first.?name|given.?name|\bfname\b/ },
    { key: "lastName", re: /last.?name|family.?name|surname|\blname\b/ },
    // Must precede fullName: Workday names this field "legalNameSection_middleName",
    // which would otherwise match legal.?name and receive the full name.
    { key: "middleName", re: /middle.?name|middle.?initial|\bmiddle\b(?!\s*school)/ },
    { key: "fullName", re: /full.?name|legal.?name|your.?name|complete.?name/, exact: ["name"] },
    { key: "linkedin", re: /linked.?in/ },
    { key: "github", re: /git.?hub/ },
    { key: "website", re: /website|portfolio|personal.?site|\burl\b/ },
    { key: "workAuth", re: /authoriz|legally.{0,20}work|eligible.{0,20}work|right to work/ },
    { key: "sponsorship", re: /sponsor/ },
    { key: "over18", re: /\b18\b|eighteen/ },
    { key: "address2", re: /address.?(line)?.?2|\bapt\b|suite|unit.?number|address.?(cont|extra|additional)/ },
    { key: "address1", re: /address.?(line)?.?1|street|\baddress\b/ },
    { key: "city", re: /\bcity\b|\btown\b/ },
    { key: "zip", re: /\bzip\b|postal/ },
    { key: "country", re: /country|nationality/ },
    { key: "state", re: /\bstate\b|province|region/ },
    // The specific education fields come before "school": labels such as
    // "University GPA" or "College Major" name the school only as context.
    { key: "major", re: /major|field.?of.?study|discipline|concentration/ },
    { key: "gpa", re: /\bgpa\b|grade.?point/ },
    { key: "degree", re: /degree|qualification/ },
    { key: "gradYear", re: /grad(uation)?.?year|year.?of.?grad|class.?of|end.?year/ },
    { key: "school", re: /school|university|college|institution|alma.?mater/ },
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
    { key: "location", re: /location|where.{0,30}based|\bbased in\b/ }
  ];

  // Keys whose labels are naturally long questions ("Will you now or in the
  // future require sponsorship...?"). Every other key is a short field name,
  // so a long label that happens to mention one -- "Describe a project you
  // built using GitHub" -- is an essay prompt, not that field.
  const QUESTION_KEYS = new Set([
    "workAuth", "sponsorship", "over18", "hearAbout", "salary", "availableDate",
    "gender", "hispanic", "race", "veteran", "disability", "pronouns"
  ]);
  const MAX_FIELD_LABEL_WORDS = 10;

  // Values that are typed, never picked from a list. A menu that matches one of
  // these keys is about the field (its type, its format), not asking for it.
  const TEXT_ONLY_KEYS = new Set([
    "phone", "email", "schoolEmail", "firstName", "middleName", "lastName", "fullName",
    "linkedin", "github", "website", "address1", "address2", "zip"
  ]);

  // Dropdowns label states and countries either way round, so the profile's
  // "California" has to find "CA" and vice versa.
  const STATES = {
    alabama: "al", alaska: "ak", arizona: "az", arkansas: "ar", california: "ca", colorado: "co",
    connecticut: "ct", delaware: "de", "district of columbia": "dc", florida: "fl", georgia: "ga",
    hawaii: "hi", idaho: "id", illinois: "il", indiana: "in", iowa: "ia", kansas: "ks", kentucky: "ky",
    louisiana: "la", maine: "me", maryland: "md", massachusetts: "ma", michigan: "mi", minnesota: "mn",
    mississippi: "ms", missouri: "mo", montana: "mt", nebraska: "ne", nevada: "nv",
    "new hampshire": "nh", "new jersey": "nj", "new mexico": "nm", "new york": "ny",
    "north carolina": "nc", "north dakota": "nd", ohio: "oh", oklahoma: "ok", oregon: "or",
    pennsylvania: "pa", "puerto rico": "pr", "rhode island": "ri", "south carolina": "sc",
    "south dakota": "sd", tennessee: "tn", texas: "tx", utah: "ut", vermont: "vt", virginia: "va",
    washington: "wa", "west virginia": "wv", wisconsin: "wi", wyoming: "wy"
  };
  const ALIAS_GROUPS = [
    ...Object.entries(STATES),
    ["united states", "united states of america", "usa", "us", "u.s.", "u.s.a."]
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

  // Answers picked from a fixed set of choices, as opposed to typed ones.
  const CHOICE_KEYS = new Set(QUESTION_RULES.map((r) => r.key));
  // In ruleFor's source list, the id/name and nearby-label sources start here.
  const WEAK_SOURCE_INDEX = 3;

  // The browser's own autocomplete tokens are the most reliable signal there
  // is, so they are trusted before any guessing from label text.
  const AUTOCOMPLETE_MAP = {
    "given-name": "firstName",
    "additional-name": "middleName",
    "family-name": "lastName",
    "name": "fullName",
    "email": "email",
    "tel": "phone",
    "tel-national": "phone",
    "tel-extension": "phoneExtension",
    "street-address": "address1",
    "address-line1": "address1",
    "address-line2": "address2",
    "address-level2": "city",
    "address-level1": "state",
    "postal-code": "zip",
    "country": "country",
    "country-name": "country",
    "url": "website"
  };

  const PLACEHOLDER_TEXT = /^(select|choose|please|pick|--|—|none|start typing|search)/;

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

  // Custom widgets often keep their visible label as a sibling a few levels up
  // rather than associating it properly. Only trust an ancestor that wraps
  // this field alone -- otherwise a neighbouring field's label leaks in, which
  // is how "Address Line 2" used to inherit "Address Line 1".
  function nearbyLabelText(el) {
    let node = el.parentElement;
    for (let i = 0; i < 4 && node; i++, node = node.parentElement) {
      const siblings = node.querySelectorAll(
        'input:not([type="hidden"]), select, textarea, [role="combobox"], button[aria-haspopup]'
      );
      if (siblings.length > 1) return "";
      const lab = node.querySelector("label, legend");
      if (lab) {
        const t = norm(lab.textContent);
        if (t) return t;
      }
    }
    return "";
  }

  function nameIdText(el) {
    return norm(
      [
        el.name,
        el.id,
        el.getAttribute("data-testid"),
        el.getAttribute("data-automation-id"),
        el.getAttribute("data-qa")
      ].join(" ")
    );
  }

  function matchRules(text) {
    if (!text) return null;
    const clean = text.replace(/[*:]/g, "").trim();
    for (const rule of TEXT_RULES) {
      if (rule.re.test(text)) return rule.key;
      if (rule.exact && rule.exact.includes(clean)) return rule.key;
    }
    return null;
  }

  // Sources are consulted most-trustworthy first, instead of being mashed into
  // one string where a junk id can outrank a perfectly good <label>.
  function ruleFor(el) {
    const ac = norm(el.getAttribute("autocomplete"));
    if (ac && ac !== "off" && ac !== "on") {
      const token = ac.split(/\s+/).pop();
      if (Object.prototype.hasOwnProperty.call(AUTOCOMPLETE_MAP, token)) {
        return AUTOCOMPLETE_MAP[token];
      }
    }
    const essayBox = el instanceof HTMLTextAreaElement;
    const freeText = (essayBox || el instanceof HTMLInputElement) && !isDropdownField(el);
    const sources = [
      labelTextFor(el),
      norm(el.getAttribute("aria-label")),
      norm(el.getAttribute("placeholder")),
      nameIdText(el),
      nearbyLabelText(el)
    ];
    for (let i = 0; i < sources.length; i++) {
      const source = sources[i];
      if (!source || /\bsearch\b/.test(source)) continue;
      const key = matchRules(source);
      if (!key) continue;
      // A picked answer ("No, I do not have a disability") only goes into a
      // plain text box whose own visible text asks that question. Ids carry
      // the name of the section they sit in -- Workday's disability form has
      // "selfIdentifiedDisabilityData--employeeId" -- and a nearby label can
      // be the section heading, so neither is evidence on its own.
      if (freeText && CHOICE_KEYS.has(key) && i >= WEAK_SOURCE_INDEX) continue;
      // A label long enough to be a whole question only takes the answer to a
      // question -- never a name or a link. Essay boxes are held to the same
      // rule, except for a short "Address" label on a multi-line box.
      if (QUESTION_KEYS.has(key)) return key;
      if (source.split(" ").length > MAX_FIELD_LABEL_WORDS) return null;
      if (essayBox && key !== "address1") return null;
      return key;
    }
    return null;
  }

  function describeField(el) {
    return [
      labelTextFor(el),
      norm(el.getAttribute("aria-label")),
      norm(el.getAttribute("placeholder")),
      nameIdText(el)
    ].join(" ");
  }

  function isVisible(el) {
    return el.getClientRects().length > 0;
  }

  function classChain(el) {
    let s = "";
    let node = el;
    for (let i = 0; i < 3 && node; i++, node = node.parentElement) {
      s += " " + String(node.className || "");
    }
    return s;
  }

  // A field that is really a dropdown: it opens a menu instead of taking text.
  function isDropdownField(el) {
    const role = el.getAttribute("role");
    if (role === "combobox" || role === "listbox") return true;
    const ariaAuto = el.getAttribute("aria-autocomplete");
    if (ariaAuto === "list" || ariaAuto === "both") return true;
    const hasPopup = el.getAttribute("aria-haspopup");
    if (hasPopup && hasPopup !== "false") return true;
    if (el.hasAttribute("aria-expanded")) return true;
    if (el.closest('[role="combobox"],[role="listbox"]')) return true;
    if (/select__|select2|selectize|autocomplete|combobox|typeahead|react-select|dropdown|picker/i.test(classChain(el))) {
      return true;
    }
    // A read-only text box you can still focus is almost always a picker.
    if (el.tagName === "INPUT" && el.readOnly && !el.disabled) return true;
    return false;
  }

  function nativeSetter(el) {
    const proto =
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : el instanceof HTMLSelectElement
          ? HTMLSelectElement.prototype
          : HTMLInputElement.prototype;
    return Object.getOwnPropertyDescriptor(proto, "value").set;
  }

  // React stores each field's last value in a private tracker. Writing through
  // the native setter bypasses it, so React compares "new value vs new value",
  // concludes nothing changed, and never updates its form state -- the box
  // looks filled but the form still considers it empty on submit. Rewinding
  // the tracker to the old value makes React see a real change.
  function rewindTracker(el, previous) {
    const tracker = el._valueTracker;
    if (tracker && typeof tracker.setValue === "function") tracker.setValue(previous);
  }

  // Entering and leaving a field is what marks it "touched", and that is what
  // validation libraries (Formik, react-hook-form, Angular) wait for before
  // they accept a value. React 17+ listens for focusin/focusout rather than
  // focus/blur, so both of each pair must fire.
  //
  // The real focus()/blur() are preferred, since they emit both events and
  // move :focus for free -- but Chrome silently drops focus events while the
  // window itself is not focused, which is exactly the state while the
  // extension popup is open. A field filled that way shows the text yet stays
  // "untouched", and the form reports it missing until it is clicked by hand.
  // So each call watches whether the real one produced an event, and sends the
  // pair itself when it did not.
  function enterField(el) {
    if (document.activeElement === el) return;
    let fired = false;
    const spy = () => (fired = true);
    el.addEventListener("focus", spy);
    try {
      el.focus({ preventScroll: true });
    } catch (e) {
      /* not focusable; the synthetic events below still apply */
    }
    el.removeEventListener("focus", spy);
    if (fired) return;
    el.dispatchEvent(new FocusEvent("focus", { bubbles: false }));
    el.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  }

  function leaveField(el) {
    let fired = false;
    const spy = () => (fired = true);
    el.addEventListener("blur", spy);
    if (document.activeElement === el) el.blur();
    el.removeEventListener("blur", spy);
    if (fired) return;
    el.dispatchEvent(new FocusEvent("blur", { bubbles: false }));
    el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  }

  // Set value the way controlled inputs expect: through the native setter,
  // with the event sequence a real keystroke would produce.
  function setNativeValue(el, value, { change = true, blur = true } = {}) {
    const previous = el.value;
    const last = String(value).slice(-1);
    pressKeyDown(el, last);
    nativeSetter(el).call(el, value);
    rewindTracker(el, previous);
    el.dispatchEvent(
      new InputEvent("input", { bubbles: true, inputType: "insertText", data: String(value) })
    );
    pressKeyUp(el, last);
    if (change) el.dispatchEvent(new Event("change", { bubbles: true }));
    if (blur) leaveField(el);
  }

  // Fallback for fields that reject a single bulk write: type it character by
  // character, exactly as a person would.
  async function typeSlowly(el, value) {
    enterField(el);
    const setter = nativeSetter(el);
    setter.call(el, "");
    rewindTracker(el, value);
    for (const ch of String(value)) {
      const previous = el.value;
      pressKeyDown(el, ch);
      setter.call(el, previous + ch);
      rewindTracker(el, previous);
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: ch }));
      pressKeyUp(el, ch);
      await sleep(8);
    }
    el.dispatchEvent(new Event("change", { bubbles: true }));
    leaveField(el);
  }

  function clickLike(el) {
    el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true }));
    el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  }

  function pressKeyDown(el, k) {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
  }

  function pressKeyUp(el, k) {
    el.dispatchEvent(new KeyboardEvent("keyup", { key: k, bubbles: true, cancelable: true }));
  }

  function pressKey(el, k) {
    pressKeyDown(el, k);
    pressKeyUp(el, k);
  }

  function fillInput(el, value) {
    if (el.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    // Focus first so the field goes through the same focus/blur cycle as a
    // real edit; forms that validate on "touched" depend on seeing both.
    enterField(el);
    setNativeValue(el, value);
    return true;
  }

  // Other spellings of the same answer: "california" -> ["ca"], "us" -> ["united states", ...].
  function aliasesFor(w) {
    const group = ALIAS_GROUPS.find((g) => g.includes(w));
    return group ? group.filter((a) => a !== w) : [];
  }

  const words = (s) => ` ${s.replace(/[^a-z0-9]+/g, " ").trim()} `;

  function bestMatch(candidates, want, textOf) {
    const w = norm(want);
    if (!w) return null;
    const exact = [w, ...aliasesFor(w)];
    const wantWords = words(w);
    return (
      candidates.find((c) => exact.includes(textOf(c))) ||
      candidates.find((c) => textOf(c).startsWith(w)) ||
      candidates.find((c) => textOf(c).includes(w)) ||
      // An option that is a shorter form of the answer must appear in it as
      // whole words: "CA" is not inside "California" just because "ca" is.
      candidates.find((c) => {
        const t = words(textOf(c));
        return t.trim().length > 1 && wantWords.includes(t);
      }) ||
      null
    );
  }

  // A choice already made -- by hand, or by an earlier fill -- is left alone,
  // the same as text that is already in a box. The first option showing on
  // its own is only the browser's default, not a choice.
  function selectHasChoice(el) {
    const current = el.options[el.selectedIndex];
    if (!current || current.value === "" || PLACEHOLDER_TEXT.test(norm(current.textContent))) return false;
    return el.selectedIndex > 0 || current.defaultSelected;
  }

  function fillSelect(el, value) {
    if (selectHasChoice(el)) return false;
    const options = Array.from(el.options).filter((o) => o.value !== "");
    const match =
      bestMatch(options, value, (o) => norm(o.textContent)) ||
      bestMatch(options, value, (o) => norm(o.value));
    if (!match || el.value === match.value) return false;
    // A hidden select (select2 and friends) cannot take focus; only give a
    // visible one the touched cycle.
    const visible = isVisible(el);
    if (visible) enterField(el);
    setNativeValue(el, match.value, { blur: false });
    if (visible) leaveField(el);
    return true;
  }

  const OPTION_SELECTOR =
    '[role="option"], [role="listbox"] li, [role="menuitem"], .select2-results__option, .select__option, li[data-value]';

  function allOptions() {
    return Array.from(document.querySelectorAll(OPTION_SELECTOR)).filter(
      (o) => isVisible(o) && norm(o.textContent)
    );
  }

  // Prefer the menu this field actually owns, then whatever appeared as a
  // result of opening it. `strict` counts only newly-appeared options, which
  // is what tells us a menu has closed again; the relaxed form also falls back
  // to anything on screen, which is what finds the menu in the first place.
  function optionsFor(el, before, strict) {
    const owned = el.getAttribute("aria-controls") || el.getAttribute("aria-owns");
    if (owned) {
      for (const id of owned.split(/\s+/)) {
        const box = document.getElementById(id);
        if (box && isVisible(box)) {
          const opts = Array.from(box.querySelectorAll(OPTION_SELECTOR)).filter((o) => isVisible(o));
          if (opts.length) return opts;
        }
      }
    }
    const now = allOptions();
    const fresh = now.filter((o) => !before.has(o));
    if (fresh.length || strict) return fresh;
    return now;
  }

  async function waitForOptions(el, before, timeout = 1200) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const opts = optionsFor(el, before, false);
      if (opts.length) return opts;
      await sleep(100);
    }
    return [];
  }

  function committed(el) {
    const text = el.tagName === "INPUT" ? norm(el.value) : norm(el.textContent);
    return Boolean(text) && !PLACEHOLDER_TEXT.test(text);
  }

  // Whether the widget actually took the selection. For a field we typed into,
  // its own text proves nothing -- we put it there -- so the real signal is the
  // menu closing in response to the pick.
  function accepted(el, before, typeable) {
    if (!typeable) return committed(el);
    if (optionsFor(el, before, true).length > 0) return false;
    return Boolean(norm(el.value)) || Boolean(shownChoice(el));
  }

  // The answer a searchable menu displays beside its search box. react-select
  // (Greenhouse) empties the box on a pick and shows the choice in its own
  // element, so the box being empty does not mean nothing was picked. Only
  // the field's own wrapper is read -- climbing as far as its label would
  // mistake the question for an answer.
  function shownChoice(el) {
    let node = el.parentElement;
    for (let i = 0; i < 3 && node; i++, node = node.parentElement) {
      if (node.querySelector("label, legend")) break;
      if (node.querySelectorAll('input:not([type="hidden"]), select, textarea').length > 1) break;
      const text = norm(node.textContent);
      if (text) return PLACEHOLDER_TEXT.test(text) ? "" : text;
    }
    return "";
  }

  // One routine for every non-native dropdown: open it, let it filter if it
  // takes typing, click the matching option, and fall back to the keyboard.
  async function fillDropdown(el, value) {
    const typeable = el.tagName === "INPUT" && !el.readOnly;
    const before = new Set(allOptions());

    enterField(el);
    clickLike(el);

    if (typeable) {
      setNativeValue(el, value, { change: false, blur: false });
      pressKey(el, value.slice(-1));
    }

    let options = await waitForOptions(el, before);
    let pick = bestMatch(options, value, (o) => norm(o.textContent));

    // Some widgets only render their menu once a key is pressed.
    if (!pick && typeable) {
      pressKey(el, "ArrowDown");
      options = await waitForOptions(el, before, 600);
      pick = bestMatch(options, value, (o) => norm(o.textContent));
    }

    if (pick) {
      clickLike(pick);
      await sleep(150);
      if (accepted(el, before, typeable)) return true;
      // The click did not take: try selecting it with the keyboard instead.
      pressKey(el, "ArrowDown");
      pressKey(el, "Enter");
      await sleep(150);
      if (accepted(el, before, typeable)) return true;
    }

    if (typeable && el.value) {
      // No menu matched, but the typed text may still be a valid free answer.
      // A pick-only menu (react-select) discards it on leaving, so only call it
      // answered if the text is still there afterwards.
      el.dispatchEvent(new Event("change", { bubbles: true }));
      pressKey(el, "Escape");
      leaveField(el);
      await sleep(100);
      return Boolean(norm(el.value)) || Boolean(shownChoice(el));
    }

    pressKey(el, "Escape");
    leaveField(el);
    await sleep(80);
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
      const labelledBy = roleGroup.getAttribute("aria-labelledby");
      if (labelledBy) {
        const text = norm(
          labelledBy.split(/\s+/).map((id) => document.getElementById(id)?.textContent || "").join(" ")
        );
        if (text) return text;
      }
    }
    // Fall back to the text of a small common ancestor -- minus the answers
    // themselves. A race question offering "Hispanic or Latino" as an option
    // must not read as the Hispanic question.
    let node = group[0].parentElement;
    for (let i = 0; i < 4 && node; i++, node = node.parentElement) {
      if (group.every((r) => node.contains(r))) {
        const text = textWithoutAnswers(node, group);
        if (text.length < 400) return text;
        break;
      }
    }
    return "";
  }

  function textWithoutAnswers(node, group) {
    let text = " " + norm(node.textContent) + " ";
    const answers = group.map(radioLabel).filter(Boolean).sort((a, b) => b.length - a.length);
    for (const answer of answers) text = text.split(` ${answer} `).join(" ");
    // Labels can sit flush against each other with no space between them.
    for (const answer of answers) if (answer.length > 3) text = text.split(answer).join(" ");
    return norm(text);
  }

  function radioLabel(radio) {
    return labelTextFor(radio) || norm(radio.value);
  }

  // Returns the profile key it answered, or null.
  function fillRadioGroup(group, profile) {
    const question = questionTextFor(group);
    if (!question) return null;
    const rule = QUESTION_RULES.find((r) => r.re.test(question));
    if (!rule) return null;
    const want = norm(profile[rule.key]);
    if (!want) return null;
    if (group.some((r) => r.checked)) return null;
    const pick =
      group.find((r) => radioLabel(r) === want) ||
      group.find((r) => radioLabel(r).startsWith(want)) ||
      group.find((r) => radioLabel(r).includes(want));
    if (!pick) return null;
    pick.click();
    pick.dispatchEvent(new Event("change", { bubbles: true }));
    return rule.key;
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

  function flagForReview(el) {
    const target = el.closest('[role="combobox"]') || el;
    target.style.outline = "2px solid #d29922";
    target.style.outlineOffset = "1px";
  }

  function showToast(count, unresolved) {
    const old = document.getElementById("applier-toast");
    if (old) old.remove();
    const toast = document.createElement("div");
    toast.id = "applier-toast";
    let msg =
      count > 0 ? `Applier: filled ${count} field${count === 1 ? "" : "s"}` : "Applier: no matching fields found";
    if (unresolved > 0) {
      msg += ` · ${unresolved} dropdown${unresolved === 1 ? "" : "s"} need a manual pick (outlined)`;
    }
    toast.textContent = msg;
    toast.style.cssText =
      "position:fixed;top:16px;right:16px;z-index:2147483647;background:#1a7f37;color:#fff;max-width:340px;" +
      "padding:10px 16px;border-radius:8px;font:14px/1.4 system-ui,sans-serif;box-shadow:0 4px 12px rgba(0,0,0,.25);";
    if (count === 0) toast.style.background = "#57606a";
    else if (unresolved > 0) toast.style.background = "#9a6700";
    document.documentElement.appendChild(toast);
    setTimeout(() => toast.remove(), 4500);
  }

  // One sweep over every ordinary field. Deliberately re-queries the DOM each
  // time so it can be run again after the page re-renders: a framework that
  // rebuilds a section replaces its inputs with brand new nodes, and any
  // reference captured earlier now points at a detached element.
  //
  // Safe to repeat -- fields that already hold a value are left alone, so a
  // second sweep only fills what is genuinely still empty.
  function sweepFields(profile, dropdownQueue, written, placed) {
    const radioGroups = new Map();

    for (const el of document.querySelectorAll("input, textarea, select")) {
      const type = (el.type || "").toLowerCase();
      if (["hidden", "password", "file", "submit", "button", "image", "checkbox"].includes(type)) continue;
      const isSelect = el instanceof HTMLSelectElement;
      // Hidden <select>s still get filled: widgets like select2 hide the real
      // select behind a styled control but listen for its change event.
      if (!isVisible(el) && !isSelect) continue;
      if (el.disabled) continue;

      if (type === "radio") {
        const groupKey = el.name || el.closest("fieldset,[role='radiogroup']") || el.parentElement;
        if (!radioGroups.has(groupKey)) radioGroups.set(groupKey, []);
        radioGroups.get(groupKey).push(el);
        continue;
      }

      let isDropdown = !isSelect && isDropdownField(el);
      if (el.readOnly && !isDropdown) continue;

      const key = ruleFor(el);
      if (!key) continue;

      if (TEXT_ONLY_KEYS.has(key) && (isSelect || isDropdown)) {
        // A real menu can't hold a typed value. A text box that merely looks
        // like a picker (autocomplete classes on an email field) is still
        // typed into, the ordinary way.
        if (isSelect || el.readOnly) continue;
        isDropdown = false;
      }
      let value = profile[key];
      if (value == null || value === "") continue;

      // "Middle Initial" boxes want one letter, not the whole name. Setting
      // .value programmatically ignores maxlength, so trim it ourselves.
      if (key === "middleName" && (el.maxLength === 1 || /initial/.test(describeField(el)))) {
        value = String(value).trim().charAt(0);
      }

      if (isSelect) {
        if (fillSelect(el, value)) placed.add(key);
      } else if (isDropdown) {
        dropdownQueue.push([el, key, String(value)]);
      } else {
        if (el.value && el.value.trim() !== "") continue; // never overwrite what's already there
        if (fillInput(el, String(value))) {
          written.push([el, String(value)]);
          placed.add(key);
        }
      }
    }

    for (const group of radioGroups.values()) {
      const key = fillRadioGroup(group, profile);
      if (key) placed.add(key);
    }
  }

  // Dropdowns rendered as buttons or wrappers rather than form controls.
  function collectWidgets(profile, dropdownQueue) {
    const widgets = Array.from(
      document.querySelectorAll('button[aria-haspopup], [role="combobox"]:not(input):not(select):not(textarea)')
    ).filter((b) => isVisible(b) && !b.disabled && !b.querySelector("input, select, textarea"));

    for (const widget of widgets) {
      const key = ruleFor(widget);
      if (!key || TEXT_ONLY_KEYS.has(key)) continue;
      const value = profile[key];
      if (value == null || value === "") continue;
      dropdownQueue.push([widget, key, String(value)]);
    }
  }

  // The popup holds window focus while it is open, and it may still be closing
  // when this runs. Real focus events are better than synthetic ones, so give
  // focus a moment to come back before touching anything. Only the top frame
  // can tell: an embedded application form (Greenhouse in an iframe) reports
  // no focus until one of its own fields has it.
  async function waitForWindowFocus(timeout = 400) {
    if (window !== window.top) return;
    const start = Date.now();
    while (!document.hasFocus() && Date.now() - start < timeout) await sleep(50);
  }

  const runFill = async function () {
    const stored = await chrome.storage.sync.get("profile");
    await waitForWindowFocus();
    const profile = derived(stored.profile || {});
    const placed = new Set();
    const written = [];
    const attempted = new WeakSet();
    let unresolved = 0;

    // Custom dropdowns are driven one at a time, since opening one menu closes
    // another. Anything already attempted is left alone on later rounds.
    const runDropdowns = async (queue, flag) => {
      for (const [el, key, value] of queue) {
        if (attempted.has(el) || committed(el)) continue;
        attempted.add(el);
        if (await fillDropdown(el, value)) {
          placed.add(key);
        } else if (flag) {
          flagForReview(el);
          unresolved++;
        }
      }
    };

    const dropdownQueue = [];
    sweepFields(profile, dropdownQueue, written, placed);
    collectWidgets(profile, dropdownQueue);
    await runDropdowns(dropdownQueue, true);

    // Committing a dropdown often makes the page rebuild the section around it
    // -- picking a country rewrites the whole address block -- which discards
    // fields that were already filled. Sweeping again refills whatever went
    // missing, including the replacement nodes that the rebuild created.
    if (dropdownQueue.length) {
      await sleep(350);
      const repairQueue = [];
      sweepFields(profile, repairQueue, written, placed);
      collectWidgets(profile, repairQueue);
      // Only elements the first round never touched reach this point, so an
      // unresolved one here still deserves to be flagged.
      await runDropdowns(repairQueue, true);
    }

    // Last resort for a field that took the value but whose framework threw it
    // away: retype it one character at a time, exactly as a person would.
    // Only an emptied box qualifies. One that now reads differently was
    // reformatted, not rejected -- "5551234567" shown as "(555) 123-4567" --
    // and retyping into a formatter would scramble it.
    await sleep(250);
    for (const [el, value] of written) {
      if (el.isConnected && el.value.trim() === "") {
        await typeSlowly(el, value);
      }
    }

    if (placed.size > 0 || unresolved > 0 || window === window.top) showToast(placed.size, unresolved);
  };

  // A full pass takes a few seconds, since every custom dropdown has to be
  // opened and given time to settle. Ignore a second trigger while one is
  // still running -- two passes would race for the same menus.
  window.__applierFill = async function () {
    if (window.__applierBusy) return;
    window.__applierBusy = true;
    try {
      await runFill();
    } finally {
      window.__applierBusy = false;
    }
  };

  // Returned so executeScript resolves only once the fill is done; the on-page
  // button stays in its "Filling…" state until then.
  return window.__applierFill();
})();
