# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

PAM - UFRGS (Página Auxiliar à Matrícula) is a static, client-only web app that helps UFRGS Ciência da Computação (CIC) and Engenharia de Computação (ECP) students build a conflict-free class schedule. There is no backend server: everything (schedule generation, curriculum tracking, user data) runs in the browser, with user data persisted only in `localStorage`. The one exception is the AI assistant, which sends the question plus the student's completed/desired courses to `ai-worker/` (and from there to Groq) — keep the privacy notices in `Home.vue`, `AiAssistantModal.vue` and `README.md` in sync if what is sent changes. Class/section data ("turmas") is baked into a static JSON file at build time via a Python import pipeline.

## Repo layout

- `app-frontend/` — the Vue 3 + Vuetify SPA (see below). All frontend work happens here.
- `ai-worker/` — Cloudflare Worker that proxies the AI assistant to Groq (the API key is a Worker secret). Allowed origins are the comma-separated `ALLOWED_ORIGIN` in `wrangler.toml`; deployed separately with `npx wrangler deploy`. `test.mjs` calls the deployed Worker.
- `ementas_ufrgs/` — official syllabus PDFs. The app serves their extracted text from `app-frontend/public/planos_ensino/<CODE>.txt` (uppercase code), which is the only copy of the text. Source: the "Plano" links in the public curriculum report (`https://www1.ufrgs.br/PortalEnsino/GraduacaoCurriculos/plone.php?r=relatorio&curso=318&habilitacao=72&curriculo=207` for ECP); extract the text with `pdftotext -layout` (`planoParser.js` relies on that layout) into that folder.
- `turmas_data/<semestre>/` — (gitignored) raw HTML pages saved from the UFRGS Portal do Aluno, one folder per semester (e.g. `26_2`). Processed HTMLs are moved into `turmas_data/<semestre>/imported/`.
- `parser_portal.py` — the HTML parser: `parse_html_portal` extracts sections/schedules/professors, already in the `academic_data.json` format, from a saved Portal do Aluno page. Tested by `test_parser_portal.py`.
- `importar_turmas_data.py` — the importer: walks `turmas_data/`, calls into `parser_portal.py`, diffs against what's already in `academic_data.json`, prints a change report, and writes the merged result back into `app-frontend/src/data/academic_data.json`. Distinguishes CIC vs ECP by the "Grupo de Matrícula" written in the page, falling back to the filename (`cic*.html` vs `ecp*.html`). Pages without any turma are skipped. Tested by `test_importar_turmas.py`.
- `importar_turmas.sh` — thin wrapper that just cd's to repo root and runs the importer.
- `.github/workflows/ci.yml` — tests and builds on every push/PR; pushes to `master` that pass are published to GitHub Pages (https://rafaelsdes.github.io/pam-ufrgs/).

## Common commands

Frontend (run from `app-frontend/`):
```bash
npm install
npm run dev       # http://localhost:5173
npm run build      # outputs to app-frontend/dist/
npm run preview    # serve the production build locally
```

Tests (Vitest, `src/**/*.test.js`): `npm test`. The Python import has its own tests, run by hand from the repo root: `python3 -m unittest`. So does the AI worker, in `ai-worker/`: `node --test index.test.mjs`, with Groq simulated. There is no lint command. CI (`.github/workflows/ci.yml`) runs the tests and the build on push and pull requests. `src/pages/pages.test.js` renders every page on the server and compiles every `.vue`, failing on any Vue warning or on a template variable the script doesn't define (the build does not catch either).

Data import (run from repo root, after dropping new Portal do Aluno HTMLs into `turmas_data/<semestre>/`):
```bash
./importar_turmas.sh
# or directly:
python3 importar_turmas_data.py
```
Add `--reimport_from_imported` to reprocess HTMLs already moved into `imported/` (useful for testing parser changes without new source files). This script mutates `app-frontend/src/data/academic_data.json` directly — treat it as a data migration, review the printed diff report before committing.

Deploy: pushing to `master` publishes the site (see `ci.yml`). The app is served from a subfolder, so keep asset paths relative (`base: './'`, `import.meta.env.BASE_URL`). The AI worker is deployed by hand (`npx wrangler deploy` in `ai-worker/`).

## Frontend architecture

Stack: Vue 3 (`<script setup>`), Vuetify 4, Vite, no router (`currentPage` in `App.vue` is derived from the URL hash, `#/previsao`, through its `ROUTES` map, and picks the page with simple `v-if`/`v-else-if` blocks; the hash is the only state, so Back and reload work), no state management library (state lives in service singletons + `localStorage`).

**Data sources** (`src/data/`, both static JSON committed to the repo):
- `academic_data.json` — generated/maintained by the Python import pipeline. Shape: `{ courses: { cic: {...}, ecp: {...} }, turmas: { cic: [...], ecp: [...] }, last_updated, last_updated_by_curriculum }`. Course maps are keyed by course code; turmas are flat arrays of sections with `course_code`, `section_code`, `semester`, `capacity`, `capacity_by_curriculum`, `professor_name`, `ministrantes`, `schedules` (array of `{day_of_week, start_time, end_time, room}`), `curriculums`, `observacao`.
- `ufrgs_data.json` — CIC curriculum/prerequisite tree (`curriculum` array with `codigo`, `nome`, `etapa`, `creditos`, `pre_requisitos`, etc).
- `ecpCurriculum.js` — the ECP curriculum (`ecpSubjects`), written by hand in the shape `curriculumService` exposes.

**Services** (`src/services/`, plain object singletons, no classes/DI):
- `curriculumService.js` — owns the currently-selected course (`CIC`/`ECP`) as a shared Vue `ref` (`selectedCourseRef`) backed by `localStorage`, exposes curriculum/prerequisite data per course, and normalizes course-code aliases (`normalizeCurriculumCode`).
- `dataService.js` — the main data-access layer: reads `academic_data.json`, merges in any user-uploaded custom turmas, and is the single place that reads/writes all `localStorage` state (completed courses, desired courses, restrictions, saved schedules, custom turmas, plan, semester dates). `getMySchedule()` is the saved schedule marked `isMine` (the one the student enrolled in); it feeds the home page and the absence counter. **All `localStorage` keys are scoped per-course** via `_getScopedKey`/`_getItemScoped`/`_setItemScoped` (suffixed with the course code) — when adding new persisted state, always go through those helpers rather than touching `localStorage` directly, or CIC/ECP data will bleed into each other. Lists and objects go through `_readJson`/`_writeJson`, which fall back when the stored value is missing or corrupted.
- `scheduleGeneratorService.js` — the schedule-generation engine. Pure functions, no I/O. `generateRankedSchedules` does a bounded backtracking search over section combinations per selected course (capped by `MAX_EVALS`/`MAX_COMBINATIONS`/a 1.5s time budget) filtering out hard time-blocks and conflicting sections, then scores/ranks surviving combinations by professor preference (the `professor_preference` entries in `restrictions`, 1st/2nd/3rd choice), preferred shift (`preferred_window` entries, which have no day and never exclude a section: only `hard_block` does) and schedule compactness (fewer active days, fewer gaps). `generateWithOptionals` wraps it for desired courses marked `optional: true`: every essential course plus as many optional ones as fit. `findPlanB` finds what can replace a section of a schedule. `diagnoseConflicts` is the counterpart used to explain *why* no schedule could be generated — it checks single-course infeasibility, then pairwise, then combinatorially up to size-6 subsets (each subset check itself calls `generateRankedSchedules` with `limit: 1`), all under its own time budget.
- `pdfParserService.js` — parses a student's official UFRGS transcript/history PDF (via `pdfjs-dist`) to auto-detect completed courses. Approved codes outside the catalog come back in `unrecognized`; the student says how many elective credits they are worth (`dataService.getExtraElectiveCredits`). Importing adds to the completed courses, never replaces them.
- `predictionService.js` — pure function (`generateGraduationPlan`) that projects a semester-by-semester "Previsão de Formatura" plan: greedily schedules subjects whose prerequisites and credit thresholds (`min_credits_required`, `min_elective_credits_required` — see gotcha below) are met, respecting a per-semester credit cap, and fills remaining slots with elective-credit placeholders (`ELETIVA-<credits>`). A course in `frozenCourses` waits for its semester, and electives in `fixedElectives` stay in theirs.
- `planService.js` — everything else about a plan (list of semesters with course codes and `ELETIVA-<credits>` placeholders), shared by `GraduationPlan.vue` and `SavedGraduationPlans.vue`: `getProgressAt` (student's situation when a semester starts), `regeneratePlan` (the only caller of `predictionService`; keeps the electives the student chose), `simulateFailure` ("e se eu reprovar em…"), `isPlanStale`, `semesterLabel` (names a plan's semesters by date, from `dataService.getPlanStart()`; old saved plans have no start and stay numbered), `getElectiveCandidates`, `completeElectives`, `makeScheduleCheck` (does it clash with today's turmas?) and `getSemesterCards`.
- `aiAssistantService.js` — `askAssistant` sends the question and the student's context to `ai-worker/`. `findMentionedCourseCodes` decides which courses the question is about (acronyms, abbreviations, one typo, Roman/Arabic numerals), so that their data goes along; informal names that the rules cannot derive go in `NICKNAMES`.

`utils/turmasHtmlParser.js` is the "upload your own turmas" parser used by `TurmasModal.vue`. It follows the same rules as `parser_portal.py` in Python — if the Portal do Aluno's HTML format changes, both need updating.

**Can the student take this course?** Only `pendingRequirements(course, progress)` in `utils/requirements.js` answers that, always with a `progress` from `dataService.getProgress` or `planService.getProgressAt`; it returns the pending reasons as text (empty = eligible). Never re-check `prerequisites` or `min_*_credits_required` by hand. `calculateSubjectStatuses`, in the same file, applies it to the whole curriculum, and `studentSemester` tells from the result which semester the student is in (where the curriculum page opens).

**Shared schedule code** — a schedule ("grade") is just a list of class items; everything else is derived from it, nothing derived is stored:
- `utils/schedule.js` — day/time/room/campus rules, `sectionToItems` (turma → items) and `layoutSchedule` (calendar columns and hours; Saturday/Sunday only when there is a class), `scheduleStats` (class days, free days, idle time), `courseColors` (one theme color per course). Sections are identified by `sectionKey` (course + section code), since the data has no ids. A saved schedule keeps a copy of its classes: `scheduleChanges` compares it with today's turmas, and only for the current semester (`dataService.isFromCurrentSemester`).
- `components/ScheduleCalendar.vue` — the only weekly calendar, used by the generated, saved, shared (`readonly`) and side-by-side (`compact`) views. When several schedules are on screen, pass the same `colors` to all of them. `components/ScheduleThumb.vue` is the miniature of a week, without text.
- `utils/scheduleIcs.js` + `components/IcsDialog.vue` — the .ics export, for generated and saved schedules.
- `utils/shareLink.js` + `pages/SharedSchedule.vue` — share link of a schedule. The hash carries only course, semester and section codes, and is parsed with a strict regex because it comes from outside.
- `utils/absences.js` + `components/AbsenceTracker.vue` — absences of "Minha grade", limited to 25% of credits × 15.
- `utils/schedulePdf.js` — the schedule PDF; `utils/planPdf.js` — the graduation plan PDF, for the current and the saved plans; `utils/print.js` has `escapeHtml` and `printHtml`, used by both.
- `composables/useSnackbar.js` — call `showSnackbar(text, color, onUndo)` from anywhere; the single `<v-snackbar>` lives in `App.vue`. Destructive actions happen right away and pass `onUndo` ("Desfazer") instead of asking for confirmation.

**Pages** (`src/pages/`) **and components** (`src/components/`): `Home.vue` (progress, today's classes, next step and the landing text), `SharedSchedule.vue`, `GenerateSchedules.vue` (course selection, optional courses, preferred shift and restrictions), `GeneratedSchedule.vue` (results: a list of thumbnails and one open option; also shown in a dialog by `GraduationPlan.vue`), `SavedSchedules.vue` (with `PlanBDialog.vue`), `CurriculumCanvas.vue` (visual prerequisite flowchart), `SideBar.vue`, `TurmasModal.vue` (turma data source / custom upload), `AiAssistantModal.vue`, `ElectivesModal.vue` (completed and planned electives), `ElectiveSuggestionsModal.vue` (electives that fit a schedule), `ElectivePickerDialog.vue` and `SyllabusDialog.vue` (dialogs of the plan page), `GraduationPlan.vue` (uses `planService` to build/edit the "Previsão de Formatura" plan, lets the user swap generated elective placeholders for real electives, and persists the plan via `dataService`). These are large, mostly self-contained single-file components — there's no shared component library beyond Vuetify.

## Working conventions

- Colors come from `src/theme.js` (light and dark), never hardcoded: use the names (`success`, `info`, `course1`…) or `rgb(var(--v-theme-<name>))`. `theme.test.js` fails if a color is not readable (contrast below 4.5) as text or as a background.
- Text sizes use Vuetify 4's class names (`text-headline-large` for page titles, `text-title-large`, `text-body-medium`, `text-body-small`…). The Vuetify 3 ones (`text-h6`, `text-caption`…) no longer exist and silently do nothing.
- User-facing strings, comments in the Python scripts, and commit-worthy prose in this repo are in Portuguese (pt-BR); keep new user-facing text consistent with that.
- Course codes `CIC`/`cic` (Ciência da Computação, aka `CC`/`cc`) and `ECP`/`ecp` (Engenharia de Computação, aka `EC`/`ec`) are used interchangeably across the codebase in both upper and lower case depending on context (JSON keys are lowercase, UI/logic constants are uppercase) — `curriculumService.normalizeCurriculumCode` is the canonical way to compare across these variants.
- When modifying `academic_data.json` by hand instead of through the importer, keep the `courses`/`turmas` per-curriculum split intact — the app and the importer rely on it.
- The current semester is never hardcoded or stored: `dataService.getCurrentSemester()` returns the latest semester present in `academic_data.json` for the selected course, so importing new turmas is all a semester rollover needs. Past semesters stay in the file with the same section codes: `dataService.getTurmas()` returns only the current one, unless given another. The one optional step is adding the class period to `OFFICIAL_SEMESTER_DATES` in `dataService.js` (official calendar: https://www.ufrgs.br/prograd/datas-academicas/): without it the home page does not know when classes are over and the .ics asks for the dates. Also review the "Tópicos Especiais" in `courseDifficulty.js`: their subject, and so their difficulty, changes every semester.
- For mandatory subjects, prerequisites and credit thresholds come from `curriculumService.getCurriculumSubjects()`. The `courses` map in `academic_data.json` carries CIC-only prerequisites into ECP (e.g. `INF01075` requiring `INF01087`), so only use its requirements for electives.
- `min_elective_credits_required`/`min_credits_required` (used e.g. by ECP's `ECP99001`/`TG-I-ECP`, which officially require 30 elective + 150 mandatory credits — `ecpCurriculum.js` caps the mandatory figure at 146 since the ECP curriculum only totals 148, see comment there) gate on credits *already banked*, not credits merely planned going forward. `planService.regeneratePlan` therefore always passes the elective credits from `getProgressAt` as `electiveCreditsAlreadyPlaced` — otherwise courses gated by elective-credit thresholds unlock later than they should.
