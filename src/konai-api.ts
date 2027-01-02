// What the preload script gives the page as `window.konai`. Types only, no code; shared by the page and the preload.
import type { EffectKind, ElementStyle, FileEntry } from './core/types.ts';
import type { WindowPositions } from './core/windows.ts';
import type { NewWork, OpenedWork, SetAside, WorkInfo, WorkState, WorksAtStart } from './core/works.ts';
import type { RecentShown } from './core/recent.ts';
import type { NoteStyle } from './core/wrap.ts';
import type { BlurStyle } from './core/blur.ts';
import type { BlockArrowStyle } from './core/blockArrow.ts';
import type { FreeshapeStyle } from './core/freeshapeForm.ts';
import type { PenStyle } from './core/pen.ts';
import type { BraceStyle } from './core/brace.ts';
import type { LineStyle } from './core/route.ts';
import type { PaletteMode } from './core/palette.ts';
import type { HighlightStyle } from './core/highlight.ts';
import type { FillToolStyle } from './core/fill.ts';
import type { ShapeTool } from './core/tools.ts';
import type { ItemChange, LibraryImage, LibraryItemMeta, LibraryMime } from './core/library.ts';
import type { Settings } from './core/settings.ts';
import type { TryFailure } from './core/aiConnect.ts';
import type { TemplateSource } from './core/templates.ts';
import type { ScratchpadCard, ScratchpadFailure } from './core/scratchpadList.ts';
import type { LivePrefs } from './core/liveSync.ts';
import type { ChatNote } from './core/chat.ts';

/** A drawing file the user picked. */
export interface OpenedFile {
  /** The file opened; null for a drawing taken out of a picture that carried it (`from`: that picture's name). */
  path: string | null;
  text: string;
  from?: string;
}

/** One picture file the user picked. */
export interface PickedImage {
  name: string;
  mimeType: string;
  bytes: Uint8Array<ArrayBuffer>;
}

/** The pictures the user picked, and the names of those too large to take in. */
export interface PickedImages {
  items: PickedImage[];
  tooLarge: string[];
}

/** 保存済みの中身に戻す: the file's content, once the person said so and it could be read as a drawing; else not. */
/** A file of 最近使ったファイル that was chosen: this window has it open; another one has (it came to the front); it is there, to be opened; it is gone (and off the list); its place does not answer. */
export type RecentLook = 'here' | 'elsewhere' | 'there' | 'gone' | 'silent';
export type RevertedFile = { ok: true; text: string } | { ok: false };

/** What to do with unsaved work. */
export type DiscardChoice = 'save' | 'discard' | 'cancel';

/** The page's own clipboard events the main process can raise. */
export type EditCommand = 'copy' | 'cut' | 'paste';

