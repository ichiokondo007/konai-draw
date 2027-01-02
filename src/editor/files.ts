// Files: new, open, save, export as PNG (all, or the selection to a file or the clipboard), and loading a scene.
import rough from 'roughjs';
import { parse, serialize, DEFAULT_APP_STATE } from '../core/scene.ts';
import { kindsWithin } from '../core/kindCopies.ts';
import { reopenPlan } from '../core/reopen.ts';
import type { MermaidDraft } from '../core/mermaidDraft.ts';
import { EXPORT_MAX_SIDE, exportPart, exportScale, readExportOptions } from '../core/exportOptions.ts';
import { MAX_CARRIED } from '../core/pngMeta.ts';
import { withBlursOver } from '../core/blur.ts';
import { createSvgContext } from '../core/svgContext.ts';
import { labelBoxes } from '../core/labels.ts';
import { sceneBounds } from '../core/navigation.ts';
import { TAG_MARGIN, placeTags, tagSize, tagTexts, taggedElements } from '../core/idTags.ts';
import type { IdTag } from '../core/idTags.ts';
import { drawElement, drawIdTags, drawJoints, measureIdTag } from '../render.ts';
import { context2d, heldBy, modalWindowOpen, tableWindowOpen } from './editor.ts';
import type { Editor, PngHolds, SceneData } from './editor.ts';
import type { Box, DrawElement } from '../core/types.ts';
import { createImageStore } from '../imageStore.ts';
import type { ImageStore } from '../imageStore.ts';
import { createMermaidStore } from '../mermaidStore.ts';
import type { MermaidStore } from '../mermaidStore.ts';
import type { OpenedFile } from '../konai-api.ts';
import type { SetAside } from '../core/works.ts';

/** Where a picture's image elements and Mermaid diagrams are drawn from. */
interface Pictures { images: ImageStore; mermaids: MermaidStore }

const EXPORT_PADDING = 10;
/** How long a window that is to close waits for a save being written before it asks about unsaved changes (ms; as main.ts FLUSH_TIMEOUT). */
const SAVE_WAIT_AT_CLOSE = 2000;
/** How long the first save of a new drawing waits for the drawing's name before it asks where to save (ms). */
const NAME_WAIT = 1000;
const SELECTION_FILE_NAME = '選択範囲.png';

