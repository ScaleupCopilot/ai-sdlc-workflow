---
name: build-feature-map
description: Use when asked to build, create, generate, refresh, or update a project's feature map, feature list, product overview, or page-by-page map of what the site or app offers. Produces a high-level map in docs/feature-map/, one page per area, each feature listed by name with a one or two sentence description. Covers navigation, screens, and each distinct information panel or card on a screen.
---

# Build Feature Map

## Overview

Produce and maintain a **high-level feature map** of a site or app in `docs/feature-map/`: an index plus one page per area. Each page lists the features in that area. Every feature is a **name and a short description**, nothing more. No steps, no instructions, no field-by-field detail.

**The test:** a reader can scan an area page in under a minute and know what features exist there and what each one is for.

Readers:
1. **A human** who wants to see what the product covers, and where.
2. **An agent** that needs to know what exists before it reads the code for detail.

**Core principles:**
- Map the product **as it behaves in the code today**.
- **The code is the only source.** Features come from reading the product's code: routes, screens, components and the actions they call. Existing documentation (README, project brain, `docs/`, plans, and existing pages in `docs/feature-map/`) is never used to decide what a feature is, what it is called or what it does. Existing pages are only read for their feature IDs.
- **Features are what the user can use or see**, not what the code is built from.
- **Describe the purpose, not the mechanics.** The description says what the feature is for and what the user gets from it.
- **The map is a way into the app.** A reader should be able to find any feature from the UI using only the map: the **Where** line and the feature name must match what the user sees on screen (nav labels, headings, button and panel labels). If a feature can't be located from the map, its name or **Where** is not specific enough, so fix it.

## What counts as a feature

A feature is one of two things:

1. **An action with an outcome.** Something the user does that changes something or produces a result: **Add lead**, **Export to CSV**, **Invite a teammate**, **Filter by owner**.
2. **A distinct segment of information on a screen.** Each panel, card, chart, list or feed that shows a different kind of information is its own feature. A dashboard with a revenue card, an open-deals panel and a recent-activity feed has three features, not one dashboard feature.

**Name features as the label plus the element type.** A feature name says what the user is looking at or using: the visible label, then what kind of element it is. Use the element types the screen actually shows:
- Controls: **Add lead button**, **Export link**, **Sort toggle**, **Owner filter**
- Information segments: **Revenue this month card**, **Open deals panel**, **Recent activity feed**, **Flags panel**
- Collections: **Pipeline board**, **Contacts table**, **Activity timeline**
- Navigation: **Ruled-out tab**, **Company link**

A bare noun such as **Pipeline**, **History** or **Description** is not a name. Say what it is: **Pipeline board**, **History feed**, **Company description panel**.

**Describe a whole element, not its parts.** A table, board, list or card is one feature. Describe what it shows and what the user can do with it, in one description. Do not give each column, field, badge or sub-section its own row, and do not explain what each column means. Describe the table as a whole: "Everyone linked to the company, with their role and last contact. Click a name to open their record."

**Not features:**
- Trivial controls every app has (close, cancel, back, pagination arrows).
- Individual rows, list items, columns, fields or cells. A table is one feature; its contents are not listed.
- Tooltips, badges, icons and empty states, unless the segment is the only way to see that information.
- Settings toggles. A settings section is one feature. Individual settings inside it are not listed.

If two things show the same kind of information in different places, they are one feature with a note on where it appears. Only split when they show different information or do different jobs.

## One file per screen

**Every screen the user can navigate to gets its own file.** A screen is anything with its own nav entry or its own URL. Never list the features of two screens in one file, even if they are short or sit under the same nav heading. A reader opening a file should see one screen's features and nothing else.

**Nav groups become folders.** When the nav has a heading with several items under it (e.g. **Admin** with **Canonical Fields**, **Company Fields**, **Doc Types**, **Agents** and **Credits**), the heading is a folder:
- `index.md` is the **group page**: a short intro and a **Pages** table linking to each screen in the group, with one line on what each is for. It lists features only if the heading itself opens a screen of its own.
- Each item under the heading is its own file beside it (e.g. `admin/canonical-fields.md`, `admin/agents.md`), with its own **Where** line and its own ID prefix.
- Access rules that differ per screen (e.g. one screen is for site admins only) go in that screen's intro, not only on the group page.

