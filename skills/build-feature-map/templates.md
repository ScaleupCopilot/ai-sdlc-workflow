# Feature map templates

Replace `<...>`. Keep headings and column names exactly as written. Lines marked *(optional)* are left out when they'd be empty. Never write "None" just to fill a field.

## index.md

```markdown
# <Product name> — Feature Map

<2–3 plain sentences: who uses it, what they get done, and the main journey through the product.>

**Users:** <roles and what each can do differently — or "Single user, no roles.">

## Navigation map

- **<Top nav item>** (`/<url>`) → [<folder>/index.md](<folder>/index.md)
  - <dialog / panel with its own features> — opened by <action> → [<folder>/<name>.md](<folder>/<name>.md)
- **<Nav heading>** → [<group>/index.md](<group>/index.md)
  - **<Screen under it>** (`/<url>`) → [<group>/<screen>.md](<group>/<screen>.md)
  - **<Next screen>** (`/<url>`) → [<group>/<screen>.md](<group>/<screen>.md)
- **Settings** (`/settings`) → [settings/index.md](settings/index.md)

One line per screen. Never list several screens on one line with a single link.

## Pages

| Page | ID prefix | What it's for |
|---|---|---|
| [<path>](<path>) | <AREA> | <one plain line: the job the page does> |

## Glossary

- **<Term>**: <one line, in user terms, including the statuses it can be in.>

## Product-wide conventions

<(optional) 3–6 bullets: only user-visible behaviour every area shares, e.g. where activity history shows, whether there is undo.>
```

## <folder>/index.md, or <folder>/<name>.md for a page with no sub-files

The same layout is used for area pages, sub-pages, dialogs and panels. Use the **Where** line to say where it is opened from. For a shared file, list every entry point.

```markdown
# <Area name>

**Where:** <nav path> (`/<url>`)

<Up to 3 sentences to "you": what this area is for and how its features relate.>

## Features

| ID | Feature | What it does |
|---|---|---|
| <AREA>-01 | **<Label> <element type>** (e.g. **Add lead button**, **Pipeline board**, **Contacts table**) | <1–2 sentences: what it's for and what you get from it.> |
| <AREA>-02 | **<Label> <element type>** | <…> |

## Settings

<(optional) One sentence on what the settings section controls.>

| ID | Setting | What it does |
|---|---|---|
| <AREA>-<NN> | **<Name>** | <1–2 sentences.> |

---

**Retired IDs:** <(optional) IDs of removed features>
```

## <group>/index.md for a nav heading with several screens (the group page)

Links to each screen in the group. Holds no features unless the heading itself opens a screen.

```markdown
# <Nav heading>

**Where:** Sidebar → "<Nav heading>"

<Up to 3 sentences to "you": what this group of screens is for and who can use it.>

## Pages

| Page | ID prefix | What it's for |
|---|---|---|
| [<Screen label>](<screen>.md) | <PREFIX> | <one plain line: the job this screen does> |
```

Example, for an **Admin** heading:

| Page | ID prefix | What it's for |
|---|---|---|
| [Canonical Fields](canonical-fields.md) | CFLD | The registry of field definitions the app extracts and scores with. |
| [Doc Types](doc-types.md) | DOCT | The document types the app classifies uploads into. |
| [Credits](credits.md) | CRED | Top up an organisation's credits. Site admins only. |

Each screen file then uses the area page layout above, with **Where:** Sidebar → "Admin" → "Canonical Fields" (`/admin/canonical-fields`).

## <folder>/index.md for a page with content tabs (the shared page)

Holds only what is the same on every tab, then links to each tab's file.

```markdown
# <Page name>

**Where:** <nav path> (`/<url>`)

<Up to 3 sentences to "you": what this page is for and how its tabs relate.>

## Tabs

| Tab | ID prefix | What it's for |
|---|---|---|
| [<Tab label>](<tab-file>.md) | <TAB> | <one plain line: the job this tab does> |

## Shared features

Shown on every tab.

| ID | Feature | What it does |
|---|---|---|
| <AREA>-01 | **<Label> tabs** | <1–2 sentences: switch between the views of this page.> |
| <AREA>-02 | **<Label> <element type>** | <a header button, or a panel on every tab, described as a whole> |

---

**Retired IDs:** <(optional)>
```

## <folder>/<tab-file>.md for one content tab

Same layout as an area page. List only this tab's own features, including the parts of a shared panel that appear on this tab only.

```markdown
# <Tab label>

**Where:** <nav path> → **<Tab label>** tab (`/<url>`). Shared features: [<Page name>](index.md).

<Up to 3 sentences to "you": what this tab is for.>

## Features

| ID | Feature | What it does |
|---|---|---|
| <TAB>-01 | **<Label> <element type>** | <1–2 sentences.> |
```

## _sources.md

```markdown
# Feature map sources (maintenance only — not user documentation)

**Last synced commit:** <full 40-char sha> (<commit date YYYY-MM-DD>)

| Page | Code paths (globs) |
|---|---|
| index.md | <router / nav paths> |
| <folder>/index.md | <screen paths>, <server paths its actions call> |
| <folder>/<name>.md | <dialog or panel code paths> |
```

## Example row

Dashboard page, three different segments of information plus one action:

| ID | Feature | What it does |
|---|---|---|
| HOME-01 | **Revenue this month card** | Your won revenue so far this month, against target. |
| HOME-02 | **Open deals panel** | Deals still in progress, grouped by the stage they're in. |
| HOME-03 | **Recent activity feed** | The latest changes your team has made to leads and deals. |
| HOME-04 | **Add lead button** | Create a new lead without leaving the dashboard. |

## Example tabbed page

A tracer page with three content tabs. Each tab has its own progress cards and canvas, and all three share a header and a **Summary panel**.

`tracer/index.md`, shared features:

| ID | Feature | What it does |
|---|---|---|
| TRACE-01 | **Tracer tabs** | Switch between the device, requirement and risk views of the same product. |
| TRACE-02 | **Undo and redo buttons** | Step back or forward through your recent changes. |
| TRACE-03 | **Back to chat button** | Return to the conversation that produced this trace. |
| TRACE-04 | **Summary panel** | Totals of items, edits and removals for the current tab, with its history of confirmed changes. |

`tracer/risk-tracer.md`, this tab only:

| ID | Feature | What it does |
|---|---|---|
| RISK-01 | **Progress cards** | How many elements, functions, failure modes, effects and causes you've confirmed. |
| RISK-02 | **Generate DFMEA button** | Sweep your confirmed requirements for failure modes and draft DFMEA lines from them. |
| RISK-03 | **DFMEA lines summary** | How many DFMEA lines and boxes you've confirmed so far. |
| RISK-04 | **Grounding button** | See which requirements and elements the DFMEA lines are based on. |

## Example table

A contacts screen with one table. The table is one feature, described as a whole:

| ID | Feature | What it does |
|---|---|---|
| CONT-01 | **Contacts table** | Everyone linked to the company, with their role and when you last spoke. Click a name to open their record. |