/** The preferences the page saves. */
export interface SavedPrefs {
  currentStyle: ElementStyle;
  currentFont: string;
  /** The default became konai-font and the next fonts were set to it once (see introducesKonaiFont). */
  konaiFont: boolean;
  /** The next note's style (see EditorState.currentNoteStyle). */
  currentNoteStyle: NoteStyle;
  /** The next blur's way and strength (see EditorState.currentBlurStyle). */
  currentBlurStyle: BlurStyle;
  /** The next block arrow's direction (see EditorState.currentBlockArrowStyle). */
  currentBlockArrowStyle: BlockArrowStyle;
  /** The next highlight's colour, width and opacity (see EditorState.currentHighlightStyle). */
  currentHighlightStyle: HighlightStyle;
  /** The next freeshape's form (see EditorState.currentFreeshapeStyle). */
  currentFreeshapeStyle: FreeshapeStyle;
  /** The next pen stroke's なめらか (see EditorState.currentPenStyle). */
  currentPenStyle: PenStyle;
  /** The next brace's direction (see EditorState.currentBraceStyle). */
  currentBraceStyle: BraceStyle;
  /** The next line's and arrow's route, corners and arrowhead size (see EditorState.currentLineStyle). */
  currentLineStyle: LineStyle;
  /** The next fill's colour and tolerance (see EditorState.currentFillStyle). */
  currentFillStyle: FillToolStyle;
  /** The tool lock (see EditorState.toolLocked). */
  toolLocked: boolean;
  /** How a change to the open file is shown: motion, appearing in turn, following (see EditorState.livePrefs). */
  live: LivePrefs;
  /** The shape the shapes button shows (see EditorState.lastShape). */
  lastShape: ShapeTool;
  /** The asset library drawer is open (see EditorState.libraryOpen). */
  libraryOpen: boolean;
  /** The colour palette is open, and how it colours (see EditorState.paletteOpen, paletteMode). */
  paletteOpen: boolean;
  paletteMode: PaletteMode;
  /** The drawer's card size (see EditorState.libraryCardSize). */
  libraryCardSize: number;
  /** The colour picker's recent colours (see EditorState.recentColors). */
  recentColors: string[];
  /** The 効果線 window is open, and the kind the effect tool places (see EditorState.effectsOpen). */
  effectsOpen: boolean;
  currentEffectKind: EffectKind;
  /** Where the floating windows were moved to (see EditorState.windowPositions). */
  windowPositions: WindowPositions;
  /** The 配置 section's fixed spacing: its gap (px) and direction. */
  layoutGap: number;
  layoutDirection: 'horizontal' | 'vertical';
  /** The small map is open (see EditorState.minimapOpen). */
  minimapOpen: boolean;
  /** The chat drawer is open (see EditorState.chatOpen). */
  chatOpen: boolean;
  /** The scratchpad's list is shown in the library drawer (see EditorState.scratchpadOpen). */
  scratchpadOpen: boolean;
}

/**
 * What became of a request to the chat: sent; or not — Claude Code is not on this computer, the drawing has no
 * file yet (the agent works on the file), an answer is still coming, or it could not be handed on.
 */
export type ChatSent = { ok: true } | { ok: false; error: 'no-claude' | 'not-saved' | 'busy' | 'failed' };

/**
 * Why the asset library refused a request: no root chosen yet; a malformed argument (including '..', an absolute
 * path or a name with separators); a path that resolves outside the root (a symlink); a missing or unreadable file;
 * a file over 20 MB, or a picture too large for a thumbnail (a GIF, WebP or SVG file over 2 MB; a PNG or JPEG whose
 * header claims more than 16384 pixels on a side or 100 million in all); a konai-library.json that cannot be parsed
 * (it is not overwritten); a write that failed; a search stopped because a newer one came (the page drops it).
 */
export type LibraryError = 'no-root' | 'invalid' | 'outside-root' | 'not-found' | 'too-large' | 'broken-meta' | 'failed' | 'superseded';
export interface LibraryFailure {
  ok: false;
  error: LibraryError;
}

/** The settings as the app reads them: the user's file, and the file of the folder the open drawing lies in (it goes over the user's). */
export interface SettingsLoaded {
  user: Settings;
  /** Why the user's file could not be read (it is then taken as empty, and not written over). */
  userError: string | null;
  project: { file: string; settings: Settings } | null;
  projectError: string | null;
}
export interface SettingsFailure {
  ok: false;
  error: string;
}
/**
 * How an AI starts this konai-draw. 'portable': the Windows portable one, which is not to be started so. 'gone': the AppImage was moved or taken away while it is open. `entry`, for an
 * AppImage: 'held' — `command` is the entry that leads to the AppImage in use; 'taken', 'failed' — something else has
 * its name, or it could not be written: `command` is the AppImage itself, and a newer one is to be registered anew.
 */
export type AiPlace = { state: 'portable' } | { state: 'gone' } | { state: 'ready'; platform: string; command: string; args: string[]; entry: 'held' | 'taken' | 'failed' | null };
/** What a try came to; `detail`: what the program or the system said, for who is asked for help. */
export type AiTried = { ok: true; tools: number } | { ok: false; why: TryFailure; detail: string };

/** A settings file picked to take in: its name and what it holds (to be checked by core/settingsExchange.ts). */
export interface ImportedSettings {
  ok: true;
  name: string;
  raw: Record<string, unknown>;
}

