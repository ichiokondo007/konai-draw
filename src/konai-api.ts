// What the preload script gives the page as `window.konai`. Types only, no code; shared by the page and the preload.
import type { ElementStyle, FileEntry } from './core/types.ts';
import type { NoteStyle } from './core/wrap.ts';
import type { BlurStyle } from './core/blur.ts';
import type { BlockArrowStyle } from './core/blockArrow.ts';
import type { ShapeTool } from './core/tools.ts';

/** A drawing file the user picked. */
export interface OpenedFile {
  path: string;
  text: string;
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

/** What to do with unsaved work. */
export type DiscardChoice = 'save' | 'discard' | 'cancel';

/** The page's own clipboard events the main process can raise. */
export type EditCommand = 'copy' | 'cut' | 'paste';

/** The preferences the page saves. */
export interface SavedPrefs {
  currentStyle: ElementStyle;
  currentFont: string;
  /** The next note's style (see EditorState.currentNoteStyle). */
  currentNoteStyle: NoteStyle;
  /** The next blur's way and strength (see EditorState.currentBlurStyle). */
  currentBlurStyle: BlurStyle;
  /** The next block arrow's direction (see EditorState.currentBlockArrowStyle). */
  currentBlockArrowStyle: BlockArrowStyle;
  /** The tool lock (see EditorState.toolLocked). */
  toolLocked: boolean;
  /** The shape the shapes button shows (see EditorState.lastShape). */
  lastShape: ShapeTool;
}

export interface KonaiApi {
  /** Resolves to null when nothing was opened. */
  openFile(): Promise<OpenedFile | null>;
  /** Pick pictures. Resolves to null when nothing was picked. */
  openImages(): Promise<PickedImages | null>;
  /** Save to `path` when it is one the user chose before, else ask. Resolves to the path written, or null. */
  saveFile(text: string, path?: string | null): Promise<string | null>;
  /** Ask where to save the PNG, offering `name` (else 無題.png). Resolves to the path written, or null. */
  exportPng(dataUrl: string, name?: string): Promise<string | null>;
  /** Put the PNG on the system clipboard. Resolves to false when it could not. */
  copyPng(dataUrl: string): Promise<boolean>;
  autosave(text: string): Promise<void>;
  /** Store one picture for the autosave; written once per fileId. */
  autosaveImage(fileId: string, entry: FileEntry): Promise<void>;
  /** The autosaved drawing, or null when there is none. */
  loadAutosave(): Promise<string | null>;
  /** Whatever the preferences file holds (an empty object when it is missing or damaged); check before use. */
  loadPrefs(): Promise<Record<string, unknown>>;
  savePrefs(prefs: SavedPrefs): Promise<void>;
  /** Raise the page's own copy, cut or paste event, as the keyboard would. */
  editCommand(name: EditCommand): void;
  /** `action` is the name of a menu item (new, open, save, ...). */
  onMenu(callback: (action: string) => void): void;
  setTitle(text: string): void;
  /** Ask what to do with unsaved work. */
  confirmDiscard(): Promise<DiscardChoice>;
  /** Register the function that saves everything before the window closes. */
  onFlush(callback: () => Promise<void> | void): void;
}

declare global {
  interface Window {
    /** Missing when the page runs without the preload (e.g. opened in a browser). */
    konai?: KonaiApi;
  }
}
