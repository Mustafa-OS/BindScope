# AI hack 2026 — product and UI plan

Status: reviewed design brief, v0.3 — three written design passes complete; ready for Figma prototyping. Created 14 November 2026.

## 1. Product intent

Create an interaction-led molecular research workspace. A researcher describes a target and goal; the assistant researches the target, prepares an executable experiment, generates 10–20 initial candidates, presents understandable evidence and trade-offs, runs complementary evaluation, and helps the researcher choose the next iteration.

The central experience is a persistent experiment workspace with linked molecular inspection, candidate comparison, grounded explanation, and preserved experiment history.

## 2. Basis and scope

The prior conversation was recovered through conversation context; no existing plan file was found in that retrieval. These notes distinguish the user's requirements from the previous assistant's proposals and new design decisions.

### User requirements carried forward

- A 24-hour science hackathon scope.
- Generate the initial 10–20 candidates; the user should not have to supply a candidate library.
- Use Boltz and Tamarind integrations and Adaption for a custom model.
- Build a custom frontend with a polished, interaction-focused experience.
- Present comprehensible results, pros and cons, and a way to investigate and iterate.
- Support a guided flow and a streamlined end-to-end flow.
- Create this Markdown plan before iterating the design.
- Describe the visual UI and interactions for later Figma work; do not generate images now.

### Earlier proposals retained as working assumptions

- Small-molecule design is the first demo scope. The earlier word “binder” also permits protein-binder interpretations, so the UI must explicitly identify the modality; these workflows must not be silently interchanged.
- Boltz's generation capability produces candidates; prediction and generation are separate steps.
- Tamarind supplies a complementary evaluation method, selected after integration validation.
- An Adaption-trained assistant interprets requests, proposes structured plans, explains returned evidence, and proposes subsequent rounds. Training once and supplying later results as context is sufficient for the demo.
- BRD4 BD1 was suggested as a demo target. Treat it as provisional until its exact target structure, chain, pocket, inputs and API access are validated.
- Experiment history preserves parent rounds and their changes.

### This turn's boundary

Deliver a detailed visual and interaction specification within this file. Do not create a Figma file, website, generated artwork, trained model, or computational experiment during this design pass.

## 3. Planned design passes

- [x] Recover the prior plan and identify assumptions.
- [x] Create plan.md before design iteration.
- [x] Check current integration capabilities that affect visible UI promises.
- [x] Compare three visual directions and select one.
- [x] Define the information architecture and screen hierarchy.
- [x] Walk through target setup, generation, inspection, evaluation and refinement.
- [x] Review loading, partial results, errors, disagreement and accessibility.
- [x] Tighten the result into a Figma-ready component and prototype brief.
- [x] Save the reviewed final plan.

## 4. Success criteria

1. A first-time user can identify what is being designed, for which target, and the next action.
2. Candidate selection updates the molecular viewer and explanation without losing the user's place.
3. Every model-derived statement can reveal its evidence and method.
4. Progress remains useful during long jobs and partial failures.
5. Users can compare candidates and start a new round without overwriting the original.
6. A designer can build the key Figma frames from explicit layout, state and motion descriptions.
7. The first build fits one coherent demo loop within the 24-hour constraint.

## 5. Expected deliverable structure

This file is both the working plan and the design handoff. Sections 6–10 establish the product and first visual pass; the later sections record the review and refined interaction specification. Proposed interface text and sample candidate IDs are design fixtures, not experimental results.

## 6. Capability check and UI consequences

Checked against official documentation on 14 November 2026. Documentation establishes that a capability exists; project access, runtime, output schemas and sponsor credits still need a real integration check.

| Integration | Verified capability | Consequence for the design |
| --- | --- | --- |
| Boltz | Its small-molecule design guide documents generation against a protein target, with optional pocket/reference information and scored results. The documented count range includes 10 and 20. | Offer “Generate 10” and “Generate 20”. Keep binding confidence, relative optimization score and structure confidence distinct. Use provider-returned field names and definitions in evidence details. |
| Tamarind | Its docking guide describes small-molecule docking with AutoDock, Smina and Gnina, including binding-box inputs. | Show the actual evaluation method beneath the provider name. A second provider is not by itself an independent scientific method. Validate receptor preparation and the pocket before enabling the run. |
| Adaption | Its documentation exposes dataset adaptation and model training workflows. | The custom assistant handles planning and explanation. Treat deployment and inference of the trained artifact as an integration milestone; do not imply that each molecular round retrains the model. |

