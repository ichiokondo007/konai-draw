// The undo history of one text box, for a box whose text is also put in from outside (a sample): the browser's own
// history is the whole page's, and goes on into other boxes. Letters typed one after another are one step. Pure.

/** A box's text with its selection. */
export interface TextState { text: string; start: number; end: number }

/** Letters this close together (ms) are one step. */
const RUN_MS = 1000;
const MAX_STEPS = 300;

export interface TextHistory {
  /** The text is now `state`, by a change of `kind` (an InputEvent's inputType, or a name of its own). `now`: ms. */
  record(state: TextState, kind: string, now: number): void;
  /** The state to go back (on) to; null: there is none. */
  undo(): TextState | null;
  redo(): TextState | null;
  canUndo(): boolean;
  canRedo(): boolean;
}

export function createTextHistory(first: TextState): TextHistory {
  let steps: TextState[] = [first], at = 0;
  let run: { kind: string; until: number } | null = null;
  return {
    record(state, kind, now) {
      if (state.text === steps[at].text) {
        steps[at] = state;
        return;
      }
      // Only plain typing and deleting letter by letter run on; a line break, a paste, a word of the IME is a step.
      const runs = kind === 'insertText' || kind === 'deleteContentBackward' || kind === 'deleteContentForward';
      const same = run !== null && run.kind === kind && now <= run.until && at === steps.length - 1 && at > 0;
      if (same) steps[at] = state;
      else {
        steps = [...steps.slice(0, at + 1), state].slice(-MAX_STEPS);
        at = steps.length - 1;
      }
      run = runs ? { kind, until: now + RUN_MS } : null;
    },
    undo() {
      run = null;
      return at > 0 ? steps[--at] : null;
    },
    redo() {
      run = null;
      return at < steps.length - 1 ? steps[++at] : null;
    },
    canUndo: () => at > 0,
    canRedo: () => at < steps.length - 1,
  };
}
