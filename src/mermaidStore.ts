// The Mermaid diagrams as they are drawn: each element's text made into shapes and words, kept while the text stays.
// Drawing is synchronous and Mermaid's loading is not: until it is read, a diagram is 'loading' (its frame is drawn),
// and `onLoad` says when to draw again. As imageStore.ts is for pictures. No DOM.
import { mermaidSet } from './core/mermaidElement.ts';
import { loadMermaid, renderMermaid } from './core/mermaidEngine.ts';
import type { MermaidFailure } from './core/mermaidEngine.ts';
import { faultOf, partsOrWhy } from './core/mermaidParts.ts';
import type { MermaidParts } from './core/mermaidParts.ts';
import type { DrawElement, MermaidElement } from './core/types.ts';

/** A diagram ready to draw, or why it cannot be drawn (yet). The same object as long as its text, its words' size and font, and its seed stay. */
export type MermaidLookup = (MermaidParts & { ok: true }) | MermaidFailure | 'loading';

/** What drawing needs: the shapes and words of a Mermaid element. */
export interface MermaidSource {
  get(el: MermaidElement): MermaidLookup;
}

export interface MermaidStore extends MermaidSource {
  /** Ends when every Mermaid element among these is ready, or known not to be drawable. A load that failed is tried again. */
  whenLoaded(elements: readonly DrawElement[]): Promise<void>;
  /** Another drawing: forget this one's. */
  clear(): void;
}

interface Kept { code: string; seed: number; size: number | undefined; font: string | undefined; drawn: MermaidLookup; done: Promise<void>; loadFailed?: true }

/** What reads and draws the texts: Mermaid (a check hands in its own). */
interface Engine { load: typeof loadMermaid; render: typeof renderMermaid }

/**
 * `beforeLoad` is waited for before anything is read: reading Mermaid holds the page up for a moment, so the screen's
 * store lets the frames be shown first.
 */
export function createMermaidStore(onLoad: () => void, beforeLoad?: () => Promise<void>, engine: Engine = { load: loadMermaid, render: renderMermaid }): MermaidStore {
  const kept = new Map<string, Kept>();

  function draw(el: MermaidElement): Exclude<MermaidLookup, 'loading'> {
    try {
      const r = engine.render(el.code, mermaidSet(el));
      return r.ok ? partsOrWhy(r, { seed: el.seed }) : r;
    } catch (e) {
      return faultOf(e);
    }
  }

  function make(el: MermaidElement): Kept {
    const now = draw(el);
    const entry: Kept = { code: el.code, seed: el.seed, size: el.labelSize, font: el.labelFont, drawn: now, done: Promise.resolve() };
    kept.set(el.id, entry);
    // Mermaid, or what this text asks for besides (a theme), is still to be read.
    if (!now.ok && now.code === 'not-loaded') {
      entry.drawn = 'loading';
      entry.done = (beforeLoad ? beforeLoad().then(() => engine.load([el.code])) : engine.load([el.code])).then(() => { entry.drawn = draw(el); }, (e: unknown) => {
        entry.drawn = { ok: false, code: 'not-loaded', reason: `Mermaid could not be loaded: ${e instanceof Error ? e.message : String(e)}` };
        entry.loadFailed = true;
      }).then(onLoad);
    }
    return entry;
  }

  function entryOf(el: MermaidElement): Kept {
    const entry = kept.get(el.id);
    return entry && entry.code === el.code && entry.seed === el.seed && entry.size === el.labelSize && entry.font === el.labelFont ? entry : make(el);
  }

  return {
    get: (el) => entryOf(el).drawn,
    async whenLoaded(elements) {
      await Promise.all(elements.map((el) => {
        if (el.type !== 'mermaid') return undefined;
        if (kept.get(el.id)?.loadFailed) kept.delete(el.id);
        return entryOf(el).done;
      }));
    },
    clear: () => kept.clear(),
  };
}
