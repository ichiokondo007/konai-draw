// The toolbar's tools, the shapes button's shapes, and the tool lock that keeps a drawing tool picked after each shape.
import type { LinearType, ShapeType } from './types.ts';

/** The shapes the toolbar's one shapes button holds: the three shapes and the block arrow. */
export type ShapeTool = ShapeType | 'blockArrow';
export const SHAPE_TOOLS: readonly ShapeTool[] = ['rectangle', 'diamond', 'ellipse', 'blockArrow'];
export const isShapeTool = (v: unknown): v is ShapeTool => SHAPE_TOOLS.some((t) => t === v);

/** What the toolbar can pick: a kind of element to draw (a blur too), or the selection, the hand or the eraser. */
export type Tool = 'selection' | 'hand' | ShapeTool | LinearType | 'freedraw' | 'highlight' | 'text' | 'note' | 'blur' | 'eraser';
export const TOOLS: readonly Tool[] = ['selection', 'hand', 'rectangle', 'diamond', 'ellipse', 'blockArrow', 'arrow', 'line', 'freedraw', 'highlight', 'text', 'note', 'blur', 'eraser'];
export const isTool = (v: unknown): v is Tool => TOOLS.some((t) => t === v);

/** The kinds of element that, once drawn, hand back to the selection tool unless the tool is locked. */
const HANDS_BACK: readonly string[] = ['rectangle', 'diamond', 'ellipse', 'blockArrow', 'arrow', 'line', 'text', 'note', 'blur'];

/** Whether finishing an element of this kind goes back to the selection tool. The pen and the highlighter never do. */
export const returnsToSelection = (kind: string, locked: boolean): boolean => !locked && HANDS_BACK.includes(kind);

/** The saved tool lock; anything but `true` (missing, damaged) is off. */
export const readToolLocked = (prefs: Readonly<Record<string, unknown>>): boolean => prefs.toolLocked === true;

/** The shape the shapes button shows when nothing was saved. */
export const DEFAULT_SHAPE: ShapeTool = 'rectangle';

/** The saved last shape of the shapes button; anything else (missing, damaged, another tool) is the rectangle. */
export const readLastShape = (prefs: Readonly<Record<string, unknown>>): ShapeTool => (isShapeTool(prefs.lastShape) ? prefs.lastShape : DEFAULT_SHAPE);