**The nav decides where a file lives, not the URL.** If **Usage and billing** sits under **QMS** in the sidebar, its file goes in `qms/` even if its URL is `/billing`. The **Where** line gives the real URL.

## Tabbed pages

A page with tabs is mapped in one of two ways. Which one depends on what changes when you switch tabs.

- **Filter tabs** show the same content filtered or grouped differently (e.g. **All / Open / Closed**, **Mine / Team**). The tab bar is one feature on the page, such as **Status tabs**. No extra files.
- **Content tabs** each show a different set of panels, boards or actions (e.g. a tracer page with **Device Tracer**, **Requirement Tracer** and **Risk Tracer** tabs, each with its own canvas, progress cards and actions). **Each content tab gets its own file.** Treat a tab as a content tab when switching to it swaps out the main working area for different features, not just different rows.

For a page with content tabs:
- The page becomes a folder. Its `index.md` is the **shared page**: it lists the elements that are the same on every tab (the tab bar, the page header and its buttons such as undo/redo or **Back**, and any panel that appears on every tab, such as a **Summary panel**) and links to each tab's file.
- Each tab file holds only that tab's own features. It does not repeat the shared elements. Its **Where** line gives the nav path plus the tab name, and it links back to the shared page.
- A shared panel whose contents change per tab is described once on the shared page, as a whole. The parts that only appear on one tab (e.g. a **Warnings** list on one tab, a **DFMEA lines** count on another) are features in that tab's file.
- If a shared panel has enough features of its own to need a file, it goes beside the tab files in the page's folder (e.g. `summary-panel.md`) and the shared page links to it.
- Each tab file has its own ID prefix. The shared page keeps the page's prefix.
- Tabs that hold only a form or settings, with no features of their own beyond the fields, stay as one feature on the shared page.

## Output layout

The folder tree mirrors the app's navigation. Each page is an `index.md` inside its folder, so every area is a folder.

```
docs/feature-map/
  index.md                    # entry point: summary, navigation map, page table, glossary
  _sources.md                 # maintenance only: commit + which code paths feed each page
  sales/                      # top-level nav item with several pages
    index.md                  # the Sales area page
    pipeline/                 # a page with its own dialogs
      index.md                # the Pipeline page
      add-lead-dialog.md      # dialog opened only from Pipeline
      move-lead-dialog.md
    contacts.md               # a page with no sub-files, so one file
    export-dialog.md         # opened from Pipeline and Contacts, so it sits in sales/
  admin/                      # a nav group: heading with several screens under it
    index.md                  # group page: links to each screen, no features of its own
    canonical-fields.md       # one file per screen in the group
    doc-types.md
    agents.md
  tracer/                     # a page with content tabs
    index.md                  # shared page: tab bar, header buttons, Summary panel
    device-tracer.md          # one file per content tab
    requirement-tracer.md
    risk-tracer.md
  settings/
    index.md                  # the settings menu and cross-cutting settings
    billing.md                # a settings section with no sub-files
```

- **One screen, one file.** Each screen with its own nav entry or URL is its own file (see **One file per screen**). A nav heading with two or more screens under it is a folder whose `index.md` is the group page.
- **A folder only exists when it holds two or more files.** If a page has no sub-files, it is a single file, `<name>.md`, in its parent folder. Never create a folder with one file in it.
- **Depth follows navigation, but only where there is something to hold.** A nav item with sub-pages that need files of their own becomes a folder with an `index.md`. A nav item with nothing beneath it is one file.
- **A page with its own dialogs or panels becomes a folder.** The page is `index.md` inside it, and each dialog or panel is its own file beside it. A page with four dialogs is a folder with five files.
- **A page with content tabs becomes a folder.** Its `index.md` is the shared page, and each content tab is its own file beside it (see **Tabbed pages**). A tab's dialogs sit beside the tab files, or in a sub-folder named after the tab if the tab has two or more dialogs of its own.
- **Each file is one page.** An area page, a dialog, or a panel with features of its own is a file. Trivial dialogs (e.g. a confirm prompt) get no file.
- **Shared files go in the lowest shared folder.** A dialog or panel opened from several places is placed in the lowest folder that contains all its entry points. If the entry points are in one folder, the file goes there. If they span the whole app, it goes at the root of `docs/feature-map/`. A shared file is not duplicated into each folder that uses it. Its **Where** lists every entry point, and each entry-point page links to it with a relative path. A shared file never gets a folder of its own just to hold it.
- **Settings:** a settings section that configures one area goes in that area's folder, under **Settings**. The `settings/` folder holds only the settings menu itself and cross-cutting settings.
- **Splitting pages:** split a page when it passes about 80 lines. Move each sub-part into a folder under its parent, and keep the parent's ID prefix.
- **Feature IDs** are `<AREA>-<NN>` (e.g. `PIPE-03`). They are permanent. Never renumber. A removed feature's ID is retired, not reused.

