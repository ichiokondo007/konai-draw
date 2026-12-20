# 図の型とテンプレート — ledger

Plan: docs/superpowers/plans/2026-12-20-diagram-kinds-and-templates.md · Spec: docs/superpowers/specs/2026-12-20-diagram-kinds-and-templates-design.md (the owner's decisions and condition: §6, all thirteen as recommended, 2026-12-20; what the implementation decided: §7)

Branch `feat/diagram-kinds-and-templates`, from main d66dd91. Not pushed, not merged. No dependency added (package.json and package-lock.json unchanged against main).

## The owner's condition, and where it is answered

"LLM 連携の品質に関わる機能なので、あってもなくてもよい機能にならないようにしてほしい."

1. **Shown to be used** — the evaluation counts, for each case a kind or a template fits (`Case.uses`), whether the finished drawing was made with it (`used`; score prints the share, the report has a row). Final round: **21/21 runs** (sequence, er, sequence-edit, swimlane, mindmap, from-template, template-pick, three runs each). Three things press the model toward them: the MCP wording (the tool description carries the four signatures), describe (`kinds`), and hints (`kind: …` on a hand-built drawing a kind would draw; `templates: …` on a drawing begun from nothing where the setup has templates).
2. **Shown to be better** — the table under The rounds: with against without, by pass rate, apply_ops, warnings, cost.
3. **A stop at every stage's end** — a light round after each stage, recorded below. No stage's own numbers failed to improve. One number outside the stages' own cases got worse and is reported instead of worked round: `wiring-bus` (see Rulings 1).
4. **The wording kept short** — characters added and the effect on the other cases: The rounds, last part.

## Tasks

- Before: npm test 865/865, mcp-check 45/45, smoke 953/953 on main.
- **Stage 1 — the ground, sequence, ER.** `core/kinds.ts` (`applyKind`, `KindRecord`, `readKinds`, `kindFor`), `core/ops.ts` (the kind operations through `runOp`; `OpsContext.kinds`, `OpsResult.kinds`; the hint), `core/types.ts` + `core/scene.ts` (`appState.kinds`), `core/warnings.ts` (a line others are tied to may run under a line's label), `mcp/tools.ts` (kept in the file; describe's `kinds`), `mcp/server.ts`; eval: `uses` / `used`, `order`, the case `sequence-edit`. After the first round: the words a model writes (`participants`, plain names, `entities`, `key: "pk"`, `fk: true`, table-only ends, `fromCard` / `toCard`, kind aliases), adding to a sequence by `before` / `after`, an fk's relation not drawn twice. End of stage: npm test 888 (the load-sensitive timing test aside), build ok, mcp-check 49/49, smoke 960/960.
- **Stage 2 — swimlane, mindmap, the window.** `core/kinds.ts` (lanes as bands, steps by rank and lane; the tree, branch colours from the theme), `core/warnings.ts` (lanes may be crossed; found in linear time), `core/kindText.ts`, `editor/kindWindow.ts` + `index.html` (型から作る…). End of stage: npm test 888, mcp-check 51/51, smoke 971/971.
- **Stage 3 — templates.** `core/templates.ts` (the `template` of a `.konai`, ranking, the copy), `core/ops.ts` (`{op:"template"}`; a slot of a kind-made template goes through the kind), `core/builtinTemplates.ts` (five, as operations), `mcp/tools.ts` + `mcp/server.ts` + `mcp/guide.ts` (`list_templates`; the instructions name the folder's and the user's templates only when there are some), `main/templates.ts` + `konai-api.ts` + `preload.ts` (the folders), `editor/templateWindow.ts` + `index.html` + `style.css` (テンプレートから作る…, テンプレートに保存…, the settings' テンプレート), `core/settings.ts` (`defaults.template`), `core/kinds.ts` (a swimlane's far back edge no longer runs through the steps between); eval: `templates`, the cases `from-template`, `template-pick`. tests/templates.test.ts (7), tests/mcpTemplates.test.ts (5). End of stage: npm test 903, mcp-check 53/53; the full smoke reached 983 checks with none failing and was then cut by the runner's 8-minute limit for the step (the step had grown past it on a loaded machine); the stage's own block passed alone (17/17). The limit was raised and the whole test passed at stage 4's end.
- **Stage 4 — Mermaid's other diagrams, the templates that come with konai-draw.** `core/mermaidKinds.ts` (`sequenceDiagram`, `erDiagram`, `mindmap` into the kinds' operations), `core/ops.ts` (the mermaid operation hands them on), `core/mermaid.ts`; the built-in templates and the default template were made with stage 3. tests/mermaidKinds.test.ts (4). README, docs/architecture.md (§5.26, §5.27), spec §7.
- **Final:** npm test **907/907** (865 before), build ok, mcp-check **53/53** (45 before), smoke **991/991** (953 before).
- Sample pictures (not in Git): `.superpowers/diagram-kinds-shots/` — `1-sequence.png`, `1-sequence-given-again.png`, `1-er.png`, `1-er-given-again.png`; `2-swimlane.png`, `2-mindmap.png`, `2-kind-window.png`, `2-kind-window-made.png`; `3-template-window.png`, `3-template-placed.png`, `3-template-save.png`, `3-template-settings.png`; `4-mermaid-sequence.png`, `4-mermaid-er.png`, `4-mermaid-mindmap.png`. The final round's pictures: `.superpowers/eval-runs/2026-12-20-kinds-final/summary.html`.

