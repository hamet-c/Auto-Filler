# Applier — Application Autofill

A Chrome extension that fills internship/job application forms with your saved info in one keystroke. Works on Greenhouse, Lever, Ashby, and most standard application forms — including ones embedded in iframes.

## Install (one time)

1. Open Chrome and go to `chrome://extensions`
2. Turn on **Developer mode** (toggle, top-right)
3. Click **Load unpacked** and select this folder (`Applier`)
4. Pin the extension: puzzle-piece icon in the toolbar → pin **Applier**

## Set up your profile (one time)

Click the Applier icon and fill in your info — name, email, phone, address, links, education, work eligibility. It saves automatically and syncs with your Chrome profile. Anything you leave blank is simply skipped when filling.

## Use it

On any application page, either:

- Press the green **⚡ Fill with Applier** button on the page (bottom-right), or
- Press **Alt+Shift+F**, or
- Click the Applier icon → **Fill this page**

A green toast tells you how many fields it filled. Then you just review, attach your resume, answer the essay questions, and submit.

## Good to know

- The on-page button appears only when the page looks like a job application. If it doesn't show up on one, the shortcut and the toolbar icon still work. Its **✕** hides it until you reload the page.
- After installing or updating the extension, refresh any tabs that were already open so the button can appear in them.
- It **never overwrites** something already typed into a field.
- Dropdowns are matched by option text, so enter values the way forms show them: state as `California` (not `CA`), country as `United States`, degree as `Bachelor of Science`.
- Yes/No questions (work authorization, sponsorship, 18+) are answered on both dropdowns and radio buttons.
- The self-identification section is optional — leave anything blank and it won't touch that question.
- Custom dropdowns are handled too: type-to-search comboboxes (Greenhouse/Ashby style), listbox buttons and read-only pickers (Workday style), and menus rendered elsewhere on the page. Each one is opened, matched, and confirmed — if clicking the option doesn't take, it falls back to the keyboard.
- **Any dropdown it can't resolve gets an orange outline**, and the toast tells you how many need a manual pick. So a dropdown it misses is visible rather than silently wrong.
- Values are written the way a real keystroke would arrive (focus → keydown → input → keyup → change → blur), so React/Vue forms register them in their own state, not just on screen. Fields that reject a bulk write — masked phone boxes and strictly-controlled inputs — are detected afterwards and retyped one character at a time.
- **Limitations:** file uploads (resume) must still be done by hand, and custom essay questions are yours to write.

## Changing the shortcut

`chrome://extensions/shortcuts` → Applier → set whatever key you like.