Templates for every file: see `templates.md` in this directory. Follow its headings and column names exactly.

## Writing rules

**Voice.** Plain, short sentences, addressed to "you". Say what the feature is for, not how it works.

| Do | Don't |
|---|---|
| Use the visible label plus element type: **Add lead button**, **Revenue this month card** | Bare nouns: **Pipeline**, **History**, **Overview** |
| Describe the whole element and its purpose: "Deals still open, grouped by stage." | Describe each column, field or badge: "The name column shows…, the status column shows…" |
| Name what the user gets from a panel: "Your open tasks, sorted by due date." | Name files, components, functions, endpoints, tables, env vars or libraries |
| Describe steps only if the step is the feature's purpose, otherwise leave them out | Describe steps: "Click the button, then pick a stage from the dropdown." |
| Describe what the code does now | Describe planned, roadmap or removed behaviour that the code doesn't show |

**Names come from the screen.** Feature names and glossary terms come from labels, headings and entity or status names as the code renders them. Never take wording from documentation.

**Length budgets (hard caps):**
- Area intro: at most 3 sentences.
- Feature description: 1–2 sentences, at most about 30 words.
- Area page: aim for 80 lines or fewer.

If a description runs past those caps, you are writing how-to. Cut it to the purpose.

## Create mode (no `docs/feature-map/index.md` yet)