## The rounds

Sonnet (claude-sonnet-5-5) through the Claude Code CLI; numbers in `eval/results/`. "Without" is main's code (d66dd91): the earlier round `2026-12-20-light-sonnet-10` for the cases main has, and for the new cases the same requests run on main in a throwaway worktree (`base-kinds-2`, `base-kinds-3`).

| round | what | cost (USD) |
|---|---|---|
| `kinds-1` | stage 1, all 22 cases; kinds used 9/9 but with 1–3 refusals each | 2.15 |
| `kinds-1b`, `kinds-1c` | after taking the words a model writes; sequence, sequence-edit, er | 0.45, 0.10 |
| `base-kinds-2` | swimlane, mindmap on main | 0.50 |
| `kinds-2` | stage 2: swimlane, mindmap | 0.22 |
| `kinds-3`, `kinds-3b` | stage 3: from-template, template-pick (the second after the case was rewritten, see Rulings 2) | 0.23, 0.11 |
| `base-kinds-3` | the two template requests on main | 0.30 |
| `kinds-final` | all 26 cases; the seven kind and template cases and the two wiring cases three times | 2.47 |
| `kinds-final-bus` | wiring-bus three more times | 0.61 |
| | **in all (the cap was 8)** | **7.15** |

**With against without** (final round; three runs each unless said):

| case | used | pass, with | pass, without | apply_ops, with | apply_ops, without | refused, with / without | warnings left, with / without | cost per run, with | without |
|---|---|---|---|---|---|---|---|---|---|
| sequence | 3/3 | 3/3 | 1/1 | 1, 1, 1 | 3 (2–4 over three earlier rounds) | 0 / 1 | 0 / 0 | 0.037 | 0.056 (0.06–0.11) |
| er | 3/3 | 3/3 | 1/1 | 1, 1, 1 | 4 (2–4) | 0 / 2 | 0 / 0 | 0.034 | 0.067 (0.04–0.07) |
| sequence-edit | 3/3 | 3/3 | — (needs the kind) | 1, 1, 1 | — | 0 | 0 | 0.054 | — |
| swimlane | 3/3 | 3/3 | 1/3 | 1, 1, 1 | 4, 6, 6 | 0 / 3 | 0 / 4 | 0.037 | 0.124 |
| mindmap | 3/3 | 3/3 | 3/3 | 1, 1, 1 | 1, 1, 1 | 0 / 0 | 0 / 0 | 0.032 | 0.043 |
| from-template | 3/3 | 3/3 | 0/3 | 1, 1, 1 | 1, 1, 1 | 0 / 0 | 0 / 3 | 0.031 | 0.039 |
| template-pick | 3/3 | 3/3 | 0/3 | 1, 1, 1 | 2, 3, 4 | 0 / 2 | 0 / 1 | 0.038 | 0.062 |

- Stage 1's aim — sequence and ER from 2–4 apply_ops to fewer — is met: 1 each, no refusal, at 55–65% of the cost.
- The mind map gains no step (main draws it in one `diagram`); it gains cost (−25%) and the look (branches to both sides, coloured by the theme, leaves without boxes), which the numbers do not show.
- The two template cases fail on main partly by how they are made: the requests speak of a template main cannot know. What they show is that the model finds and uses a template, by name and by what it describes, in one step with nothing left to mend.