/** A registered asset library: its id (what icon ids start with), the name it is shown under, and its folder. */
export interface LibraryInfo {
  id: string;
  name: string;
  path: string;
  /** One the settings of the open drawing's folder name: looked in like the others, never changed from the app. */
  folder?: true;
}

/** A subfolder of the library. `path` is relative to the root, with '/'. */
export interface LibraryFolder {
  name: string;
  path: string;
}

/**
 * One folder of the library: its subfolders and images, by name. `metaError` says why its konai-library.json was not
 * read. `truncated` is true when the folder holds more than are listed (at most 5000 images and 2000 folders).
 */
export interface LibraryListing {
  ok: true;
  path: string;
  folders: LibraryFolder[];
  images: LibraryImage[];
  metaError: string | null;
  truncated: boolean;
}

/**
 * Images anywhere under the root that match, whether the walk stopped at its limit (6 folders deep, 2000 folders,
 * 5000 images), and the folders whose konai-library.json could not be read.
 */
export interface LibrarySearchResult {
  ok: true;
  images: LibraryImage[];
  truncated: boolean;
  metaErrors: string[];
}

/** The tags used anywhere under the root (within the same limits as a search), and whether the walk stopped at its limit. */
export interface LibraryTags {
  ok: true;
  tags: string[];
  truncated: boolean;
}

/** A small picture to show: PNG and JPEG shrunk to 256px on the long side; other types are the file itself. `cached` is true when it came from the cache. */
export interface LibraryThumbnail {
  ok: true;
  dataUrl: string;
  mimeType: LibraryMime;
  cached: boolean;
}

/** An image's file, to place on the canvas. */
export interface LibraryFile {
  ok: true;
  name: string;
  mimeType: LibraryMime;
  bytes: Uint8Array<ArrayBuffer>;
}