1. **Map navigation first.** Find the router/route table and the nav/menu/header. List every page, tab, dialog and panel a user can reach, and how. For each set of tabs, mark it as filter tabs or content tabs (see **Tabbed pages**), and note which elements appear on every tab. This decides the area pages.
2. **Plan the folder tree** from the navigation map. Nest folders to match the navigation depth. Give every screen its own file, and every nav heading with several screens a folder with a group page. For each file, give its path, its ID prefix `<AREA>` (e.g. `PIPE`), and the screens it covers. Place any dialog or panel reachable from several places in the lowest shared folder. Do not read the README, brain, `docs/`, or plans at this step.
3. **Survey each area's screens in the code.** For each screen, trace from its route to its components and the actions they call. List the actions and the distinct information segments (panels, cards, charts, lists, feeds). Name each one as the rendered label reads. Where a label is only in a constant, translation file or component prop, that code is still the source.
   - **More than 4 area pages:** one read-only subagent per area, in parallel. Give each the brief (this skill's Overview, What counts as a feature, Writing rules, the path to `templates.md`, the full page plan with ID prefixes, and the rule that the code is the only source). Each subagent reads only its area's code, writes no project files, and returns its page as Markdown with the code paths it used.
   - **4 or fewer area pages:** do them yourself.
4. **Assemble:**
   - Write the pages at their planned paths. Check each feature ID uses its page's prefix and numbers run from 01 without gaps. Check each shared file sits in the lowest folder that contains all its entry points. Check every folder holds at least two files, and collapse any that don't.
   - Write the index from the real pages, not the plan. Its glossary comes from entity and status names found in the code.
   - Write `_sources.md`: `git rev-parse HEAD` and its commit date, plus each page's code paths.
5. **Verify** (below).

## Update mode (`docs/feature-map/index.md` exists)

1. Read `_sources.md` for the last commit.
   - If the user asked for a full refresh, or the commit isn't in history, do create mode, but **keep existing feature IDs** for features that still exist.
   - If a page uses the older product-docs shape (**Try it**, **You need**, **Good to know**, **Tickets**, **Quick actions**, **Typical run-through**), convert each page you touch to the feature map shape. Keep its IDs and feature names. Re-derive each description from the code in 1–2 sentences, and drop the rest. Tickets are not part of the feature map.
2. Find what changed: `git diff --name-only <commit>..HEAD` and `git log --oneline <commit>..HEAD`. Map changed paths to pages through `_sources.md`. Changed product code that maps to no page may be a new area or feature: inspect it. Tests, plans, brain and docs files never get a page and are never read as a source.
3. For each affected page, re-read the changed code and edit only the features whose purpose or existence changed. If a single page holds features from several screens, split it into a group page plus one file per screen; each moved feature keeps its ID, and new features in a split file use that file's new prefix. If a single page holds features from several content tabs, split it into a shared page plus one file per tab, keeping each feature's ID. Add new features with the next free ID. Remove deleted ones and add their IDs to **Retired IDs**. If navigation changed so that a page or shared file now belongs in a different folder, move it and update its links. Keep its IDs.
4. Update the index if pages or glossary terms were added, removed or renamed.
5. Update `_sources.md`: HEAD's full sha and date, and new or changed path mappings.
6. Verify (below) across all pages. Fix structural problems anywhere. Report content problems on pages outside the diff rather than rewriting them.

## Verify before reporting

**Structure:**
- Every screen in the navigation map has its own file, and every file is in the index table. No file lists features from two screens: if a **Where** line names more than one nav item or URL (other than a shared dialog's entry points), split it.
- The folder tree matches the navigation depth. Every folder holds at least two files. A folder with one file is collapsed into a single `<name>.md` in its parent. Each shared file is in the lowest folder that contains all its entry points, and is not duplicated.
- Every content tab has its own file, linked from its page's shared `index.md`. Elements that appear on every tab are on the shared page only, not repeated in the tab files. Filter tabs have no files of their own.
- Feature IDs use their page's prefix, run from 01 without gaps, and are not reused.
- Every feature row has a name and a description.
- Every feature traces to code under that page's `_sources.md` paths. A feature with no code behind it is removed.
- Every feature can be found from the UI using the map alone: the page's **Where** line gives the nav path, and each feature name matches a visible label. Check this against the navigation code, not the docs.

**Content:**
- Every description states purpose or outcome, not steps.
- No code leaks. Search the pages for file extensions (`.ts`, `.py`, …), `/api/`, `camelCase(`, `snake_case` identifiers, and the words component, endpoint, hook, schema. Keep a hit only if the user sees that exact text on screen.
- Every segment that shows different information is its own feature. Every feature is a single purpose, not a list of several.
- Descriptions are within the length caps.

## Final report (to the user, not in the docs)

- Files written or changed, with line counts.
- Feature IDs added, changed or retired.
- Suspected bugs seen in the code.
- Anything you inferred without confirming in code.
- Features you could not place with confidence, left out.

## Common mistakes

- **Describing steps.** "Click X, then Y" is how-to. Say what the feature is for.
- **One feature per dashboard.** Each panel or card that shows different information is its own feature.
- **One feature per column or field.** A table, board or card is one feature, described as a whole.
- **Several screens in one file.** A nav heading such as **Admin** with six items under it is a folder of six screen files plus a group page, not one long file.
- **Content tabs in one file.** Tabs that swap in different panels and actions each get their own file, with shared elements on the page's `index.md`.
- **Repeating shared elements in every tab file.** The header, tab bar and a panel shown on every tab are described once, on the shared page.
- **Bare nouns as names.** "Pipeline" or "History" says nothing. Add the element type and what it shows.
- **Listing every control.** Trivial controls and settings toggles are not features.
- **Carrying over the old detail.** Try-it steps, preconditions, tickets and messages do not belong in a feature map.
- **Copying from the README or docs.** A README can describe features the code no longer has, or name them differently. Read the code and skip the docs.
- **Writing into the project brain.** Feature maps live in `docs/feature-map/`.
