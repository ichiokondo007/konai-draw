// The scratchpad's list as the drawer shows it: a card for each item kept — its id and its small picture, never
// its contents (those are read when it is placed). Reading the list, keeping an item and taking one away go to
// the store (the main process's files) one after the other, in the order they were asked for, so that an answer
// never arrives on top of a change made since it was asked for. Pure, no DOM.

/** An item as the list shows it: `thumb` is its small picture (a data URL), or null when there is none yet. */
export interface ScratchpadCard { id: string; thumb: string | null }
/** `error`: 'full' (no room for one more), 'too-large', 'empty', 'unreadable', or what the disk said. */
export interface ScratchpadFailure { ok: false; error: string }
/** Where the items are kept. */
export interface ScratchpadStore {
  list(): Promise<ScratchpadCard[]>;
  add(text: string, thumb: string | null): Promise<{ ok: true; id: string } | ScratchpadFailure>;
  remove(id: string): Promise<{ ok: true } | ScratchpadFailure>;
}
export interface ScratchpadList {
  /** The cards, in the order their items were made. */
  cards(): readonly ScratchpadCard[];
  /** Read the list again from the store. */
  load(): Promise<void>;
  /** Keep an item; its card is the list's last. */
  add(text: string, thumb: string | null): Promise<{ ok: true; id: string } | ScratchpadFailure>;
  /** Take an item away, and its card. */
  remove(id: string): Promise<{ ok: true } | ScratchpadFailure>;
  /** A card's picture, once it is made. */
  setThumb(id: string, thumb: string): void;
  /** A card taken off the list alone (its item cannot be read); the store is left as it is. */
  drop(id: string): void;
}

const reason = (err: unknown): ScratchpadFailure => ({ ok: false, error: err instanceof Error ? err.message : String(err) });

/** `changed` is called whenever the cards are others than before. */
export function createScratchpadList(store: ScratchpadStore, changed: () => void): ScratchpadList {
  let cards: ScratchpadCard[] = [];
  const set = (next: ScratchpadCard[]) => { cards = next; changed(); };
  /** What is asked of the store waits for what was asked before it: each answer is of the store as the list knows it. */
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const done = last.then(work);
    last = done.catch(() => undefined);
    return done;
  };
  return {
    cards: () => cards,
    load: () => inTurn(async () => {
      // (A store that cannot be read leaves the list as it was.)
      const read = await store.list().catch(() => null);
      if (read) set(read);
    }),
    add: (text, thumb) => inTurn(async () => {
      const res = await store.add(text, thumb).catch(reason);
      if (res.ok) set([...cards, { id: res.id, thumb }]);
      return res;
    }),
    remove: (id) => inTurn(async () => {
      const res = await store.remove(id).catch(reason);
      if (res.ok) set(cards.filter((c) => c.id !== id));
      return res;
    }),
    setThumb(id, thumb) {
      if (cards.some((c) => c.id === id && c.thumb !== thumb)) set(cards.map((c) => (c.id === id ? { ...c, thumb } : c)));
    },
    drop(id) {
      if (cards.some((c) => c.id === id)) set(cards.filter((c) => c.id !== id));
    },
  };
}
