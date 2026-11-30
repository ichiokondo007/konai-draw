// The toolbar's tools, and the tool lock that keeps a drawing tool picked after each shape.
import type { LinearType, ShapeType } from './types.ts';

/** What the toolbar can pick: a kind of element to draw (a blur too), or the selection, the hand or the eraser. */
export type Tool = 'selection' | 'hand' | ShapeType | LinearType | 'freedraw' | 'text' | 'note' | 'blur' | 'eraser';
export const TOOLS: readonly Tool[] = ['selection', 'hand', 'rectangle', 'diamond', 'ellipse', 'arrow', 'line', 'freedraw', 'text', 'note', 'blur', 'eraser'];
export const isTool = (v: unknown): v is Tool => TOOLS.some((t) => t === v);

/** The kinds of element that, once drawn, hand back to the selection tool unless the tool is locked. */
const HANDS_BACK: readonly string[] = ['rectangle', 'diamond', 'ellipse', 'arrow', 'line', 'text', 'note', 'blur'];

/** Whether finishing an element of this kind goes back to the selection tool. The pen never does. */
export const returnsToSelection = (kind: string, locked: boolean): boolean => !locked && HANDS_BACK.includes(kind);

/** The saved tool lock; anything but `true` (missing, damaged) is off. */
export const readToolLocked = (prefs: Readonly<Record<string, unknown>>): boolean => prefs.toolLocked === true;