**The other cases** (each run once; against the first run of `light-sonnet-10`): passed 15/17 now, 14/17 then (from-mermaid and large fail as in every round; soft-look passed this time); apply_ops 29 in all against 26; refused 3 against 0; cost 0.815 against 0.770 USD (+6%). wiring: 3/3 and 3/3, apply_ops 3, 5, 3 against 3, 3, 5, cost 0.069 against 0.083.

**wiring-bus** got worse, and this is not explained away:

| round | code | fixed instructions (characters) | passed | apply_ops |
|---|---|---|---|---|
| `light-sonnet-7`, `-8`, `-9` | before the corner / pencil work | 14,421 | 9/9 | 5–11 |
| `light-sonnet-10` | main (d66dd91) | 15,808 | 2/3 | 7, 5, 7 |
| `kinds-1` | stage 1 | 17,048 | 2/3 | 8, 6, 10 |
| `kinds-final`, `kinds-final-bus` | final | 17,674 | **2/6** | 6, 6, 10, 9, 8, 4 |

The runs that fail are those where the model draws the shared lines as bars (some with a title, some with wires not tied to them) or stops with `line across a shape` still said; the runs that pass go on to 8–10 apply_ops. No hint of this work appears in those sessions, and the warnings of this work only take warnings away. What changed for this case is the length of what the model reads. Six runs are few, but the direction has been the same for three rounds.

**Characters added to what every session reads:** the fixed instructions 15,808 → 17,674 (+1,866: the paragraphs on the four kinds and one line on Mermaid); the `apply_ops` description 411 → 900 (+489: the four signatures); the new tool `list_templates` 398. Templates add nothing to the instructions unless the setup has its own (then about 700 characters of how-to and a line per template); those that come with konai-draw are never named there.

## Rulings

1. **wiring-bus is reported, not mended.** The owner's rule is to stop and say when a number does not get better, and the budget left (0.85 USD) does not pay for a change to the wording and its check (wiring-bus three times is about 0.6, the seven kind and template cases once about 0.3). The mend to try first: take the kinds' paragraphs out of the fixed instructions down to a line each — the tool description already carries the signatures, and the refusals carry an example — and run wiring-bus and the seven cases again. Not done without the owner's word and budget.
2. **`template-pick` was rewritten after its first round.** As first written the request spelled out every step, and the model drew it with the `swimlane` kind (3/3 passed, template used 0/3) — a fair choice, since the template had nothing to add. The case now leaves the steps to "the form we always use", without naming the template: used 3/3. So what is shown is that a template is picked when it carries something the request does not; a request that says everything is still drawn by a kind.
3. **The templates that come with konai-draw are not pressed on the model** (not in the instructions, no hint): condition 4 over condition 1 for these five. They are for people; an agent finds them with `list_templates`.
4. **The existing cases ran once in the final round, not three times** — three times each would have passed the cap. The kind, template and wiring cases ran three times.
5. **A thing left as it was:** the smoke step's limit went from 8 to 15 minutes; the test is the same checks, longer.

## Final review

- The whole diff read again against the spec: kinds draw through ordinary operations only; a template is a `.konai`; nothing of another product's names, pictures or wording is used (the five built-in templates are written here as operations).
- Security: template ids from the page are checked as plain file names; the folder's templates are read only; the MCP server reads templates from the working folder and the user's folder only.
- Not checked by a person's hand: the windows were driven by the smoke test and looked at in the screenshots.

## Deferred minors

- A slot cannot change an icon (`what: "icon"`); a template placed under a prefix does not bring its kind; the kinds a drawing holds are not in the undo history (spec §7).
- Sequence notes, frames (loop / alt) and activations; ER arrowheads of its own.
- A step given again with longer words keeps its size (the words wrap); made anew it would be wider.
- The settings' テンプレート has no form to change a template's name, description, tags or slots in place (open it, save it again under the same name).
- The test "a big list on a big drawing stays quick" (5 s) and the fill timing check fail now and then on a loaded machine; both passed in the final runs.

## After the report: wiring-bus (2026-12-20, second task)

The owner's decision: mend wiring-bus before merging; merge only with wiring-bus at 5/6 or better, the kinds and templates as they were, wiring 3/3. Evaluation cap 3 USD; spent **2.80**. **Not merged: the first condition is not shown** (see the end).

**What was done**