export function installFiles(editor: Editor): void {
  const { state, history, images, mermaids, api } = editor;

  /** The id tags of the last render that asked for them (see renderDrawing): for the tests. */
  let lastIdTags: IdTag[] = [];

  // ---------- the saves of the drawing that is open ----------
  // A file is written by the main process, and on a slow disk that takes a while. Meanwhile the drawing can be
  // changed, saved again, saved elsewhere or replaced: what the answer says is about the drawing as it was written.
  /** Counts the drawings opened: the answer to a save of one before says nothing about the one that is open. */
  let drawing = 0;
  /** The saves of this drawing in the order they were begun, and the latest whose answer was taken: an older one's is not. */
  let begun = 0, answered = 0;
  /** The save being written to the drawing's file; and the one that asks for a file (the latest of those). */
  let writing: Promise<boolean> | null = null, naming: Promise<boolean> | null = null;
  /** The save that will ask for a file, while it waits for the drawing's name: its dialog is still to come, and another save asked for is this one. */
  let unnamed: Promise<boolean> | null = null;
  /** The next save, waiting for those to end: one however often it is asked for — it writes the drawing as it is then. */
  let waiting: { byItself: boolean; done: Promise<boolean>; settle: (saved: boolean | Promise<boolean>) => void } | null = null;
  /**
   * The last save to the drawing's file, when it could not be written: `state.edits` then, when, and whether the
   * person was told. A save by itself that fails says nothing at first and is tried again after a while (a file
   * held for a moment by another program, a network folder away for a moment): twice, and the next failure is
   * told. What the person was told of is not tried again by itself until the drawing changes (each try would
   * tell them again).
   */
  let failed: { edits: number; at: number; told: boolean } | null = null;
  /** The saves by themselves that failed without a word, one after another; and how long each is waited after (ms). */
  let quietFailures = 0;
  const TRY_AGAIN_AFTER = [1500, 4000];

  function forgetSaves() {
    drawing++;
    waiting?.settle(false);
    writing = naming = unnamed = waiting = failed = null;
    quietFailures = 0;
  }

  function loadScene(result: SceneData, filePath: string | null, as: { work?: { id: string; touched: boolean; name: string; mermaid: MermaidDraft | null }; name?: string; touched?: boolean } = {}) {
    forgetSaves();
    // Another drawing: it is kept as a work of its own, and the one before is left as it is now (editor.ts).
    editor.leaveWork({ file: filePath, ...as });
    editor.forgetMermaidEditor();
    // (Whatever brought it — a file opened, a drawing handed over, a draft chosen: the list of drafts has its answer.)
    editor.closeWorks();
    // (A PNG asked about was the drawing before's.)
    editor.closePngWindow();
    editor.closeSaveTemplate();
    // (What the bar said was about the drawing before.)
    editor.hideNotice();
    editor.action = null;
    editor.nudging = false;
    images.replaceAll(result.files ?? {});
    mermaids.clear();
    // setElements puts connected ends back on their shapes; that result is the first undo step, not a change.
    editor.setElements(result.elements);
    editor.select([]);
    state.background = result.appState.viewBackgroundColor;
    state.diagramDirection = result.appState.diagramDirection ?? null;
    state.theme = result.appState.theme ?? null;
    state.kinds = result.appState.kinds ?? [];
    state.template = result.appState.template ?? null;
    state.templateMemo = result.appState.templateMemo ?? null;
    state.view = { zoom: result.appState.zoom, scrollX: result.appState.scrollX, scrollY: result.appState.scrollY };
    state.filePath = filePath;
    state.dirty = false;
    // The file of the drawing before is followed no more (the one that opens a file follows it: see openFile).
    editor.liveArm(null);
    history.reset(state.elements, state.kinds);
    // Another drawing: an agent's look at the one before is out of date.
    state.revision++;
    // Boxes in older files were measured in another font.
    editor.refitText(state.elements);
    editor.afterChange();
  }

  /**
   * A file that holds no view of its own (one written outside the app — the MCP server's — or never moved in:
   * 100 % from the origin) is shown whole when part of it cannot be seen: under the toolbar, behind a panel, off
   * the window. One that is all in sight stays as it is; a view a person left in the file is theirs, and is kept.
   */
  function showUnseen(view: { zoom: number; scrollX: number; scrollY: number }) {
    if (view.zoom === DEFAULT_APP_STATE.zoom && view.scrollX === DEFAULT_APP_STATE.scrollX && view.scrollY === DEFAULT_APP_STATE.scrollY) editor.fitToScene(true);
  }

  /**
   * Whether the drawing may be replaced: 'yes' — nothing is lost by it, or the user chose to discard; 'saved' —
   * they saved it; 'busy' — they saved it, and drew on while it was written (the caller says so); 'no'. Asked about is only a drawing saved to a file that has unsaved changes. A drawing with no
   * file is a draft: the app keeps it (the list of drafts shows it), so nothing is asked — once it is written as
   * it is now. When it cannot be (a start that failed keeps nothing by itself; a full disk), it would be lost:
   * then it is asked about, as it always was.
   */
  async function mayReplace(): Promise<'yes' | 'saved' | 'no' | 'busy'> {
    if (!api) return 'yes';
    let lost: 'changes' | 'drawing' = 'changes';
    if (!state.filePath) {
      // (A draft nobody drew in, or with nothing in it, is not kept: there is nothing of anybody's in it.)
      // (Another drawing came meanwhile: `settled` looks at that one.)
      if (!editor.workKept() || await editor.keepWork() !== 'lost') return 'yes';
      lost = 'drawing';
    } else if (!state.dirty) return 'yes';
    const choice = await editor.ask(() => api.confirmDiscard(lost));
    if (choice === 'discard') return 'yes';
    if (choice === 'save') {
      const saved = await saveFile(false);
      return state.filePath && !state.dirty ? 'saved' : saved ? 'busy' : 'no';
    }
    return 'no';
  }
  /** The person is in the middle of something that a change of the drawing would throw away: a stroke or a drag, the 表の色 window, the Mermaid editor. */
  const inHand = (): boolean => !!editor.action || heldBy() !== null;
  /**
   * `mayReplace`, of the drawing as it is when this resolves: nothing holds the drawing while it is written or
   * asked about, so what was drawn or typed meanwhile is written or asked about too, until nothing changed during
   * it. 'busy': something is in hand — the drawing is not to be replaced, and the caller says so. (The caller
   * replaces it at once: after another wait it looks again.)
   */
  async function settled(): Promise<'yes' | 'saved' | 'no' | 'busy'> {
    for (;;) {
      if (inHand()) return 'busy';
      if (editor.editing) editor.finishEditing();
      const of = drawing, edits = state.edits;
      const may = await mayReplace();
      if (may === 'no' || may === 'busy' || (!inHand() && !editor.editing && drawing === of && state.edits === edits)) return may;
    }
  }
  /** True when it is fine to replace the drawing now: nothing is lost by it, or the user saved or chose to discard. `stopped`: what is said when something is in hand. */
  async function okToReplace(stopped: string): Promise<boolean> {
    const may = await settled();
    if (may === 'busy') editor.toast(stopped);
    return may === 'yes' || may === 'saved';
  }
  const NOT_NEW = '操作の途中だったので、新しい図にするのをやめました（もう一度選んでください）';
  const FILE_NOT_OPENED = '操作の途中だったので、ファイルを開くのをやめました（もう一度開いてください）';
  const NOT_CLOSED = '操作の途中だったので、閉じるのをやめました（もう一度閉じてください）';
  const WORK_NOT_OPENED = '操作の途中だったので、開くのをやめました（もう一度選んでください）';

  /** A new drawing in the window, as 新規 makes it: empty, with no file, in the settings' default theme and as a copy of their default template. */
  async function freshDrawing() {
    loadScene({ elements: [], appState: { ...DEFAULT_APP_STATE } }, null);
    const opened = drawing, edits = state.edits;
    // A new drawing lies in no folder (no folder's settings), and starts in the settings' default theme.
    await editor.loadSettings().catch(() => undefined);
    if (drawing !== opened) return;
    const usual = state.settingsLayer.defaults.theme;
    if (usual) editor.useTheme(usual, true);
    // The settings' default template: the new drawing is a copy of it (not a change to be saved, nor a step to undo).
    const start = state.settingsLayer.defaults.template;
    if (start) {
      await editor.loadTemplates().catch(() => undefined);
      // Another drawing was opened meanwhile, or something was drawn in this one — or is being drawn or typed: that
      // is somebody's, and not made away with.
      if (drawing !== opened || state.edits !== edits || inHand() || editor.editing) return;
      if (editor.applyOps([{ op: 'template', id: start }]).ok) {
        history.reset(state.elements, state.kinds);
        state.dirty = false;
        editor.fitToScene(true);
        // What it starts as is nobody's drawing yet: left as it is, it is not kept as a draft.
        editor.workFresh();
        editor.afterChange();
      }
    }
  }

  async function newFile() {
    if (editor.action) return;
    if (!(await okToReplace(NOT_NEW))) return;
    await freshDrawing();
  }

  async function openFile() {
    if (!api || editor.action) return;
    const pick = api.openFile, told = api;
    try {
      await openPicked(() => pick());
    } finally {
      // (The file picked is held for this window from the moment it was picked — main.ts `takeFile`. Whether the
      // window has it now is in its title; the app is told to look: a file that did not come — it could not be
      // read as a drawing, the person said no — is nobody's again at once.)
      editor.updateTitle();
      told.takeDone();
    }
  }

  /** Counts the files chosen in 最近使ったファイル: while one is looked at, a later choice takes its place. */
  let chosenRecent = 0;
  async function openRecent(file: string, tell: (words: string) => void = editor.toast): Promise<'opened' | 'gone' | 'no'> {
    if (!api || editor.action) return 'no';
    const read = api.recentOpen, told = api;
    const nth = ++chosenRecent, before = drawing;
    const look = await api.recentLook(file);
    // (Something else was opened, or chosen, meanwhile.)
    if (nth !== chosenRecent || drawing !== before) return 'no';
    const name = file.split(/[\\/]/).pop() ?? file;
    if (look === 'here') {
      editor.closeWorks();
      return 'opened';
    }
    if (look === 'gone') tell(`${name} が見つからないので、「最近使ったファイル」から外しました`);
    if (look === 'silent') tell(`${name} の場所が応えないので、開けませんでした（つながっているか確かめて、もう一度選んでください）`);
    if (look !== 'there') return look === 'gone' ? 'gone' : 'no';
    try {
      await openPicked(() => read(file));
    } finally {
      // (As in openFile: a file that did not come is let go of.)
      editor.updateTitle();
      told.takeDone();
    }
    return drawing === before ? 'no' : 'opened';
  }

  /** The drawing `pick` gives (null: none) is opened in place of the one open — asked about first, when that has unsaved changes. */
  async function openPicked(pick: () => Promise<OpenedFile | null>) {
    if (!(await okToReplace(FILE_NOT_OPENED))) return;
    // The drawing as the question above was about it (then: as it was last looked at).
    let opened = drawing, edits = state.edits;
    const file = await pick();
    if (!file) return;
    let result: ReturnType<typeof parse>;
    let aside: { id: string; kept: SetAside } | null = null;
    // (Said whether or not the file is opened in the end: the changes are a draft from then on.)
    const sayAside = () => { if (aside && file.path) tellAside(file.path.split(/[\\/]/).pop() ?? file.path, aside.id, aside.kept); };
    // The file may have been waited for (it was being written just then: main.ts), then the look for its changes that
    // were not saved — and nothing held the drawing meanwhile. What was drawn since is asked about, as anything
    // unsaved is: after every wait, until nothing changed during it.
    for (;;) {
      if (editor.editing && !inHand()) editor.finishEditing();
      if (inHand() || drawing !== opened || state.edits !== edits) {
        const may = await settled();
        if (may === 'busy') editor.toast(FILE_NOT_OPENED);
        // (Saved just now into the very file that was read before: the drawing open is that file, as it now is.)
        if (may === 'busy' || may === 'no' || (may === 'saved' && state.filePath === file.path)) return sayAside();
      }
      result = parse(file.text);
      if (!result.ok) {
        editor.toast(`このファイルは開けませんでした（${result.error}）`);
        return;
      }
      if (!file.path) break;
      // The file has changes of a time before that were not saved (the app died, or was ended by the system, with
      // them): it is opened with them — when the file is still as the app left it —, and a bar says so. One that
      // changed meanwhile is opened as it is now, as was asked for; the changes are a draft from then on, in the
      // list of drafts, and a bar says where they are.
      opened = drawing;
      edits = state.edits;
      const kept = api ? await api.workOfFile(file.path).catch(() => null) : null;
      const came = kept === null ? 'none' : await openWork(kept, { file: file.path, drawing: opened, edits });
      if (came === 'opened') return;
      if (came === 'busy') return sayAside();
      if (kept !== null && typeof came === 'object') aside = { id: kept, kept: came.aside };
      if (!inHand() && !editor.editing && drawing === opened && state.edits === edits) break;
    }
    // (The drawing that was in a picture is a draft, named after the picture — and somebody's: kept, though nothing is changed in it.)
    loadScene(result, file.path, file.from && !file.path ? { name: file.from.replace(/\.png$/i, ''), touched: true } : {});
    showUnseen(result.appState);
    // The file is followed from here on: what changes in it outside comes into the drawing (liveSync.ts).
    if (file.path) editor.liveArm(file.text);
    if (file.from) editor.toast(`${file.from} に入っていた図を開きました（保存すると、新しい .konai になります）`);
    sayAside();
    // The folder it lies in may have settings of its own.
    await editor.loadSettings().catch(() => undefined);
  }

  /**
   * Work `id` — a draft, or a file's work with changes that were not saved (the list of drafts shows both:
   * worksWindow.ts) — is opened in place of the drawing that is open. A draft comes as it was left. A file's work
   * comes with its file when that is safe (core/reopen.ts, as it always did at a start): the file as the app left
   * it — then the drawing is that file's again, with its unsaved changes; a file that changed meanwhile, is gone
   * or cannot be read is not touched — the drawing then comes as a draft, and that is said. The file is looked at
   * only now, not when the list is shown. False: it was not opened (the person kept their drawing, or it cannot be read).
   */
  async function openWork(id: string, withFile: { file: string; drawing: number; edits: number } | null = null): Promise<'opened' | 'no' | 'busy' | { aside: SetAside }> {
    if (!api || (editor.action && !withFile)) return 'no';
    // (The drawing that is open: there is nothing to do.)
    if (id === editor.workId()) return 'opened';
    // (Opened with its file: whether the drawing may be replaced was asked where the file was chosen.)
    if (!withFile && !(await okToReplace(WORK_NOT_OPENED))) return 'no';
    const opened = withFile ? withFile.drawing : drawing, edits = withFile ? withFile.edits : state.edits;
    const saved = await api.workRead(id);
    const result = saved ? parse(saved.text) : null;
    // Something was begun, drawn or typed while the work was read (its file may have been waited for): not made away
    // with. (What was being typed is put into the drawing first: it is a change like any other.)
    if (editor.editing && !inHand()) editor.finishEditing();
    const busy = inHand() || drawing !== opened || state.edits !== edits;
    if (!saved || !result?.ok || busy) {
      // (Read, and not shown: it is let go of again.)
      if (saved) await api.workLeave(id).catch(() => false);
      if (busy) editor.toast(withFile ? FILE_NOT_OPENED : WORK_NOT_OPENED);
      else if (!withFile) editor.toast('この図は開けませんでした');
      // (With its file: changes that cannot be read are no reason not to open the file as it is. Nothing is said of them: there is nothing to go to.)
      return busy ? 'busy' : withFile ? { aside: { kept: 'none' } } : 'no';
    }
    const link = saved.link;
    const inFile = link && link.text !== null ? parse(link.text) : null;
    const plan = reopenPlan(link, !!inFile?.ok, !!saved.mermaid);
    // The file was asked for, and these changes do not come with it (it changed meanwhile): the file is opened as
    // it is now — and never written here —, and the changes are a draft from now on (main/worksIpc.ts
    // `work-set-aside`): in the list of drafts, whether or not the person reads what the bar says.
    // (With nothing unsaved but a text of the Mermaid editor: the file as it is now, and the editor over it.)
    if (withFile && (plan.file === null || (plan.show === 'file' && !saved.mermaid))) {
      return { aside: await api.workSetAside(id).catch((): SetAside => ({ kept: 'file' })) };
    }
    const fromFile = plan.show === 'file' && inFile?.ok ? inFile : null;
    // It goes on as the work it was. One that comes with no file though it had one (the file is gone, unreadable,
    // or changed with unsaved work here) is in the app alone from now on: somebody's drawing, whatever was changed
    // in it — never taken away as a draft nobody drew in.
    loadScene(fromFile ?? result, plan.file, { work: { id, touched: saved.touched || (!!link && !plan.file), name: plan.file ? '' : saved.name, mermaid: saved.mermaid } });
    // The file as it is now, not the drawing that was kept: shown as one opened is.
    if (fromFile) showUnseen(fromFile.appState);
    // Work that comes with no file has not been saved to a file of the user's choosing.
    state.dirty = plan.dirty === 'ifAny' ? result.elements.length > 0 : plan.dirty;
    // The file is followed from here on, as when it is opened (liveSync.ts).
    if (plan.file && link) editor.liveArm(link.text);
    editor.afterChange();
    // (In one go with the drawing: nothing is written between the two without that text.)
    if (saved.mermaid) editor.reopenMermaidEditor(saved.mermaid);
    // Told in a bar that stays (noticeBar.ts): the drawing holds more than its file does — or came with no file.
    if (plan.say) editor.showNotice({ kind: 'draft', text: plan.say });
    else if (plan.file && state.dirty) {
      editor.showNotice({
        kind: 'restored', untilChanged: true,
        text: `前回、保存されなかった変更を戻しました${saved.older > 0 ? '（それより前の変更は、下書きの一覧に残しました）' : ''}`,
        actions: [{ id: 'revert', label: '保存済みの中身に戻す', run: revertToSaved }],
      });
    } else if (saved.older > 0) editor.showNotice({ kind: 'draft', text: '前回より前の、保存されなかった変更は、下書きの一覧に残しました' });
    // The folder it lies in may have settings of its own.
    await editor.loadSettings().catch(() => undefined);
    return 'opened';
  }

  /** The bar that says where the changes of `name` (a file opened as it is now) are: a draft, with a button that opens it. */
  function tellAside(name: string, id: string, kept: SetAside) {
    // (Nothing was in them: nothing is kept, nothing said.)
    if (kept.kept === 'none') return;
    if (kept.kept === 'draft') {
      editor.showNotice({
        kind: 'aside',
        text: `${name} は、閉じている間に変わっていました。前回保存されなかった変更は、下書き「${kept.name}」に残しました`,
        actions: [{ id: 'open-draft', label: 'その下書きを開く', run: () => openWork(id) }],
      });
      return;
    }
    // (They could not be made a draft — a full disk: they are still in the list, as that file's.)
    editor.showNotice({
      kind: 'aside',
      text: `${name} は、閉じている間に変わっていました。前回保存されなかった変更は、下書きの一覧に残っています`,
      actions: [{ id: 'open-list', label: '下書きの一覧…', run: () => chooseWork() }],
    });
  }

  /**
   * 保存済みの中身に戻す (the bar's button, ファイル in the menu): the drawing of a file that has unsaved changes
   * goes back to what its file holds. Asked first — by the app itself, which reads the file only on the person's
   * word (main.ts `revert-file`). The changes are given up only once the file's drawing is here: a file that is
   * gone or cannot be read leaves the drawing as it is, changes and all. The file is not written; the work that
   * held the changes is taken away as the file's drawing takes its place (leaveWork) — an app that dies on the
   * way has either the changes still, or the file as it is: never neither.
   */
  async function revertToSaved(): Promise<void> {
    if (!api || editor.action || editor.asking()) return;
    if (editor.editing) editor.finishEditing();
    const file = state.filePath;
    if (!file || !state.dirty) return;
    const of = drawing, edits = state.edits;
    const got = await editor.ask(() => api.revertFile(file));
    if (!got.ok || of !== drawing || state.filePath !== file) return;
    const result = parse(got.text);
    // The file was read after the answer, and that may take a while: what was drawn or typed since is not what the
    // person gave up.
    if (editor.editing && !inHand()) editor.finishEditing();
    if (inHand() || state.edits !== edits || !result.ok) {
      editor.toast(result.ok ? '操作の途中だったので、戻すのをやめました（もう一度選んでください）' : '保存済みの中身に戻せませんでした（変更はそのまま残っています）');
      return;
    }
    loadScene(result, file);
    showUnseen(result.appState);
    editor.liveArm(got.text);
    editor.toast('保存済みの中身に戻しました');
    await editor.loadSettings().catch(() => undefined);
  }

  /** `what`, waited for `ms` at most (it goes on behind that); what it throws is no matter here. */
  async function within(ms: number, what: Promise<unknown>): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([what.catch(() => undefined), new Promise<void>((r) => { timer = setTimeout(r, Math.max(0, ms)); })]);
    clearTimeout(timer);
  }
  /** Counts the askings whether the window may close: one that is asked anew (main.ts) is over for the page too — it asks nothing any more. */
  let closings = 0;
  /**
   * The drawing is written to its work until it is kept as it is (editor.ts `workSafe`), waited for until `until`
   * (performance.now). What is drawn while it is written is written too. False: it is not known to be kept.
   */
  async function keepBy(until: number): Promise<boolean> {
    for (;;) {
      if (editor.workSafe()) return true;
      const of = drawing, edits = state.edits;
      await within(until - performance.now(), editor.flushAutosave());
      if (editor.workSafe()) return true;
      if (performance.now() >= until || (of === drawing && edits === state.edits)) return false;
    }
  }
  /** What the person is in the middle of is ended as it is (not thrown away). */
  function endInHand(): void {
    editor.endAction();
    editor.endNudge();
    editor.cancelTableColors();
    if (editor.editing) editor.finishEditing();
  }
  /**
   * Whether the window may be closed (asked by the app before it closes: main.ts). Closed unasked is only what is
   * known to be kept: a draft the app has as it is now, pictures and all, and a file's drawing with nothing unsaved.
   * A draft that could not be kept (its work gets no name, the disk is full or too slow) and a file's drawing with
   * unsaved changes are asked about: saved — closed once it is written (not when it could not be: a place that
   * cannot be written, a question about writing over answered with no); not saved — the work is taken away, and
   * the window closes; cancelled — it stays. A drawing linked to its file (liveSync.ts: its changes are saved by
   * themselves) is saved so once more first, and asked about only when that left something unsaved.
   * Before the question the changes are in their work as they are now: an app ended while the question is on the
   * screen (by the system, by a crash) leaves them, and the file is opened with them the next time.
   * All that is waited for before the question — a save, that write — is waited for SAVE_WAIT_AT_CLOSE in all: on
   * a disk slower than that the question comes, and the write goes on behind it.
   */
  async function mayClose(n: number, tell?: () => void): Promise<boolean> {
    if (!api) return true;
    // (A question is on the screen already: that one is answered first.)
    if (editor.asking()) return false;
    endInHand();
    // (A new drawing's first save waits for the name, and its dialog is about to come: as while that dialog is there, the window stays.)
    if (unnamed) return false;
    // (Asked again — 終了 asks its windows until none has a question: the person chose not to save, and the drawing is as it was then.)
    if (editor.droppedStill()) return true;
    const until = performance.now() + SAVE_WAIT_AT_CLOSE;
    const nothingUnsaved = (): boolean => (state.filePath ? !state.dirty : editor.workSafe());
    if (nothingUnsaved()) return true;
    // (The app is told: another × meanwhile does not close the window before the answer, or the question.)
    tell?.();
    if (state.filePath) {
      if (state.live?.linked && state.live.autosave) void saveFile(false, true).catch(() => false);
      // A save that is being written is waited for — as long as a closing window waits for one, no longer —, and
      // only what it leaves unsaved is asked about.
      const save = waiting?.done ?? writing;
      if (save) await within(until - performance.now(), save);
      // (Asked something else, or saved, meanwhile.)
      if (n !== closings || editor.asking()) return false;
      if (nothingUnsaved()) return true;
    }
    await keepBy(until);
    // (Nor does a text of the Mermaid editor given up just now come back.)
    await within(until - performance.now(), editor.mermaidDraftGone());
    // (Asked something else, saved, or another drawing meanwhile.)
    if (n !== closings || editor.asking()) return false;
    return nothingUnsaved() || askUnsaved(n);
  }
  /**
   * `mayClose` as the system ends the session: only what is not known to be kept is asked about. A question or a
   * window that is on the screen already keeps nothing from being kept; what could not be kept waits behind it (false).
   */
  async function mayEnd(n: number): Promise<boolean> {
    if (!api) return true;
    endInHand();
    editor.keepMermaidText();
    if (await keepBy(performance.now() + SAVE_WAIT_AT_CLOSE)) return true;
    return n === closings && !editor.asking() && askUnsaved(n);
  }
  /** The person is asked about what is unsaved as the window closes: true — it may (saved, or given up). */
  async function askUnsaved(n: number): Promise<boolean> {
    if (!api) return true;
    const of = drawing;
    // (Said with it whether the changes are known to be kept: only then does the end of the session go unasked.)
    const choice = await editor.ask(() => api.confirmDiscard(state.filePath ? 'changes' : 'drawing', editor.workUpToDate()));
    // (Another drawing came into the window while the question was there: this answer is not about it.)
    if (choice === 'cancel' || of !== drawing) return false;
    if (choice === 'save') {
      const saved = await saveFile(false);
      if (of === drawing && state.filePath && !state.dirty) return true;
      // (Written, and drawn on meanwhile: the window stays, and the person is told why.)
      if (saved && of === drawing && n === closings) editor.toast(NOT_CLOSED);
      return false;
    }
    // (Given up from this moment on; a disk that does not answer does not keep the window.)
    await within(SAVE_WAIT_AT_CLOSE, editor.dropWork());
    return true;
  }
  /**
   * The window said it may close, and stays after all (終了 asked every window, and another one's person said
   * "cancel"). Changes the person chose not to save are in the drawing still: they are kept by the app again, as
   * before the question.
   */
  function closeKept(): void {
    editor.keepDropped();
    editor.resumeMermaidEditor();
    editor.settingsKept();
  }

  /**
   * The list of drafts (worksWindow.ts) is shown, and what the person chooses there is done: a work is opened, a
   * new drawing begun, or a file asked for. Closed without a choice: the drawing stays — at the start, where
   * there is none yet, a new drawing is begun (`atStart`).
   */
  async function chooseWork(atStart = false): Promise<void> {
    if (!api || editor.action) return;
    if (editor.editing) editor.finishEditing();
    // (The drawing that is open is in the list as it is now.)
    if (!atStart) await editor.flushAutosave();
    for (let words = ''; ;) {
      const chosen = await editor.pickWork(atStart, words);
      words = '';
      if (chosen === null) return;
      if (chosen.kind === 'new') return newFile();
      if (chosen.kind === 'open') {
        const before = drawing;
        await openFile();
        // (The dialog closed with nothing opened, at the start: the list is there again.)
        if (atStart && drawing === before) continue;
        return;
      }
      if (chosen.kind === 'recent') {
        const before = drawing;
        const came = await openRecent(chosen.file, (said) => { words = said; });
        // (Gone, and off the list: the list is there again without it, and says so — unless something else came meanwhile.)
        if ((came === 'gone' || (came === 'no' && atStart)) && drawing === before && !editor.worksShown()) continue;
        if (words) editor.toast(words);
        return;
      }
      if (await openWork(chosen.id) === 'opened') return;
      // Not opened (it cannot be read, or the person kept their drawing): at the start the list is there again.
      if (!atStart) return;
    }
  }

  /** The drawings asked for from outside, one after another (each may wait for the person's answer). */
  let asked: Promise<void> = Promise.resolve();
  /**
   * A drawing konai-draw was started with from outside (`konai-draw <file>`: another app's — konai-note's —
   * way to show a drawing; docs/architecture.md §5.31). The drawing that is open already stays as it is, with
   * what is unsaved in it: nothing is read. Another is opened as 開く opens one — unsaved work is asked about first.
   * (A drawing handed to the app gets a window of its own: this window is new, and has nothing to ask about.)
   * The app is told once this one is dealt with (opened, or not).
   */
  function openAsked(file: string): Promise<void> {
    const run = asked.then(async () => {
      if (!api) return;
      const { askedIsOpen, openAsked: read, askedDone } = api;
      try {
        // What the person is in the middle of is ended as it is when the window is closed (not thrown away).
        editor.endAction();
        editor.endNudge();
        editor.cancelTableColors();
        if (editor.editing) editor.finishEditing();
        if (state.filePath && await askedIsOpen(file, state.filePath)) return;
        await openPicked(() => read(file));
      } finally {
        askedDone(file);
      }
    });
    asked = run.catch(() => undefined);
    return run;
  }

  /** The person is at work on something: a save by itself is left for later (liveSync.ts comes back to it). */
  const atWork = (): boolean => !!editor.action || !!editor.editing || !!state.live?.waiting || heldBy() !== null;

  function saveFile(saveAs: boolean, byItself = false): Promise<boolean> {
    if (!api) return Promise.resolve(false);
    if (unnamed) return unnamed;
    // 名前を付けて保存 waits for nothing: a file that cannot be written just now (a network gone away) must not
    // keep the drawing from being saved elsewhere.
    if (saveAs || !(writing || naming)) return beginSave(saveAs, byItself);
    if (waiting) {
      waiting.byItself &&= byItself;
      return waiting.done;
    }
    let settle: (saved: boolean | Promise<boolean>) => void = () => undefined;
    const done = new Promise<boolean>((resolve) => { settle = resolve; });
    waiting = { byItself, done, settle };
    return done;
  }

  function beginSave(saveAs: boolean, byItself: boolean): Promise<boolean> {
    const asks = saveAs || !state.filePath;
    const nameless = !state.filePath && !editor.workName();
    const run: Promise<boolean> = writeDrawing(saveAs, byItself, asks, nameless).finally(() => {
      if (writing === run) writing = null;
      if (naming === run) naming = null;
      if (unnamed === run) unnamed = null;
      nextSave();
    });
    if (asks) naming = run;
    else writing = run;
    if (nameless) unnamed = run;
    return run;
  }

  /** The save that waited begins, when nothing is in its way any more — and there is something left to write. */
  function nextSave() {
    if (!waiting || writing || naming) return;
    const next = waiting;
    waiting = null;
    // (No file: the dialog it waited for was cancelled. It is not asked a second time.)
    next.settle(!state.filePath ? false : !state.dirty ? true : beginSave(false, next.byItself));
  }

  async function writeDrawing(saveAs: boolean, byItself: boolean, asks: boolean, nameless: boolean): Promise<boolean> {
    if (!api) return false;
    const of = drawing, nth = ++begun;
    if (byItself && atWork()) return false;
    // What failed before, the drawing still as it was: not again once it was told, and not before a while has passed.
    if (byItself && failed && failed.edits === state.edits && (failed.told || performance.now() - failed.at < TRY_AGAIN_AFTER[quietFailures - 1])) return false;
    if (editor.editing) editor.finishEditing();
    // What the file holds that was not seen yet is taken in first: saving never writes over a change made outside.
    if (!saveAs) await editor.liveSettle();
    if (of !== drawing || (byItself && atWork())) return false;
    // A new drawing's name comes a moment after the drawing: it is what the dialog offers, so it is waited for.
    // What is saved is the drawing as it is after that — unless another one is in the window by then.
    if (nameless) {
      await editor.workNamed(NAME_WAIT);
      if (of !== drawing) return false;
      unnamed = null;
      if (editor.editing) editor.finishEditing();
    }
    const text = editor.sceneText(), edits = state.edits, count = editor.changeCount();
    // (A save by itself is tried again when it fails: its first failures are not told.)
    const quiet = byItself && !asks && quietFailures < TRY_AGAIN_AFTER.length;
    // (A draft's name is what the dialog offers: 無題 2.konai.)
    const work = editor.workId();
    const path = await api.saveFile(text, saveAs ? null : state.filePath, quiet, state.filePath, state.filePath ? null : editor.workName(), work ? { id: work, edits: count, mermaid: editor.mermaidDraft() !== null } : null);
    // The drawing was replaced meanwhile, or saved elsewhere by a save begun after this one: what is open is another's.
    if (of !== drawing || nth < answered) {
      // (Written under a new name, and not this window's drawing after all: the file is not held for it any longer.)
      if (path && saveAs) { editor.updateTitle(); api.takeDone(); }
      return false;
    }
    if (!path) {
      if (!asks) {
        if (quiet) quietFailures++;
        failed = { edits, at: performance.now(), told: !quiet };
      }
      return false;
    }
    answered = nth;
    failed = null;
    quietFailures = 0;
    const moved = path !== state.filePath;
    // (A save to the file before is not waited for any more.)
    if (moved) writing = null;
    state.filePath = path;
    // What was changed while the file was written is not in it.
    state.dirty = state.edits !== edits;
    editor.liveArm(text, !moved);
    editor.updateTitle();
    // The autosave says which file the drawing is saved to: said anew at once (an app that is gone a moment
    // after saving must find its drawing saved, in the file just named), not when the timer runs out.
    // (Waited for a while only: the file is written, whatever the app's own folder does.)
    await within(SAVE_WAIT_AT_CLOSE, editor.flushAutosave());
    if (moved) await editor.loadSettings().catch(() => undefined);
    return true;
  }

  async function savesOver() {
    while (writing) await writing.catch(() => false);
  }

  /** The box round the elements as drawn, their labels and arrowheads too (see core/navigation.ts). */
  const exportBounds = (elements: readonly DrawElement[]): Box | null => sceneBounds(elements, editor.measure);

  /**
   * A PNG data URL of `elements` (drawn in the order given): `box` (by default the box round them) with
   * 10px padding, at twice the size (less when that would pass 8000px), on the canvas background.
   * Null when there is nothing.
   */
  async function renderPng(elements: readonly DrawElement[], box: Box | null = exportBounds(elements), maxSide = 8000, ids: { margin: number; region: Box | null } | null = null, paper: string = state.background, look: { padding: number; scale: number } | null = null, store: Pictures = { images, mermaids }): Promise<string | null> {
    if (!box || !elements.length) return null;
    // The room round the drawing and the pixels to a px: the usual ones, or those an export names.
    const pad = look?.padding ?? EXPORT_PADDING;
    const width = box.width + pad * 2, height = box.height + pad * 2;
    // Keep the bitmap within what a canvas can hold (or the size asked for).
    const scale = look ? look.scale : Math.min(2, Math.min(8000, maxSide) / Math.max(width, height));
    const out = document.createElement('canvas');
    // Id tags (for an agent's render) get room round the picture, in its own pixels, so none is cut at an edge.
    const margin = ids?.margin ?? 0;
    out.width = Math.max(1, Math.ceil(width * scale)) + 2 * margin;
    out.height = Math.max(1, Math.ceil(height * scale)) + 2 * margin;
    const octx = context2d(out);
    const orc = rough.canvas(out);
    // A picture with no ground keeps its pixels clear.
    if (paper !== 'transparent') {
      octx.fillStyle = paper;
      octx.fillRect(0, 0, out.width, out.height);
    }
    octx.setTransform(scale, 0, 0, scale, (pad - box.x) * scale + margin, (pad - box.y) * scale + margin);
    // Pictures of a file that was just opened may still be loading.
    await editor.loadTextFonts(elements, store.mermaids);
    await store.images.whenLoaded(elements.filter((el) => el.type === 'image').map((el) => el.fileId));
    for (const el of elements) drawElement(octx, orc, el, store.images, false, false, paper, undefined, store.mermaids);
    drawJoints(octx, elements);
    if (ids) {
      // Over the finished picture, in its pixels: a tag at every element (of the region, when there is one).
      const tagged = taggedElements(elements, ids.region);
      lastIdTags = placeTags(tagged, tagTexts(elements), { origin: [box.x - pad - margin / scale, box.y - pad - margin / scale], scale, width: out.width, height: out.height },
        (t) => measureIdTag(octx, t, tagSize(scale)), elements.flatMap((el) => labelBoxes(el, editor.measure)), tagSize(scale));
      drawIdTags(octx, lastIdTags);
    }
    return out.toDataURL('image/png');
  }

  /**
   * `elements` as an SVG: drawn as the PNG is, on a context that writes down what is drawn (core/svgContext.ts),
   * at one unit a px with `pad` round `box`, on `paper`. Words stay words (in the fonts' names, their widths
   * held), pictures go in whole. Null when there is nothing; never asked for a drawing with a blur in it (a blur
   * reads the pixels under it: there are none).
   */
  async function renderSvg(elements: readonly DrawElement[], box: Box | null = exportBounds(elements), paper: string = state.background, pad: number = EXPORT_PADDING): Promise<{ svg: string; width: number; height: number } | null> {
    if (!box || !elements.length) return null;
    const width = Math.ceil(box.width + pad * 2), height = Math.ceil(box.height + pad * 2);
    await editor.loadTextFonts(elements);
    await images.whenLoaded(elements.filter((el) => el.type === 'image').map((el) => el.fileId));
    // Words are measured on a real canvas: their width, and where their writing line lies for the baseline asked.
    const ruler = context2d(document.createElement('canvas'));
    const sctx = createSvgContext((text, font, baseline) => {
      ruler.font = font;
      ruler.textBaseline = 'alphabetic';
      const plain = ruler.measureText(text);
      ruler.textBaseline = baseline as CanvasTextBaseline;
      return { width: plain.width, drop: plain.actualBoundingBoxAscent - ruler.measureText(text).actualBoundingBoxAscent };
    });
    // The drawing code is handed the recorder where it expects a canvas's context (it has what that code calls).
    const octx = sctx as unknown as CanvasRenderingContext2D;
    const orc = rough.canvas({ getContext: () => octx } as unknown as HTMLCanvasElement);
    if (paper !== 'transparent') {
      octx.fillStyle = paper;
      octx.fillRect(0, 0, width, height);
    }
    octx.setTransform(1, 0, 0, 1, pad - box.x, pad - box.y);
    for (const el of elements) drawElement(octx, orc, el, images, false, false, paper, undefined, mermaids);
    drawJoints(octx, elements);
    return { svg: sctx.svg(width, height), width, height };
  }
  const NO_SVG_BLUR = 'ぼかしのある図は SVG にできません（PNG で書き出してください）';

  async function exportSvg() {
    if (!api) return;
    if (editor.editing) editor.finishEditing();
    if (state.elements.some((el) => el.type === 'blur')) {
      editor.toast(NO_SVG_BLUR);
      return;
    }
    const made = await renderSvg(state.elements);
    if (!made) {
      editor.toast('書き出す絵がありません');
      return;
    }
    if (await api.exportSvg(made.svg, state.filePath)) editor.toast('SVG を書き出しました（文字は、開く側にあるフォントで出ます）');
  }

  /**
   * The text of a drawing for its picture to carry (so that konai-draw can open the picture and change it): what
   * is drawn, on the drawing's paper and in its theme, with the kinds that lie whole in it. Null for a
   * drawing with a blur in it: what the blur hides would go with the picture.
   */
  function carried(drawn: readonly DrawElement[], whole: boolean): string | null {
    if (state.elements.some((el) => el.type === 'blur')) return null;
    const kinds = whole ? state.kinds : kindsWithin(drawn, state.elements, state.kinds);
    return serialize(drawn.filter((el) => el.type !== 'blur'), { viewBackgroundColor: state.background, ...(state.theme ? { theme: state.theme } : {}), ...(kinds.length ? { kinds } : {}) }, images.files());
  }
  const NOT_CARRIED = 'ぼかしがあるので、この PNG には図を入れていません（画像としては使えます）';
  const NOTHING_TO_EXPORT = '書き出す絵がありません';
  const SELECTION_GONE = '選んだものが無くなったので、書き出しませんでした';
  /** Whether a drawing is too long to go into a picture (the app would not write it: main.ts `export-png`); said then. */
  function tooLongToCarry(text: string | null): boolean {
    if (text === null || text.length <= MAX_CARRIED) return false;
    editor.toast('図が大きすぎて、PNG に入れられません（「画像のみ」なら書き出せます）');
    return true;
  }
  /**
   * What the PNG is to hold, asked before the picture is drawn and its file asked for (pngWindow.ts); null: given
   * up. The drawing may be changed from outside meanwhile (liveSync.ts): what goes in is taken after the answer,
   * and `carried` has the last word — a blur that came while the window was open keeps the drawing out too.
   */
  async function askHolds(part: boolean): Promise<PngHolds | null> {
    // (Another window that waits for an answer is answered first: two would lie over each other.)
    if (modalWindowOpen() || tableWindowOpen()) {
      editor.toast('開いている窓を閉じてから、もう一度選んでください');
      return null;
    }
    const isBlur = (el: DrawElement): boolean => el.type === 'blur';
    return editor.pickPngHolds(part, !state.elements.some(isBlur) ? 'none' : part && !editor.selected().some(isBlur) ? 'unchosen' : 'there');
  }

  async function exportPng() {
    if (!api) return;
    endInHand();
    if (!exportBounds(state.elements)) {
      editor.toast(NOTHING_TO_EXPORT);
      return;
    }
    const holds = await askHolds(false);
    if (!holds) return;
    // (Before the picture is drawn, which waits for fonts and pictures: what it carries is what it shows.)
    const text = holds === 'drawing' ? carried(state.elements, true) : null;
    if (tooLongToCarry(text)) return;
    const png = await renderPng(state.elements);
    if (!png) {
      editor.toast(NOTHING_TO_EXPORT);
      return;
    }
    if (await api.exportPng(png, undefined, text, state.filePath) && holds === 'drawing' && text === null) editor.toast(NOT_CARRIED);
  }

  /**
   * The selected elements, in the drawing's order, with the blurs over them (so nothing hidden on screen
   * shows in the PNG); the picture is the selection's box only. Null when nothing is selected.
   */
  async function selectionPng(): Promise<string | null> {
    if (editor.editing) editor.finishEditing();
    const box = exportBounds(editor.selected());
    if (!box) return null;
    // Everything in the picture, padding included, so a blur there is never left out.
    const drawn: Box = { x: box.x - EXPORT_PADDING, y: box.y - EXPORT_PADDING, width: box.width + EXPORT_PADDING * 2, height: box.height + EXPORT_PADDING * 2 };
    return renderPng(withBlursOver(state.elements, state.selectedIds, drawn), box);
  }

  async function copySelectionPng() {
    if (!api) return;
    let copied = false;
    try {
      const png = await selectionPng();
      if (!png) return;
      copied = await api.copyPng(png);
    } catch {
      // Reported below, like a refusal.
    }
    editor.toast(copied ? 'PNG をコピーしました' : 'PNG をコピーできませんでした');
  }

  async function saveSelectionPng() {
    if (!api) return;
    endInHand();
    if (!exportBounds(editor.selected())) return;
    const holds = await askHolds(true);
    if (!holds) return;
    // (Taken out of the drawing from outside while it was asked.)
    if (!exportBounds(editor.selected())) {
      editor.toast(SELECTION_GONE);
      return;
    }
    // The picture carries what was selected (not the blurs drawn over it), as it is when the picture is begun.
    const text = holds === 'drawing' ? carried(editor.selected(), false) : null;
    if (tooLongToCarry(text)) return;
    const png = await selectionPng();
    if (!png) return;
    if (await api.exportPng(png, SELECTION_FILE_NAME, text, state.filePath) && holds === 'drawing' && text === null) editor.toast(NOT_CARRIED);
  }

  editor.loadScene = loadScene;
  editor.showUnseen = showUnseen;
  editor.newFile = newFile;
  editor.freshDrawing = freshDrawing;
  editor.openWork = async (id) => (await openWork(id)) === 'opened';
  // The text being written in the Mermaid editor first (asked about once, by itself), then the file's changes. The
  // person who stays after all finds the editor as it was.
  editor.mayClose = async (tell, atEnd = false) => {
    if (!api) return true;
    const n = ++closings;
    if (atEnd) return mayEnd(n);
    if (editor.asking() || !(await editor.leaveMermaidEditor())) return false;
    // (Asked anew meanwhile: that asking has the word.)
    if (n !== closings) return false;
    // (And what is written in 設定 and not saved.)
    const may = await editor.leaveSettings() && n === closings && await mayClose(n, tell);
    if (!may && n === closings) {
      editor.resumeMermaidEditor();
      editor.settingsKept();
    }
    return may;
  };
  editor.closeKept = closeKept;
  editor.revertToSaved = revertToSaved;
  editor.chooseWork = chooseWork;
  editor.openFile = openFile;
  editor.openRecent = (file) => openRecent(file);
  editor.openAsked = openAsked;
  editor.saveFile = saveFile;
  editor.savesOver = savesOver;
  editor.exportPng = exportPng;
  editor.exportSvg = exportSvg;
  editor.renderDrawing = async (text, region, maxSide, showIds = false) => {
    const r = parse(text);
    if (!r.ok) return null;
    loadScene(r, null);
    // Boxes of texts written elsewhere (estimated widths) are measured again in their fonts first, as on opening.
    await editor.refitText(state.elements);
    lastIdTags = [];
    // With ids, a whole drawing's picture gets a margin for the tags; a region keeps exactly its size.
    return renderPng(state.elements, region ?? exportBounds(state.elements), maxSide, showIds ? { margin: region ? 0 : TAG_MARGIN, region } : null);
  };
  editor.idTags = () => lastIdTags;
  // A drawing's text as a picture to hand on (the MCP server's export): the whole of it or the part named, at the
  // scale, with the room and on the ground the options say. No tags. With the text of what was drawn, for the
  // picture to carry.
  editor.exportDrawing = async (text, raw) => {
    const r = parse(text);
    if (!r.ok) return { error: 'the file is not a drawing' };
    const opts = readExportOptions(raw);
    if (typeof opts === 'string') return { error: opts };
    loadScene(r, null);
    await editor.refitText(state.elements);
    let drawn: readonly DrawElement[] = state.elements;
    if (opts.only) {
      const part = exportPart(state.elements, opts.only);
      if (typeof part === 'string') return { error: part };
      const box = exportBounds(part);
      // The blurs over the part go with it, so that nothing hidden on screen shows in the picture.
      drawn = box ? withBlursOver(state.elements, new Set(part.map((el) => el.id)), { x: box.x - opts.padding, y: box.y - opts.padding, width: box.width + opts.padding * 2, height: box.height + opts.padding * 2 }) : part;
    }
    const box = exportBounds(drawn);
    if (!box || !drawn.length) return { error: 'the drawing is empty: draw it first' };
    if (opts.format === 'svg') {
      // (The whole drawing's blurs: one outside the part hides nothing of it, and is not drawn.)
      if (drawn.some((el) => el.type === 'blur')) return { error: 'a drawing with a blur cannot be an SVG (a blur is made of pixels): export a .png' };
      const made = await renderSvg(drawn, box, opts.background ?? state.background, opts.padding);
      return made ? { ...made, elements: drawn.length } : { error: 'the picture could not be drawn' };
    }
    const scale = exportScale(box, opts.scale, opts.padding);
    const png = await renderPng(drawn, box, EXPORT_MAX_SIDE, null, opts.background ?? state.background, { padding: opts.padding, scale });
    if (!png) return { error: 'the picture could not be drawn' };
    const blurred = state.elements.some((el) => el.type === 'blur');
    return {
      png, scale, lowered: scale < opts.scale, elements: drawn.length,
      drawing: opts.embed ? carried(drawn, !opts.only) : null,
      ...(opts.embed && blurred ? { notCarried: 'blur' } : {}),
    };
  };
  // A small picture of elements that are not the drawing's (a template's), on their own paper.
  // (`files`: the pictures of a drawing that is not the open one — a draft's, for its card: drawn from a store of
  // their own, which is gone with the picture. They never come into the open drawing's.)
  editor.pictureOf = (elements, paper, maxSide, files) => {
    if (!files) return renderPng(elements, exportBounds(elements), maxSide, null, paper);
    const store = createImageStore(() => undefined);
    store.replaceAll(files);
    return renderPng(elements, exportBounds(elements), maxSide, null, paper, null, { images: store, mermaids: createMermaidStore(() => undefined) });
  };
  // A drawing's text opened as a new drawing with no file (a template opened to be changed).
  editor.openText = async (text, memo) => {
    if (editor.action) return false;
    const result = parse(text);
    if (!result.ok || !(await okToReplace(WORK_NOT_OPENED))) return false;
    // (A drawing made from the template, not that template's file.)
    const { template: _template, ...look } = result.appState;
    loadScene({ ...result, appState: { ...look, templateMemo: memo } }, null);
    await editor.loadSettings().catch(() => undefined);
    return true;
  };
  editor.copySelectionPng = copySelectionPng;
  editor.saveSelectionPng = saveSelectionPng;
}