export interface KonaiApi {
  /** Resolves to null when nothing was opened. */
  openFile(): Promise<OpenedFile | null>;
  /** 最近使ったファイル, the newest first (the files themselves are not looked at). */
  recentList(): Promise<RecentShown[]>;
  /** One of them is chosen: may it be opened here? See RecentLook. */
  recentLook(file: string): Promise<RecentLook>;
  /** One of them, read: as openFile's. */
  recentOpen(file: string): Promise<OpenedFile | null>;
  /** Pick pictures. Resolves to null when nothing was picked. */
  openImages(): Promise<PickedImages | null>;
  /**
   * Save to `path` when it is one the user chose before, else ask. Resolves to the path written, or null.
   * `quiet`: when the file cannot be written, no window says so (a save by itself that is tried again).
   * `of`: the file the drawing is saved to (null: none) — when the save asks, the dialog starts in its folder,
   * offering its name. `name`: with no file, the draft's name — what the dialog offers (`無題 2.konai`; none: 無題.konai).
   * `work`: the drawing's work, its count of changes as it is saved and whether a text is being written in the Mermaid editor (the work notes the save: main/worksIpc.ts `saving`).
   */
  saveFile(text: string, path?: string | null, quiet?: boolean, of?: string | null, name?: string | null, work?: { id: string; edits: number; mermaid: boolean } | null): Promise<string | null>;
  /**
   * Ask where to save the PNG. Resolves to the path written, or null. `of`: the file the drawing is saved to
   * (null: none) — the dialog starts in its folder, offering `name`, else the drawing's name (with no file: 無題.png).
   * `drawing`: the text of what the picture shows, to go into the file with it (see main/pngExport.ts); null: none.
   */
  exportPng(dataUrl: string, name?: string, drawing?: string | null, of?: string | null): Promise<string | null>;
  /** An SVG konai-draw made, written where the user says: the path, or null. `of`: as exportPng's. */
  exportSvg(svg: string, of?: string | null): Promise<string | null>;
  /** Put the PNG on the system clipboard. Resolves to false when it could not. */
  copyPng(dataUrl: string): Promise<boolean>;
  /** Put a short text on the system clipboard. Resolves to false when it could not. */
  copyText(text: string): Promise<boolean>;
  /**
   * The works: the drawings the app keeps by itself, one folder each (core/works.ts, main/works.ts). Every call
   * names the work by its id; a window writes only to a work it holds (one it read or made, until it lets it go).
   * A start: the works there are to choose from, and whether this start was given a drawing. Called once, at the
   * start: the autosave of an older konai-draw is taken in first, and what nobody will look for is tidied away.
   */
  worksStart(): Promise<WorksAtStart>;
  /** Work `id` for this window to show — it holds it from here on: its drawing, and its file as it is now. Null: no such work, or another window has it or its file open (that window comes to the front). */
  workRead(id: string): Promise<OpenedWork | null>;
  /** Work `id` is open in another window: that window comes to the front. False: it is open in none (or in this one). */
  workFront(id: string): Promise<boolean>;
  /** A new work for this window (it holds it from here on): its id, and — `draft`: the drawing has no file — its name (`name`: one to bear, when it can; else 無題 N). Nothing is written until the first workWrite. */
  workNew(said?: { draft?: boolean; name?: string }): Promise<NewWork>;
  /** The drawing of work `id` written (without its pictures' data), with what the page says of it. False when it could not be written. */
  workWrite(id: string, text: string, said: WorkState): Promise<boolean>;
  /** Store one picture of work `id`; written once per fileId. False when it could not be written. */
  workImage(id: string, fileId: string, entry: FileEntry): Promise<boolean>;
  /** The works a person would look for, the newest first: the drafts somebody drew in, and the files' works with unsaved changes. */
  worksList(): Promise<WorkInfo[]>;
  /** The drawing of work `id` to look at (for its small picture): nothing is held or changed. Null: not to be read. */
  workPeek(id: string): Promise<string | null>;
  /** The small picture of work `id` as it was left (a PNG's data URL), for its card; null: it has none. */
  workThumb(id: string): Promise<string | null>;
  /** The small picture (a PNG's data URL) of the drawing of work `id`, which this window holds and has just written. False: not kept. */
  workThumbPut(id: string, png: string): Promise<boolean>;
  /** The draft `id` is called `name` from here on (nothing left of the name: it keeps the one it has). Resolves to what it is called now; null: not renamed (a file's work, no such work). */
  workRename(id: string, name: string): Promise<string | null>;
  /** `callback`: the draft `id`, open in this window, was given the name `name` in a list of drafts. */
  onWorkRenamed(callback: (id: string, name: string) => void): void;
  /** This window lets go of work `id`, which it holds: the work is kept, and is open no more. */
  workLeave(id: string): Promise<boolean>;
  /** The work that holds the changes of `file` that were not saved the time before (no window has it open); null: none. */
  workOfFile(file: string): Promise<string | null>;
  /** Work `id`, which this window holds, taken away (the drawing it left that is not kept). False when it could not be — or the window does not hold it. */
  workDiscard(id: string): Promise<boolean>;
  /**
   * Work `id`, which this window read and holds — a file's, whose changes do not come with the file (it changed
   * meanwhile) — is made a draft and let go of: it stays in the list, under the file's name. See SetAside.
   */
  workSetAside(id: string): Promise<SetAside>;
  /** Work `id`, which no window has open, taken away for good — once the person, asked by the app, said so. False: they did not, or it could not be. */
  workThrowAway(id: string): Promise<boolean>;
  /** Whatever the preferences file holds (an empty object when it is missing or damaged); check before use. */
  loadPrefs(): Promise<Record<string, unknown>>;
  /** `was`: the preferences as this window read or last saved them (null: not known) — only what differs is written over what the file holds. False: not written (it goes with the next save). */
  savePrefs(prefs: SavedPrefs, was: SavedPrefs | null): Promise<boolean>;
  /** Raise the page's own copy, cut or paste event, as the keyboard would. */
  editCommand(name: EditCommand): void;
  /** `action` is the name of a menu item (new, open, save, ...); `file`: the one chosen in 最近使ったファイル ('recent'). */
  onMenu(callback: (action: string, file?: string) => void): void;
  /** The window's title; `file`: the file of the drawing open (null: none) — what another start of konai-draw is answered from; `dirty`: it has unsaved changes (the menu's 保存済みの中身に戻す can be pressed for a file's drawing that has). */
  setTitle(text: string, file?: string | null, dirty?: boolean): void;
  /**
   * `callback` is given every drawing konai-draw is started with from outside (`konai-draw <file>`, by this start
   * or a later one handed over to this app) that this window is to open: a whole path. Calling this says the page
   * is there to take them.
   */
  onOpenAsked(callback: (file: string) => void): void;
  /** Whether the drawing asked for (`file`, as onOpenAsked gave it) is the one open, in `current`. */
  askedIsOpen(file: string, current: string): Promise<boolean>;
  /** The drawing asked for (`file`, as onOpenAsked gave it), read: as openFile's. Null when it cannot be read (the person is told). */
  openAsked(file: string): Promise<OpenedFile | null>;
  /** The page is through with the drawing asked for (`file`, as onOpenAsked gave it): it is open, or could not be opened. */
  askedDone(file: string): void;
  /** A 開く, or a save under a new name, of this page is over: a file held for its window that is not its drawing's now is let go (main.ts `takeFile`). */
  takeDone(): void;
  /** Ask what to do with unsaved work. `lost`: what not saving loses — 'changes': what was changed since the file was saved (the usual); 'drawing': the whole drawing (one with no file that the app could not keep by itself). `kept` (asked as the window closes): whether the app has the changes in their work as they are now. */
  confirmDiscard(lost?: 'changes' | 'drawing', kept?: boolean): Promise<DiscardChoice>;
  /**
   * Ask whether the text written in the Mermaid editor may go: 'close' — the editor is closed without it; 'kind' — a
   * sample takes its place. Or whether a diagram is to be released: 'release'; 'release-anew' — laid out konai's way.
   */
  confirmMermaid(what: 'close' | 'kind' | 'release' | 'release-anew'): Promise<boolean>;
  /** Ask what to do with what was written in the 設定 window and not saved. `what`: what it is, as the person knows it. */
  confirmSettings(what: string): Promise<DiscardChoice>;
  /**
   * The drawing of `file` (a path the user opened or saved) is to go back to what is saved: the person is asked,
   * and on their word the file is read. Not ok: they said no, or the file is gone, not to be read or no drawing
   * (they are told) — the drawing stays as it is.
   */
  revertFile(file: string): Promise<RevertedFile>;
  /** Register the function that says whether the window may be closed (it asks about unsaved changes of a file): false — it stays. */
  /**
   * `waiting`: the page says that it waits for a write before it answers (another × meanwhile does not close the window).
   * `atEnd`: the system ends the session — asked about only when the drawing could not be kept by the app.
   */
  onCloseAsked(callback: (waiting: () => void, atEnd: boolean) => Promise<boolean>): void;
  /** `callback`: the window said it may close (終了 asked every window), and stays after all — another window's person said "cancel". */
  onCloseKept(callback: () => void): void;
  /**
   * Register the function that saves everything before the window closes. It says (`say`, as soon as it knows, and again
   * as it changes) and resolves to whether the window may go: nothing would be lost by it (editor.ts `workSafe`).
   */
  onFlush(callback: (say: (safe: boolean) => void) => Promise<boolean>): void;
  /**
   * Asset library. Paths are relative to a library's root, with '/' (or '\\') between names; '' is the root.
   * Ask for a folder in a folder dialog. Resolves to the folder chosen, or null when cancelled.
   * There may be several libraries: `library` is one's id (left out: the first); in a search and the tags, '*' is all.
   * The folder of `library` is chosen anew; with no library yet, the folder chosen is the first one.
   */
  libraryChooseRoot(library?: string): Promise<string | LibraryFailure | null>;
  /** The first library's folder, or null. */
  libraryRoot(): Promise<string | null>;
  /** The libraries there are, in their order. */
  libraryLibraries(): Promise<LibraryInfo[]>;
  /** Ask for a folder and list it as another library, under the folder's name. Null when cancelled or refused. */
  libraryAdd(): Promise<LibraryInfo | LibraryFailure | null>;
  /** Another name for a library (its id stays). Answers the libraries. */
  libraryRename(id: string, name: string): Promise<LibraryInfo[] | LibraryFailure>;
  /** Take a library off the list; its folder is not touched. Answers the libraries. */
  libraryRemove(id: string): Promise<LibraryInfo[] | LibraryFailure>;
  /** The libraries in another order (every id, once). Answers the libraries. */
  libraryOrder(ids: string[]): Promise<LibraryInfo[] | LibraryFailure>;
  /** Of the lines of the settings' icon folders, those that name no folder (nor picture, nor library) there is. */
  libraryMissingFolders(lines: string[]): Promise<string[]>;
  /** The subfolders and images of one folder. */
  libraryList(path: string, library?: string): Promise<LibraryListing | LibraryFailure>;
  /**
   * Images anywhere under the root whose name, description or tags contain every word of `query` (and that carry `tag`).
   * A search still walking when the next one comes is stopped and answers 'superseded'.
   */
  librarySearch(query: string, tag?: string | null, library?: string): Promise<LibrarySearchResult | LibraryFailure>;
  /** The tags used under the root. Kept by the main process until `fresh` is true, a save, or a new root. */
  libraryTags(fresh?: boolean, library?: string): Promise<LibraryTags | LibraryFailure>;
  /** 'too-large' when the picture is too large for a thumbnail; it can still be read and placed. */
  libraryThumbnail(path: string, library?: string): Promise<LibraryThumbnail | LibraryFailure>;
  /** The image's bytes (at most 20 MB). */
  libraryRead(path: string, library?: string): Promise<LibraryFile | LibraryFailure>;
  /** Store the description and tags of image `name` in `folder`'s konai-library.json, keeping everything else in it. */
  librarySaveMeta(folder: string, name: string, meta: LibraryItemMeta, library?: string): Promise<{ ok: true } | LibraryFailure>;
  /** Add and take away tags, set or take the star, on several pictures at once; each keeps its description and other tags. */
  /** The settings: the user's, and those of the folder `drawing` (a path the user opened or saved) lies in. */
  settingsLoad(drawing?: string | null): Promise<SettingsLoaded>;
  /**
   * Write the user's settings (themes, defaults, fonts, the AI's items; the libraries are changed through the library
   * calls). `was`: the settings as they were read: only what differs is written, over what the file holds by then.
   */
  settingsSave(settings: Settings, was: Settings): Promise<{ ok: true } | SettingsFailure>;
  /** Write settings out to a file the user names in a dialog (null: cancelled). `content` is what core/settingsExchange.ts's exportContent gives. */
  settingsExport(content: Record<string, unknown>): Promise<{ ok: true; path: string } | SettingsFailure | null>;
  /** Write settings into a folder the user picks, as that folder's own (konai-draw.settings.json). */
  settingsExportFolder(content: Record<string, unknown>): Promise<{ ok: true; path: string } | SettingsFailure | null>;
  /** 設定 → AI とつなぐ (main/aiConnect.ts): how this konai-draw is to be started by an AI, the next time too. (Asking makes the lasting entry of an AppImage.) */
  aiPlace(): Promise<AiPlace>;
  /** Pick the folder Claude Desktop is to draw in (null: cancelled). */
  aiFolder(): Promise<string | null>;
  /** Start konai-draw as an AI does, ask for its tools, and end it. `folder`: one aiFolder gave. */
  aiTry(folder?: string | null): Promise<AiTried>;
  /** Read a settings file the user picks (null: cancelled). */
  settingsImport(): Promise<ImportedSettings | SettingsFailure | null>;
  libraryChangeMeta(items: { library?: string; folder: string; name: string }[], change: ItemChange): Promise<{ ok: true; changed: number } | LibraryFailure>;
  /**
   * Live sync: watch the file of the drawing the page has open (`text`: its content as the page holds it) — a
   * path the user opened or saved; null watches nothing. A change from outside comes through onLiveChange.
   */
  liveWatch(file: string | null, text: string | null): Promise<boolean>;
  /** Look at the watched file now (before saving): the change there is, or null. It is then not told a second time. */
  liveCheck(): Promise<LiveChange | null>;
  onLiveChange(callback: (change: LiveChange) => void): void;
  /** Tell an agent's server (through the state file, main/liveState.ts) what is selected in the open drawing and whether it has unsaved changes. */
  liveState(state: { selected: string[]; dirty: boolean }): Promise<void>;
  /** The templates (core/templates.ts): the user's, and those of the folder `drawing` lies in (or a folder above it). */
  templatesLoad(drawing?: string | null): Promise<TemplatesLoaded>;
  /** Write one of the user's templates: `id` is its file's name without the extension, `text` a drawing's text with its `template`. `fresh`: a new one — where a file of that id is there already, nothing is written, and the error is 'taken'. */
  templatesSave(id: string, text: string, fresh?: boolean): Promise<{ ok: true } | TemplateFailure>;
  templatesDelete(id: string): Promise<{ ok: true } | TemplateFailure>;
  /** Take drawings the user picks in as templates (null: cancelled). `seen`: the ids and names of the templates there are that are not the user's; `renamed`: those whose name another had. */
  templatesImport(seen: { ids: string[]; names: string[] }): Promise<{ ok: true; added: string[]; renamed: { was: string; name: string }[] } | TemplateFailure | null>;
  /** Write the user's templates named into a folder the user picks, as that folder's own (konai-draw.templates/). */
  templatesExportFolder(ids: string[]): Promise<{ ok: true; path: string; count: number } | TemplateFailure | null>;
  /** The scratchpad (core/scratchpad.ts): the items kept, in the order they were made — their ids and small pictures, not their contents. */
  scratchpadLoad(): Promise<ScratchpadCard[]>;
  /** The text of an item (a drawing's), read when it is placed; 'unreadable' when it is gone or no drawing. */
  scratchpadRead(id: string): Promise<{ ok: true; text: string } | ScratchpadFailure>;
  /** Keep an item: `text` is a drawing's text holding its elements, `thumb` its small picture (a PNG's data URL). Its new id comes back. */
  scratchpadAdd(text: string, thumb: string | null): Promise<{ ok: true; id: string } | ScratchpadFailure>;
  /** The small picture of an item that had none, made by the page. */
  scratchpadThumb(id: string, thumb: string): Promise<{ ok: true } | ScratchpadFailure>;
  scratchpadDelete(id: string): Promise<{ ok: true } | ScratchpadFailure>;
  /** The chat (main/chat.ts): whether the person's Claude Code is on this computer. */
  chatStatus(): Promise<{ claude: boolean }>;
  /** A request about the drawing in `drawing` (a path the user opened or saved). What the agent says comes through onChatEvent. */
  chatSend(text: string, drawing: string): Promise<ChatSent>;
  /** Yes or no to a question the agent put (an 'ask' note's requestId). */
  chatAnswer(requestId: string, allow: boolean): void;
  /** Stop the answer under way. */
  chatStop(): void;
  /** End the conversation: the next request begins a new one. */
  chatReset(): void;
  /** Open the page that says how to get Claude Code. */
  chatHelp(): void;
  onChatEvent(callback: (note: ChatNote) => void): void;
}

/** A template's file as the main process read it: its id (the file's name), where it lies, and its text. */
export interface TemplateFile { id: string; source: TemplateSource; text: string }
/** The template files there are: the folder's of the open drawing first, then the user's; and that folder, when there is one. */
export interface TemplatesLoaded { files: TemplateFile[]; projectDir: string | null }
export interface TemplateFailure { ok: false; error: string }

/** The open drawing's file as it now is, when that is not what the app last saw of it (main/liveWatch.ts). `gone`: the file is no longer there. */
export interface LiveChange { file: string; text: string; revision: string; gone: boolean; /** Who wrote it: an agent through the MCP server (it notes what it writes), or something else. */ by?: 'agent' | 'other' }

declare global {
  interface Window {
    /** Missing when the page runs without the preload (e.g. opened in a browser). */
    konai?: KonaiApi;
  }
}