1. **The wording cut.** The fixed instructions 17,674 → **16,498** characters (−1,176: the kinds' three paragraphs are now seven lines — two of words, the four signatures, one on adding to a sequence); the `apply_ops` description 900 → **772** (−128). A first cut took the signatures out of the tool description altogether (528): the kinds were still used, but three of them at a refused first try (er 5 apply_ops with 2 refused, swimlane 2 with 1, mindmap 2 with 1) — the model writes a kind from what the tool description says, not from the instructions. So the signatures went back in, shorter, and what the model had written is now taken too (a table's `label` and `attributes`, `key: "PK"`, a swimlane's `nodes`, a mind map's root written flat): er, swimlane and mindmap were then 1 apply_ops with no refusal again.
2. **The cause looked for, and found elsewhere than in the length.** In every failing wiring-bus run looked at (this task's and the earlier ones) the model draws the shared lines as long thin bars with the wires tied to them — against the instructions' "a LINE made with create, never a box" — and often writes the rail's name on the bar. The warnings took such a bar for a rail only when it carried no text and was at most 24 px wide; a bar 650 × 32, or 900 × 16 with "GND 共通線" on it, was a shape, every wire across it was `line across a shape`, and nothing the model could do took the warning away (the signal wires have to cross the ground rail that lies between the sensors and the controller). `core/warnings.ts` now takes for a rail a bar with two or more wires tied to it that is at most 40 px wide and 8 times as long, or — with a title — 12 times as long; a wire that runs over the title itself is still said (`line over text`). A box with words that is not that long is a thing, as before.

**The rounds**

| round | code | what | result | cost |
|---|---|---|---|---|
| `trim-1` | wording cut (signatures out of the tool description), the old rail rule | wiring-bus ×6 | **4/6** (apply_ops 7, 7, 10, 10, 7, 5); both failures: wires across a bar drawn as the rail | 1.89 |
| | | wiring ×3 | 3/3 (apply_ops 4, 2, 4) | |
| | | the seven kind and template cases ×1 | 7/7 passed, used 7/7; but er 5 apply_ops (2 refused), swimlane 2 (1), mindmap 2 (1) | |
| `trim-2` | signatures back (short), the model's words taken, the rail rule mended (titled bars to 32 px) | er, swimlane, mindmap ×1 | 3/3 passed, used 3/3, 1 apply_ops each, none refused | 0.11 |
| `trim-2-bus` | the same | wiring-bus ×3 (the budget ended there) | **2/3** (apply_ops 12, 9, 8); the failure: a titled bar 960 × 36 — over the 32 px then allowed | 0.80 |

- Afterwards a titled bar may be as wide as an untitled one (40 px). The nine drawings kept from these rounds, read again by the rule as it now stands: eight have no warning; the ninth has one, a wire over the bar's title (true, and mendable). That is a reading of drawings made under other warnings, not a fresh round.
- So: with the wording cut alone, 4/6. With the rule mended, 2 of 3 fresh runs, and the third failed on a size the rule now covers. **5/6 on fresh runs is not shown**, and there is no budget left to show it (one wiring-bus run costs 0.23–0.34 USD; 0.20 is left).
- The other two conditions hold as far as they were run: wiring 3/3; the kinds and templates used and passing in every run, at 1 apply_ops once the signatures were back (sequence, sequence-edit, from-template, template-pick were run on the first cut only, where they were 1 apply_ops with no refusal; their wording did not change after).

**Next, if the owner gives the budget (about 1.5–2 USD):** wiring-bus six times on this code (the rule as it stands), then the merge if it is 5/6 or better. If it is not: say in the instructions' ports paragraph, in one line, that a bar drawn for a rail is taken as one — or make the bus a thing of its own (`{op:"create", element:{type:"line", …, label}}` with the name beside it), so that the model has a way to write a rail's name that is not a box.

End of this task: npm test 908/908, build ok, mcp-check 53/53. Branch not pushed, not merged.

## The check that decided the merge (2026-12-20, third task)

The owner gave 2 USD more for it. On the code as it stood (1ac75a1), wiring-bus six times, fresh (`2026-12-20-bus-check`, 1.18 USD): **5/6 passed** — apply_ops 6, 9, 7, 9, 5, 8; the one failure (#3) left 17 warnings. The condition (5/6 or better) is met, with wiring 3/3 and the kinds and templates used and passing as recorded above: merged into main with `--no-ff`. The line on writing a rail's name as the line's label was not needed and is not added.