Sources: [Boltz small-molecule design](https://api.boltz.com/docs/api/guides/small-molecule-design/), [Tamarind docking](https://docs.tamarind.bio/tasks/docking), [Adaption documentation](https://docs.adaptionlabs.ai/).

Design boundary: “evaluated” means a computational method returned evidence. It does not mean experimentally validated, safe, effective, or a confirmed binder. Use “computational shortlist” for the result of this workflow.

## 7. Design iteration 1 — choose the visual direction

### Three directions considered

| Direction | Visual description | Strength | Concern | Decision |
| --- | --- | --- | --- | --- |
| Dark instrument | Charcoal application shell, graphite cards, bright molecular structures, luminous cyan controls. | Immersive molecular inspection and strong presentation impact. | Twenty candidates, dense evidence and several status colours can become tiring to scan. | Keep the dark molecular stage, not the entire application. |
| Editorial laboratory | Warm white canvas, generous margins, fine grey rules, compact typography and restrained teal annotations. | Clear reading, comparison and explanations. | Without a strong central object it can resemble a generic reporting tool. | Use as the surrounding work surface. |
| Hybrid molecular studio | Porcelain workbench, dark central molecular stage, compact candidate shelf and a contextual evidence pane. | Balances a memorable visual centre with legible decision-making. | Requires disciplined pane widths and a deliberate laptop layout. | Selected working direction. |

### The first impression

The application opens with space around one clear question: “What would you like to discover?” The composition is calm and typographic. A small target chip and an understated example sit below the input. There are no decorative molecules floating behind the text.

Once an experiment starts, the interface becomes a precise studio. At the centre is a deep graphite viewport containing the actual target structure when available. The protein is shown in muted neutral tones; the selected ligand has a restrained teal highlight with a readable legend. The surrounding white surfaces feel like pages of a laboratory notebook. Fine dividers, short labels and deliberate alignment create the hierarchy.

The visual energy comes from selection: a candidate is chosen, its pose comes into focus, its evidence appears, and its place in the experiment remains visible. Avoid background animations, glowing borders on every panel, excessive glass effects, and gradients behind data.

### Five principles

1. **The molecule is the focal object.** Controls frame it; they do not compete with it.
2. **Selection is a conversation.** Choosing a candidate updates the viewer, evidence and assistant context together.
3. **Every recommendation can be inspected.** A short explanation opens into the measurements and sources behind it.
4. **Progress produces usable work.** Completed candidates remain inspectable while other jobs run.
5. **A new round preserves the old one.** The user can always return to the original candidates and rationale.

## 8. Information architecture and workspace anatomy

### Main destinations

Keep navigation to **Experiments** and **New experiment** for the hackathon. Settings and integration status live in a small utility menu. The active experiment contains the modes **Workspace**, **Compare**, and **History**. These are views of one experiment, not unrelated pages.

An experiment contains a target, a research brief, one or more rounds, candidate records and evaluation attempts. Each round has its own immutable submitted configuration and results. A draft is editable until submitted.

### Desktop composition — 1440 × 960 reference frame

| Region | Proposed dimensions | Visual role |
| --- | --- | --- |
| Global rail | 64 px wide, full height | Small wordmark placeholder, new-experiment action, experiments icon and settings. Active destination uses both a tint and a visible marker. Tooltips appear on focus as well as hover. |
| Experiment header | 72 px high in the remaining width | Breadcrumb, editable experiment name, target/modality chip, round selector, run status and overflow. Keep sponsor names out of the title. |
| Main content margins | 24 px | Establish a quiet boundary between shell and work. |
| Central working area | 920 px wide at this reference size | 48 px view toolbar, 440 px molecular stage, then a candidate shelf. The shelf has its own scroll region and sticky heading. |
| Context pane | 384 px wide, separated by a 24 px gutter | Tabs for Evidence and Assistant. Only one tab is shown at once. The active candidate name remains at the top of either tab. |

The width equation is explicit: 64 rail + 48 outer margins + 920 working area + 24 gutter + 384 context pane = 1440. The candidate shelf uses the remaining height below the toolbar, stage and spacing; its toolbar stays visible as rows scroll.

The viewer's top-left label reads the target and selected pose. Its bottom-left caption identifies the structure source. Compact view controls sit bottom-right: fit, representation and fullscreen. Avoid a dense toolbar spanning the entire molecular stage.

At 1280 px, use 24 px margins, a 320 px context pane and a 20 px gutter, leaving 828 px for the working area. At 1024–1199 px, close the context pane into a labelled drawer. At smaller widths, switch to a sequential layout described later rather than shrinking all three regions.

### Context that stays visible

- Modality: **Small molecule**.
- Exact target identity, with a route to structure/chain/pocket details.
- Active round and whether it is a draft, running or completed.
- Candidate ID whenever a candidate-specific explanation is visible.
- Run source: live results or a clearly labelled recorded demo.

## 9. Screen-by-screen visual and interaction brief

### A. Start an experiment

**Visual composition.** A narrow 720 px column sits slightly above vertical centre on the porcelain background. The heading is 36 px, medium weight, with a short 16 px supporting sentence: “Describe your target and the properties you want to explore.” A white input surface has a 16 px radius, a fine neutral border and enough height for three lines of text. The primary action sits at the lower-right inside this surface.

Below it, two understated shortcuts read “Use a demo target” and “Provide target details”. A BRD4 BD1 option is labelled “Demo preset” until the project has verified its source and pocket. Recent experiments appear as compact text rows lower on the page; do not turn the entry screen into a metrics dashboard.

**Interaction.** The user types a plain-language objective. Enter adds a new line; Cmd/Ctrl+Enter submits, with that shortcut visibly hinted. The action is “Prepare experiment”, so it does not imply that a vague request immediately starts molecular generation. A modality chip defaults to small molecule. An unsupported protein-binder request produces a scope clarification with the original text preserved.

**Outcome.** The request becomes a compact, editable research brief. Ambiguous target names reveal a focused choice of matches with species and identifiers; the system does not silently pick a protein.

### B. Review the target and experiment plan

**Visual composition.** The workspace shell appears. The central area is a two-column review: a large target preview on the left, a short objective and plan on the right. Three stacked sections read “Target”, “Generate” and “Evaluate”. Each is a flat row with a strong label, one sentence of explanation and an Edit action; avoid a long accordion wall.

Target information includes identity, species, source, chain and pocket status. “Research brief” opens a compact panel containing the retrieved source links, relevant target context and unresolved questions. Distinguish sourced observations from assistant suggestions.

**Controls.** Candidate count uses a 10 / 20 segmented control, default 20. The execution choice uses two short options: **Review candidates first** and **Evaluate automatically**. The first pauses after generation; the second runs the declared evaluation on eligible generated candidates. Its summary states the expected number of follow-on jobs.

The constraint summary uses editable rows with units, not unexplained slider positions. Unsupported constraints are labelled as notes rather than presented as enforceable settings. An exact property edit opens an inline field; its original value remains visible until saved.

**Interaction.** Editing a pocket updates its visible selection and marks the submitted plan preview as changed. The target selection and exact molecular property limits are reviewable before any run. The footer states what will happen, which methods will be used, and any available cost/runtime estimate with its source. If no estimate is available, say so without inventing a countdown or a free-cost badge.

**Primary action.** “Generate 20 candidates” in review-first mode, or “Generate and evaluate 20” in automatic mode. The action is enabled only when the target and required inputs for the selected workflow are valid. This is a product interaction specification, not a request to run those jobs now.

### C. Generation in progress

**Visual composition.** Preserve the same workspace. A compact horizontal run strip shows “Prepare target”, “Generate”, and “Evaluate”, with the current stage named in text. The viewer continues to show the available target. The shelf contains a quiet empty state, then real candidate records as they become available.

**Interaction.** Use real provider progress when available. If the provider returns only run-level status, show the stage and elapsed time; do not animate a fabricated percentage or reveal fake candidates. Candidate arrival changes a local row or card, not the whole page. New entries appear in a stable order, and a “New results available” control lets the user deliberately re-sort while inspecting an existing row.

**Useful activity while waiting.** The user can inspect the target, read the submitted plan, and leave the experiment. Returning restores the active run and selection. A run activity drawer contains timestamps and method names, with technical logs one level deeper.

### D. Inspect the generated candidate set — principal hero screen

**Visual composition.** The dark molecular stage fills the centre above a crisp white candidate shelf. The selected molecule's identifier is small but prominent in the stage header. The shelf is a compact table by default so 10–20 candidates are easy to scan. Each row begins with a selection checkbox, a chemically rendered 2D thumbnail where available, and a stable ID such as C-07. These are design IDs, not actual molecules.

Initial columns are Candidate, generation score, structure confidence, constraint checks and evaluation status. The scoring columns use the actual provider metric names in the final build; details disclose units, direction and method. Offer a secondary gallery view for larger 2D inspection, but do not make it a prerequisite for the demo.

The right pane opens to Evidence. It contains a two-line summary followed by “Strengths”, “Trade-offs” and “Missing evidence”. Each substantive statement has a visible evidence link. The assistant's suggested next action is a restrained row at the bottom, never a large banner obscuring the molecule.

**Interaction.** Clicking a row selects one candidate and updates the viewer and evidence. Checkbox selection is separate and adds candidates to comparison. Hover highlights a row and its linked visual marker without changing the committed selection or moving the camera. Enter opens the focused row; Space toggles its checkbox when the checkbox/selection control is focused.

Selection preserves the current protein view. “Fit candidate” performs the deliberate camera move; selecting a different structure that cannot share the camera coordinate frame resets only with a visible reason. If no pose exists, show a real 2D representation or “Pose not available”; do not invent a docking pose.

**Primary action.** “Evaluate selected” when at least one eligible candidate is checked; otherwise “Select candidates to evaluate” with explanatory disabled text. In automatic mode, this area shows the evaluation's status instead of inviting a duplicate submission.

### E. Compare candidates

**Visual composition.** Compare mode uses a wider, bright evidence surface. A sticky header contains two or three equal-width candidate columns with their 2D structures and IDs. Below, aligned rows show the original method-specific metrics, constraint checks, strengths, trade-offs and missing data. A thin teal line marks the currently focused column; amber is reserved for an explicit disagreement or concern.

**Interaction.** Choosing a metric highlights that metric across the columns. “Explain this difference” opens a contextual explanation tied to the compared candidate IDs and exact evidence. Do not average unrelated model scores into an impressive-looking overall percentage. A method agreement section describes agreement or differing ranks over the same evaluated cohort, with its basis exposed.

Selecting more than three candidates for comparison offers “Choose up to 3”; it does not silently discard selected items. Bulk evaluation can still include all 20 through a separate action. The comparison selection persists when returning to the workspace.

**Pose comparison.** A single selected pose remains the default for clarity. Later, aligned pose overlay can be added only when the coordinate alignment is valid, with a legend and explicit enable control. This is a stretch interaction, not required for the first build.

### F. Read the complementary evaluation

**Visual composition.** The candidate shelf gains a method-labelled evaluation column. The run strip becomes a concise summary such as “Evaluation complete” or “Completed with partial results”. One quiet summary panel states what changed in the shortlist; the evidence pane keeps the detailed values.

**Interaction.** A candidate can have completed Boltz results and a failed Tamarind evaluation simultaneously. Preserve both states. A failed cell shows the method, reason category, and a retry action rather than a zero score. Differing rankings receive an “Evidence differs” label that opens the two measurements side by side.

When evaluation finishes, notify the user without jumping the selection or automatically reordering the table beneath the pointer. Offer “Sort by evaluation” as an explicit action. Preserve the original ranking as a selectable view.

**Result framing.** Use “Suggested for the next round” with a short rationale and missing evidence. If a best candidate cannot be justified, the assistant should say which trade-off remains unresolved and propose a concrete next comparison.

### G. Start a refinement round

**Visual composition.** “Create next round” opens a 480 px drawer over the right side of the workspace. At its top sit the selected reference candidates. A short text field asks “What should change?” Below it, an editable list shows the proposed constraint changes, with old and new values aligned side by side.

**Interaction.** A user can ask for a new property trade-off in plain language; the assistant proposes supported settings and explains the mapping. The user reviews the actual changes before submitting. Reference use must reflect the selected generation method's capabilities. If exact scaffold retention is unavailable, do not offer a lock icon that claims it is enforced.

The next-round action creates a new draft with a visible parent link. No existing candidate sequence, structure or score is edited in place. The final action includes the count, for example “Generate 10 in round 2”. Improvements are objectives, not promised outcomes.

### H. Return to history

**Visual composition.** History is a compact vertical round list with short branch connectors and expandable change summaries. Each entry shows a human-readable objective, status, candidate count and date. The selected round uses a teal left border and text label. Avoid an infinite node canvas for a small number of experiments.

**Interaction.** Selecting an earlier round restores its target view, candidate set and submitted configuration. “Continue from this round” creates a child draft. Round comparison shows changed constraints and method-compatible metric differences; it does not imply a universal improvement if the methods changed.

## 10. The assistant's role in the interface

The assistant is a contextual partner in the right pane. It should not require the user to read a long transcript to find an experiment's outputs.

Its header identifies the current scope: experiment, round, or named candidates. Changing candidate selection changes the context for the next question; previous messages retain their original scope labels. Do not silently reinterpret old answers as commentary on the new selection.

Responses use four compact parts when needed: a direct answer, evidence links, uncertainty or missing data, and one proposed action. “Why this candidate?”, “Explain the disagreement” and “Plan the next round” are useful contextual prompts. Do not expose hidden reasoning, pseudo-thinking logs, or theatrical messages such as “making a breakthrough”.

Source links open an evidence detail within the pane, with a back action returning to the answer. Provider/method/version, run identifier, timestamp and original result field belong in this detail. Scientific context citations open the cited document or record. The visible claim must match what the source actually supports.

Sponsor recognition is compact and purposeful: show Boltz or Tamarind beside the method evidence, and “Custom assistant · Adaption” in the assistant's information menu once that model is actually active. Do not make users choose raw APIs to complete the primary workflow.

## 11. Design iteration 2 — critique and revisions

This is a written design review, not user testing or a rendered UI evaluation. The following decisions refine the first pass and govern the later Figma build.

| Issue found in the first pass | Revision | Expected benefit |
| --- | --- | --- |
| A large molecular viewer leaves only a few candidate rows visible. | Add “Expand candidates” to the shelf toolbar. It collapses the stage to a 120 px selected-candidate strip and gives the table the remaining height. “Return to molecule” restores the camera and stage size. | Fast scanning without abandoning the visual workspace. |
| A persistent assistant can compete with evidence. | Evidence is the default right-pane tab. Assistant opens when asked or when the user chooses a suggested question; no automatic tab switch on a result. | Measurements stay visible while the researcher compares candidates. |
| Small-molecule and protein-binder language could be confused. | Display the modality in setup and the experiment header; preserve it per experiment. Unsupported modality changes create a new scoped setup, not a silent mutation. | The user knows what the system is actually generating. |
| “Independent validation” would overstate a second calculation. | Use “Complementary evaluation” and disclose the selected method. | Clear distinction between computational evidence and an experimental result. |
| Card grids obscure comparison across 20 candidates. | A table is P0; the gallery is P1. Thumbnail, ID and status provide recognition without oversized cards. | Efficient comparison and a smaller first-build scope. |
| A single overall score would hide method disagreement. | Show separate original metrics with direction/units and an explainable sort. Use textual disagreement with a detail view. | The ranking can be questioned and understood. |
| Live sorting could move the candidate the user is reading. | Freeze table ordering during inspection; announce new results and offer an explicit re-sort. | Stable interaction under asynchronous updates. |
| A branch canvas is excessive for a demo with two rounds. | Use a vertical history with parent links and change summaries. | Preserves the experiment story with fewer controls. |
| “Improve this” could imply a capability the generator does not expose. | Show a change preview with supported constraints and qualified reference usage. | The user can see exactly what the next run will request. |
| Selection can become ambiguous across views. | Distinguish one active candidate, the comparison set, and the evaluation set using names and count labels. | A checked box does not unexpectedly replace the viewed molecule. |

### Final selection model

One active candidate controls the viewer and Evidence pane. A separate bulk selection supports evaluation. “Compare selected” copies two or three selected IDs into the comparison view; the comparison's Remove control changes only that view. Returning to Workspace preserves the bulk selection. Label each count explicitly: “3 selected for actions” and “Comparing 3”. This avoids maintaining three unexplained sets of checkboxes on the same screen.

## 12. Visual system — first Figma token proposal

These tokens are design choices, not an existing brand. Use a simple “AI hack 2026” text placeholder until a product name is chosen. Do not spend the hackathon on a logo system.

### Colour and material

| Token | Value | Use |
| --- | --- | --- |
| canvas | #F5F6F4 | Main porcelain background |
| surface | #FFFFFF | Evidence pane, candidate table and input surfaces |
| surface-muted | #EEF1EF | Hover rows, secondary controls and grouped fields |
| text-primary | #172322 | Headings, labels and body text |
| text-secondary | #52615E | Supporting copy and metadata |
| border-subtle | #D8E0DC | Decorative dividers and surface separation |
| border-control | #7C8D87 | Input boundaries and control edges that must remain visible |
| accent | #087F72 | Primary actions, active selection marker and links |
| accent-hover | #066A60 | Primary hover/pressed state |
| accent-text-on-tint | #066A60 | Small links and selected labels on accent-soft backgrounds |
| accent-soft | #E3F3EE | Selected row and small selection chips |
| stage | #111918 | Molecular viewport |
| stage-raised | #1B2825 | Viewer tool surfaces |
| stage-text | #EEF6F2 | Text on the stage |
| stage-secondary | #B6C6BF | Viewer metadata |
| ligand-accent | #69DCC1 | Selected ligand highlight in a deliberately chosen custom colour mode |
| caution / caution-bg | #8C4B0D / #FFF2DC | Missing evidence, differing methods and recoverable warnings |
| error / error-bg | #A93232 / #FDECEC | Failed actions and field errors |
| focus | #2563EB | Keyboard focus, separate from selection |

Keep conventional atom colouring available and clearly named. If the selected ligand uses a uniform accent, label that representation rather than implying teal encodes atom type. Selection outlines and text remain available for colour-blind users.

Use the darker accent-text-on-tint for small text on the selected-row background; the base accent is reserved there for non-text markers. Draw the focus ring with a 2 px offset into the surrounding light surface or dark stage, rather than directly against a teal button fill.

Surfaces are mostly flat. Use a 1 px border, a 12 px panel radius and minimal shadow. Reserve a soft shadow for a floating drawer or popover. Primary buttons have a 10 px radius and 44 px height. Chips use a 6–8 px radius; not every label needs to be a pill. The molecular stage can use a 16 px radius to distinguish it as the main working surface.

### Typography and spacing

| Role | Proposed style |
| --- | --- |
| Entry heading | Inter, 36/44 px, weight 500, slight negative tracking |
| Screen title | Inter, 24/32 px, weight 600 |
| Section heading | Inter, 16/24 px, weight 600 |
| Body and controls | Inter, 14/20 px, weight 400 or 500 |
| Metadata | Inter, 12/18 px, weight 400; never use this for the main explanation |
| Metric value | Inter, 16/24 px, tabular numerals, weight 500 |
| IDs and short scientific strings | IBM Plex Mono, 12/18 px; long strings get a dedicated expandable field |

Use a 4 px spacing base: 4, 8, 12, 16, 24 and 32 px. Panel padding is 20 or 24 px. Candidate rows are 56 px high with 40 px chemical thumbnails; headers and toolbars are 40–44 px. Numeric columns align right; text aligns left. Avoid uppercase paragraphs, tiny grey evidence text and decorative letter spacing.

Use one family of 18–20 px outline icons. Icon-only controls need an accessible label and focus tooltip. The selected tab has text weight and an underline in addition to colour.

## 13. Design iteration 3 — interaction choreography

### Three signature interactions

**1. Candidate to evidence.** The user selects C-07. Its row receives a tinted background and a 2 px leading marker immediately. The candidate ID updates in the stage and context pane together. When its actual pose is ready, the new structure fades in without changing the protein camera. The two-line explanation and evidence replace the prior candidate's content as one coherent update. If loading is needed, the new ID remains visible above an explicitly loading pane; old evidence is never shown under the new candidate's name.

**2. Compare to explanation.** The user selects three candidates and opens Compare. Their order matches their selection order, with a visible way to change it. Clicking a method's metric row highlights the same row across all three columns. “Explain this difference” opens an answer scoped to those IDs and that metric, with clickable evidence. Returning to Workspace restores the active candidate, the table's scroll position and the camera.

**3. Result to next round.** The user chooses a reference candidate and requests a different property balance. A drawer shows the proposed changes before a job exists. On creating the draft, a new round appears beneath its parent in History. After submitting, the header moves to the new round, while a persistent “From round 1” link retains context. The old results stay available.

### Motion rules

| Event | Motion proposal | Guardrail |
| --- | --- | --- |
| Hover and focus | 100–120 ms colour/opacity change | No movement of adjacent content |
| Candidate selection | 140–180 ms local fade | No chemical geometry morphing; loading state if data is not ready |
| Evidence detail or tab | 160 ms crossfade | Keep panel dimensions and return position stable |
| Drawer open/close | 220 ms ease-out, 16–24 px travel plus fade | Move focus into the drawer and return it to the trigger on close |
| New candidate arrival | 180 ms fade in its allocated row | Do not cascade or reorder all existing candidates |
| Explicit Fit candidate | 280–360 ms camera transition | Reduced-motion preference uses an immediate fit |
| New round added | 180 ms highlight in history | Do not auto-scroll away from the current work except when the user creates/opens the new round |

Suggested general easing: cubic-bezier(0.2, 0.8, 0.2, 1). Reduced motion removes spatial movement and camera travel; status updates remain immediate. Avoid bouncy panels, pulsing molecules and looping success animations.

### Interaction state contract

| Trigger | Immediate response | Completion or failure behaviour |
| --- | --- | --- |
| Submit target request | Preserve request; mark “Preparing experiment” | Produce a reviewable draft or an inline error with retry; do not start generation automatically |
| Click a validated run action | Disable duplicate submission and show “Starting…” | Attach the returned run to this round; on uncertain submission, reconcile status before allowing a new job |
| Select a candidate | Update active ID and visible selection | Render only evidence matching that ID and round; a slow previous response must not overwrite the current selection |
| Switch Evidence/Assistant | Keep candidate context fixed | Restore each tab's scroll position; previous assistant messages keep their scope labels |
| Open an evidence link | Show detail with source, method and timestamp | Back returns to the exact claim; unavailable sources stay visibly unavailable |
| Select two or three for comparison | Show count and “Compare selected” | Open aligned columns; preserve the original bulk selection |
| Request bulk evaluation | Display selected count, method and eligible subset | Jobs attach to candidates; excluded items have explicit reasons |
| Update sorting/filtering | Apply stated sort and filter labels | Retain active candidate even if hidden; show “Selected candidate is outside this filter” with a clear-filter action |
| Retry failed evaluation | Mark a new attempt as queued | Preserve the previous attempt and successful results; never re-run the whole batch implicitly |
| Create next-round draft | Show parent and editable changes | Cancel leaves the parent unchanged; save creates a draft, not a running job |
| Leave or reload the page | No forced navigation warning for an active submitted run | Restore server-backed status and last saved context; disclose a temporary loss of connection |

## 14. Loading, empty, error and uncertainty states

| Situation | What the user sees | Useful next action |
| --- | --- | --- |
| No experiments | One inviting entry prompt and a demo preset | Prepare experiment |
| Ambiguous target | Compact match list with identifiers, species and sources | Choose the intended target |
| Required target/pocket input unresolved | Inline issue on the exact field and a short explanation | Resolve target or pocket |
| Run queued | “Queued” plus elapsed time and method | Inspect plan or return later |
| No incremental outputs available | Named running stage; no simulated molecule thumbnails | Inspect target and activity |
| Some candidates ready | Ready candidates selectable; pending rows labelled | Inspect available results |
| Fewer than requested candidates returned | Actual returned count plus provider-reported explanation, if available | Continue with valid results or draft another run |
| No candidates pass current filters | Filter-aware empty state, not “experiment failed” | Clear or edit filters |
| No usable candidates generated | Preserve objective, submitted inputs and failed run | Adjust the draft or retry after reviewing the cause |
| One evaluation failed | “Failed” in that method's cell; other evidence retained | Retry that attempt |
| All evaluations failed | Batch-level explanation; generation results remain usable | Review method inputs and retry evaluation |
| Model outputs disagree | “Evidence differs” with original measurements | Compare methods and inspect assumptions |
| Missing pose | 2D structure if available, with explicit missing-pose label | Read evidence or request a supported pose computation |
| Viewer cannot render | Keep 2D structure/table and a plain rendering error | Retry viewer or continue in evidence view |
| Temporary connection loss | “Connection lost; last update [time]” | Reconnect; do not claim the remote job stopped |
| Cancel requested | “Cancellation requested” until acknowledged | Preserve completed outputs; disclose when remote cancellation is unavailable |
| API access or credits unavailable | Clear integration state and preserved draft | Resolve access; recorded demo remains explicitly labelled if used |

All sample counts in Figma are labelled as fixture data in the annotation layer. Use a partial-result fixture such as 17 completed and 3 failed only to demonstrate states, not as a reported experiment.

The interface distinguishes three evidence types: **source fact**, **computed result**, and **assistant interpretation**. Confidence metrics retain their actual definitions. Missing values appear as “Not available”, never zero. Default ranking uses a stated available metric over a stated cohort; do not silently treat failed candidates as the weakest or compare metrics from incompatible methods.

## 15. Responsive and accessible behaviour

Desktop is the hackathon's primary design target. Include one compact review layout so responsive behaviour is intentional.

- **1440 px and above:** full workspace and context pane; optional increase in stage width, with readable text widths capped.
- **1280–1439 px:** narrower context pane; reduce stage height when the viewport is short, and keep Expand candidates available.
- **1024–1279 px:** 1024–1199 uses the drawer rule from section 8; 1200–1279 may retain the pane only when the central content remains readable. In either case, avoid clipped metrics.
- **768–1023 px:** one primary workspace column; Evidence/Assistant opens as a full-height side overlay. Compare supports two visible columns with an explicit route to the third.
- **Below 768 px:** replace the icon rail with a compact header. Stack target, selected candidate and evidence as tabs/sections. Offer candidate rows with only essential metrics and an expandable detail. Refinement uses a full-screen sheet. Dense three-way comparison switches to a candidate selector with pinned metric labels.

No essential action depends on hover, dragging, colour or 3D interaction. Provide buttons for fit/reset and keyboard equivalents for selecting candidates. Use visible focus outlines, labelled inputs, text-based status and a predictable focus order. The viewer should not intercept normal page scrolling unless it has focus or the user explicitly activates it.

Modal drawers trap focus, close with Escape when no unhandled submission is in progress, and restore focus to their opener. Inline field errors link to their fields. Status announcements are polite and coalesced; do not announce every atom render or every polling update.

Target at least 4.5:1 for normal text and 3:1 for meaningful control boundaries/focus indicators against adjacent colours; larger text follows the relevant contrast requirement. Verify the final Figma combinations, including disabled, hover and warning states. The decorative border token is not sufficient on its own for a required control boundary. Design pointer targets around 44 × 44 px, including a larger hit area around small checkbox artwork.

References: [W3C text contrast guidance](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) and [W3C non-text contrast guidance](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html). Inactive controls have exceptions in those criteria; keep their labels readable as a design choice.

## 16. Figma handoff

### File organisation

| Page | Contents |
| --- | --- |
| 00 · Direction | Short product promise, chosen visual direction, three signature interactions and explicit working assumptions |
| 01 · Foundations | Colour variables, typography, spacing, radii, elevation, icon rules and focus styles |
| 02 · Components | Auto-layout components with named states and slots |
| 03 · Main flow | Desktop frames for the complete first-round journey |
| 04 · States | Partial results, missing pose, disagreement, failed job, connection loss and empty filters |
| 05 · Iteration | Next-round drawer, change preview, round history and parent-round restoration |
| 06 · Compact layouts | Laptop workspace and compact candidate/evidence review |
| 07 · Prototype notes | Interaction triggers, state fixtures and the demo route |

### Core components and variants

| Component | Required variants/properties |
| --- | --- |
| App shell | Full context pane / drawer / compact header |
| Target chip and target detail | Resolved / ambiguous / incomplete; identity and modality |
| Run strip | Draft / starting / queued / running / complete / partial / failed / cancellation requested / cancelled |
| Primary button | Default / hover / focus / pressed / submitting / disabled with reason |
| Candidate row | Default / hover / active; independent checked state; method-level status |
| Metric cell | Value / pending / unavailable / failed; metric label, unit, direction and source |
| Evidence statement | Fact / computed / interpretation; source link and missing-evidence disclosure |
| Molecular stage | Target only / selected pose / loading / no pose / render failure |
| Context pane | Evidence / Assistant / evidence detail; scope header always present |
| Compare column | Candidate header / metric rows / missing data / active column |
| Change row | Original / proposed / unsupported / validation error |
| History item | Draft / running / complete / partial; active state and parent link |

Use auto layout for headers, tables, panes and drawers. Keep overlays, text styles and colour variables reusable. Annotate where the later implementation needs a real molecule renderer; do not invent molecular structures or use decorative generated art as scientific output.

### Required frames, in build order

| ID | Frame | Key content |
| --- | --- | --- |
| F01 | Workspace — selected candidate | The main visual benchmark: table, selected molecule stage and evidence pane |
| F02 | Compare — three candidates | Aligned method metrics and clear trade-offs |
| F03 | Next-round drawer | References, objective and before/after constraint changes |
| F04 | Start experiment | Plain-language brief and preset |
| F05 | Plan review | Target research, modality, 10/20 count and execution choice |
| F06 | Generation running | Realistic queued/running state without invented progress |
| F07 | Partial results | Ready candidates plus unavailable/failed method evidence |
| F08 | Evidence disagreement | Expanded original measurements and grounded explanation |
| F09 | Evaluation complete | Computational shortlist and justified next action |
| F10 | History — two rounds | Parent linkage and immutable first-round results |
| F11 | Laptop workspace | Narrower context treatment and expanded candidate mode |
| F12 | Compact review | Selected candidate and evidence on a small screen |

Build F01–F03 first to establish the distinctive product experience. Then connect the entry and progress frames. The natural prototype route remains F04 → F05 → F06 → F01 → F02 → F09 → F03 → F10, with F07/F08 as error/uncertainty branches. Figma prototypes may use labelled fixture data; the final live demo should prefer genuine recorded outputs when the live run is slow.

### Prototype acceptance checks

1. Select C-07 and confirm the row, stage label and evidence scope all agree.
2. Compare three candidates, inspect one metric, and return without losing selection or scroll position.
3. Demonstrate an unavailable score without turning it into zero or hiding the candidate.
4. Create a next-round draft, inspect its changed constraints, cancel, and confirm the original round remains intact.
5. Submit the next round and return to the parent via History.
6. Open the laptop layout and reach every primary action without horizontal page scrolling.
7. Use keyboard focus through setup, table, evidence and drawer; test reduced-motion transitions.

These are future prototype checks, not claims that a Figma file has already been tested.

## 17. Prioritised 24-hour build plan

The time boxes below are a proposed allocation of the available 24 hours, not a claim about the remaining clock or team size. Long training and molecular jobs should start early while UI work proceeds. This document does not start those jobs.

| Hours | Work and exit condition |
| --- | --- |
| 0–2 | Confirm the small-molecule scope, target preset, sponsor access and one complementary method. Inspect one real response shape. Prepare a compact assistant training/evaluation set and launch training as soon as it is ready. Start a valid generation run early enough to expose latency. |
| 2–5 | Build F01–F03 and foundations in Figma. Check selection, comparison and refinement before expanding the frame set. Continue long jobs separately. |
| 5–10 | Implement the workspace shell, target/plan review, candidate table, actual structure viewer and evidence pane. Connect generation status and persist the experiment/round. |
| 10–15 | Connect the chosen Tamarind method, compare view, partial outcomes, method-specific metrics and retries. Collect genuine outputs for a clearly labelled recorded replay. |
| 15–19 | Integrate the trained assistant, grounded explanation, supported next-round plan and parent-linked history. Evaluate request parsing, unsupported constraints and disagreement handling. |
| 19–22 | Refine visual details, keyboard operation, short-screen layout, state persistence and duplicate-run prevention. Complete the end-to-end route. |
| 22–24 | Freeze scope, rehearse the demo with real evidence, verify live/replay labels and make final presentation fixes. |

### P0 — the coherent demo

- One validated target preset and one explicit modality; preserve plain-language objective input.
- Generate 10–20 original candidates through the chosen Boltz generation capability.
- One complementary Tamarind method with candid method-specific outputs.
- Candidate table linked to a molecular viewer and an evidence pane.
- Two/three-way comparison, including a differing or missing-evidence state.
- An Adaption-trained assistant that produces a reviewable plan and grounded explanation.
- One next-round draft/run linked to the parent; simple history and restoration.
- Honest asynchronous states and one recorded, clearly labelled run for demonstration continuity.

### P1 — after the core loop works

- Gallery view; richer filtering; wider target search and richer research sources.
- More sophisticated structural diversity exploration and batch exports.
- More than one complementary evaluation method.
- Pose overlays after alignment has been verified.

### Deferred

Protein-binder/antibody workflows, arbitrary workflow graph editing, model training after every round, multi-user collaboration, procurement, synthesis ordering, and a fully featured mobile molecular editor. These can change the scope substantially and do not need to crowd the initial UI.

### Implementation handoff notes

The later build needs a UI, a server-side integration layer, asynchronous run tracking, persistent experiment/round records, and a molecular renderer. API credentials stay server-side. Store original method outputs and provenance alongside the readable summaries. Validate assistant-proposed actions before execution; the assistant does not fabricate scores or call arbitrary methods based on unvalidated prose.

The minimum state passed between components is the active experiment, round, candidate, action selection, comparison selection, table filters/sort, and context-pane mode. Submitted round inputs and completed original outputs remain immutable. This is enough architectural detail to protect the UI behaviour without choosing an unnecessary framework now.

## 18. Open decisions and design review status

| Decision | Working default | When to resolve |
| --- | --- | --- |
| Small molecule versus protein binder | Small molecule, following the latest prior proposal | Before implementing scientific inputs; the current visual brief uses this consistently |
| Product name | AI hack 2026 placeholder | Before final presentation polish |
| Demo target | Provisional BRD4 BD1 preset | Before the first real run, with exact identifiers/pocket checked |
| Complementary evaluation method | One supported docking method via Tamarind | During access/input/output validation |
| Score labels and ranges | Preserve the actual returned metrics and definitions | Once a real run's schema is inspected |
| Adaption model deployment | Train once; use experiment evidence as later context | During the earliest integration check |
| Timing and cost display | Provider estimate where available, otherwise explicit unknown | Once sponsor access and execution characteristics are observed |

Completed in this turn: recovered context, created the plan first, compared three visual directions, specified the eight core screens, reviewed weak points, and refined the interactions and Figma handoff. No generated images, Figma file, application build or scientific runs were produced. Visual quality still needs review in the actual Figma prototype; this is a detailed written specification.

Written review also checked the proposed colour pairs mathematically. White on the primary teal is approximately 4.90:1; secondary text on canvas is approximately 6.00:1; the control border against white is approximately 3.49:1. The initial teal-on-tint text combination was only approximately 4.27:1, so the specification now uses a darker accent for that text. These checks cover the listed token pairs, not full interface accessibility.

Next design action: create F01, F02 and F03 from this brief, then review the candidate-to-evidence interaction before building the rest of the screens.
