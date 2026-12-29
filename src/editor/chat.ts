// The chat drawer (docs/superpowers/specs/2026-12-22-chat-design.md): what the person asks about the open drawing
// goes to their own Claude Code (main/chat.ts), and what it says is shown here. The agent works on the drawing's
// file, so a request is sent only when the drawing is saved; what the agent changes comes back through the live
// sync (liveSync.ts) like any change of the file — the canvas is not held while it works.
import { chatBlocks, needsLogin } from '../core/chat.ts';
import type { ChatBlock, ChatNote } from '../core/chat.ts';
import { $ } from './editor.ts';
import type { Editor } from './editor.ts';

/** What may be asked, offered while nothing has been said yet. */
const EXAMPLES = ['この図を説明して', '選んだものを目立つ色にして', 'ログインの流れをシーケンス図にして'];
/** The request box grows with what is typed, up to this height (px). */
const INPUT_MAX_HEIGHT = 140;
/** The log follows the answer while its end is this near the bottom (px). */
const FOLLOW_WITHIN = 60;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] => {
  const made = document.createElement(tag);
  if (className) made.className = className;
  if (text) made.textContent = text;
  return made;
};

/** An answer's parts as elements: paragraphs, lists, blocks of code. Text only, never markup. */
function answerNodes(blocks: readonly ChatBlock[]): HTMLElement[] {
  const out: HTMLElement[] = [];
  let list: HTMLUListElement | null = null;
  for (const block of blocks) {
    if (block.type === 'code') {
      list = null;
      out.push(el('pre', '', block.spans[0]?.text ?? ''));
      continue;
    }
    const line = el(block.type === 'li' ? 'li' : 'p', '');
    for (const span of block.spans) line.append(span.code ? el('code', '', span.text) : span.bold ? el('strong', '', span.text) : span.text);
    if (block.type === 'li') {
      if (!list) { list = el('ul', ''); out.push(list); }
      list.append(line);
    } else {
      list = null;
      out.push(line);
    }
  }
  return out;
}

export function installChat(editor: Editor): void {
  const { state, api, canvas, textArea } = editor;
  const drawer = $('chat'), button = $('chat-button'), log = $('chat-log');
  const form = $<HTMLFormElement>('chat-form'), input = $<HTMLTextAreaElement>('chat-input');
  const sendButton = $<HTMLButtonElement>('chat-send'), stopButton = $<HTMLButtonElement>('chat-stop');

  /** An answer is under way (from the request sent to its end). */
  let busy = false;
  /** A request is being made ready (the drawing saved): a second Enter does not send it twice. */
  let sending = false;
  /** The answer's bubble being written, and its text so far. */
  let bubble: { node: HTMLElement; raw: string } | null = null;
  let drawing = 0;
  /** The tools' lines, by the tool's id. */
  const tools = new Map<string, HTMLElement>();
  /** The dots shown while the agent works. */
  const wait = el('div', 'chat-wait');
  wait.append(el('span', ''), el('span', ''), el('span', ''));
  wait.setAttribute('aria-label', '考えています');

  // ---- the log ----

  const nearEnd = (): boolean => log.scrollHeight - log.scrollTop - log.clientHeight < FOLLOW_WITHIN;
  /** Add a row to the log (above the dots), keeping the end in sight when it was. */
  function add(node: HTMLElement, always = false): void {
    const follow = always || nearEnd();
    log.querySelector('.chat-intro')?.remove();
    if (wait.parentNode === log) log.insertBefore(node, wait); else log.append(node);
    if (follow) log.scrollTop = log.scrollHeight;
  }
  const note = (text: string): void => add(el('div', 'chat-note', text));

  function intro(): void {
    const box = el('div', 'chat-intro');
    box.append(el('p', '', '開いている図について、言葉で頼めます。AI が図を変えると、その場で図に現れます。'));
    for (const example of EXAMPLES) {
      const pick = el('button', '', example);
      pick.type = 'button';
      pick.addEventListener('click', () => { input.value = example; grow(); input.focus(); });
      box.append(pick);
    }
    log.append(box);
  }

  /** Claude Code is not on this computer: how to get it, and a look again. */
  function setup(): void {
    if (log.querySelector('.chat-setup')) return;
    const box = el('div', 'chat-setup');
    box.append(el('p', '', 'このチャットは、あなたのパソコンに入っている Claude Code を使います。まだ入っていないようです。入れてサインインすると、ここから図を頼めます。'));
    const row = el('div', 'chat-buttons');
    const how = el('button', 'chat-primary', '入れ方を見る'), again = el('button', '', 'もう一度確かめる');
    how.type = again.type = 'button';
    how.addEventListener('click', () => api?.chatHelp());
    again.addEventListener('click', () => { box.remove(); void look(true); });
    row.append(how, again);
    box.append(row);
    add(box, true);
  }

  /** Whether Claude Code is there: the way to get it is shown when it is not (`say`: and that it was found when it is). */
  async function look(say = false): Promise<void> {
    if (!api) return;
    const { claude } = await api.chatStatus();
    if (!claude) setup();
    else {
      log.querySelector('.chat-setup')?.remove();
      if (say) note('Claude Code が見つかりました。');
    }
  }

  function drawBubble(): void {
    drawing = 0;
    if (!bubble) return;
    const follow = nearEnd();
    bubble.node.replaceChildren(...answerNodes(chatBlocks(bubble.raw)));
    if (follow) log.scrollTop = log.scrollHeight;
  }

  function error(text: string): void {
    const box = el('div', 'chat-error', text || 'うまくいきませんでした。');
    if (needsLogin(text)) box.append(el('p', '', 'Claude Code にサインインしていないようです。ターミナルで claude を起動し、/login を実行してから、もう一度お試しください。'));
    add(box, true);
  }

  // ---- busy and not ----

  function showBusy(): void {
    sendButton.hidden = busy;
    stopButton.hidden = !busy;
    stopButton.disabled = false;
    if (busy) { log.append(wait); log.scrollTop = log.scrollHeight; } else wait.remove();
  }

  /** The answer is over (done, stopped, failed): what was left open is closed. */
  function finish(): void {
    if (drawing) { cancelAnimationFrame(drawing); drawBubble(); }
    bubble = null;
    busy = false;
    for (const row of tools.values()) if (!row.classList.contains('done') && !row.classList.contains('failed')) row.classList.add('failed');
    tools.clear();
    for (const card of log.querySelectorAll('.chat-ask:not(.answered)')) closeAsk(card, '取り消しました');
    showBusy();
  }

  function closeAsk(card: Element, words: string): void {
    card.classList.add('answered');
    card.querySelector('.chat-buttons')?.remove();
    card.append(el('p', 'chat-answer', words));
  }

  // ---- what the agent says ----

  function take(said: ChatNote): void {
    switch (said.kind) {
      case 'text':
        if (!busy) return;
        if (!bubble) { bubble = { node: el('div', 'chat-ai'), raw: '' }; add(bubble.node); }
        bubble.raw += said.text;
        if (!drawing) drawing = requestAnimationFrame(drawBubble);
        return;
      case 'tool': {
        if (!busy) return;
        if (drawing) { cancelAnimationFrame(drawing); drawBubble(); }
        bubble = null;
        const row = el('div', 'chat-tool', said.line);
        tools.set(said.id, row);
        add(row);
        return;
      }
      case 'toolDone': {
        const row = tools.get(said.id);
        if (row) row.classList.add(said.failed ? 'failed' : 'done');
        tools.delete(said.id);
        return;
      }
      case 'ask': {
        if (!busy) return;
        if (drawing) { cancelAnimationFrame(drawing); drawBubble(); }
        bubble = null;
        const card = el('div', 'chat-ask');
        card.append(el('p', 'chat-question', said.question));
        if (said.detail) card.append(el('pre', '', said.detail));
        const row = el('div', 'chat-buttons');
        const yes = el('button', 'chat-primary', '許可'), no = el('button', '', '許可しない');
        yes.type = no.type = 'button';
        const answer = (allow: boolean): void => {
          if (card.classList.contains('answered')) return;
          api?.chatAnswer(said.requestId, allow);
          closeAsk(card, allow ? '許可しました' : '許可しませんでした');
        };
        yes.addEventListener('click', () => answer(true));
        no.addEventListener('click', () => answer(false));
        row.append(yes, no);
        card.append(row);
        add(card, true);
        return;
      }
      case 'done':
        if (!busy) return;
        finish();
        if (said.outcome === 'stopped') note('止めました');
        if (said.outcome === 'failed') error(said.text);
        return;
      case 'error':
        finish();
        error(said.text);
        return;
      case 'restarted':
        note('図のフォルダが変わったので、新しい会話を始めました');
        return;
      default:
        // 'ready', 'state': nothing to show.
    }
  }

  // ---- asking ----

  function grow(): void {
    input.style.height = 'auto';
    input.style.height = `${Math.min(INPUT_MAX_HEIGHT, input.scrollHeight + 2)}px`;
  }

  async function send(): Promise<void> {
    const text = input.value.trim();
    if (!text || busy || sending || editor.action) return;
    if (!api) { editor.toast('このチャットは、アプリの中で使えます'); return; }
    if (editor.editing) editor.finishEditing();
    sending = true;
    try {
      // The agent works on the file: what is drawn has to be in it.
      const saved = (state.filePath !== null && !state.dirty) || await editor.saveFile(false);
      // (Changed while the file was written — by hand, or by the file itself: written once more.)
      if (saved && state.dirty) await editor.saveFile(false);
      const file = state.filePath;
      if (!file || state.dirty) { editor.toast('図を保存すると、AI に頼めます'); return; }
      add(el('div', 'chat-user', text), true);
      input.value = '';
      grow();
      busy = true;
      showBusy();
      const sent = await api.chatSend(text, file);
      if (sent.ok) return;
      finish();
      if (sent.error === 'no-claude') setup();
      else if (sent.error === 'not-saved') editor.toast('図を保存すると、AI に頼めます');
      else if (sent.error === 'busy') note('前の返事が、まだ終わっていません');
      else if (sent.error === 'elsewhere') note('AI チャットは、いま別のウィンドウで使っています（そのウィンドウで「新しい会話」を押すか、そのウィンドウを閉じると、ここで使えます）');
      else error('送れませんでした。');
      // What was asked is not lost.
      if (!input.value) { input.value = text; grow(); }
    } finally {
      sending = false;
    }
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); void send(); });
  input.addEventListener('input', grow);
  input.addEventListener('keydown', (e) => {
    // Enter sends; with Shift it is a new line. The Enter that ends a conversion (日本語入力) is the conversion's.
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    void send();
  });
  stopButton.addEventListener('click', () => {
    if (!busy) return;
    stopButton.disabled = true;
    api?.chatStop();
  });
  $('chat-new').addEventListener('click', () => {
    api?.chatReset();
    finish();
    log.replaceChildren();
    intro();
    void look();
    input.focus();
  });
  api?.onChatEvent(take);

  // ---- open and closed ----

  function show(): void {
    drawer.hidden = !state.chatOpen;
    button.setAttribute('aria-pressed', String(state.chatOpen));
    // The room the drawer takes, and its top, are the library's to set (one drawer's place for both).
    editor.showLibrary();
    if (state.chatOpen) void look();
  }

  function toggle(): void {
    state.chatOpen = !state.chatOpen;
    // One drawer at a time.
    if (state.chatOpen) editor.closeLibrary();
    else if (drawer.contains(document.activeElement)) canvas.focus();
    editor.savePrefs();
    show();
    editor.requestDraw();
    if (state.chatOpen) input.focus();
  }

  button.addEventListener('click', () => {
    if (editor.action) return;
    if (editor.editing) editor.finishEditing();
    toggle();
  });
  $('chat-close').addEventListener('click', () => { if (state.chatOpen) toggle(); });
  // Ctrl+J opens and closes the drawer — from its own request box too, but not while text is typed elsewhere.
  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'j') return;
    if (e.target !== input && (e.target === textArea || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || editor.editing)) return;
    e.preventDefault();
    if (e.repeat || editor.action) return;
    toggle();
  });

  intro();
  editor.showChat = show;
  editor.closeChat = () => {
    if (!state.chatOpen) return;
    state.chatOpen = false;
    drawer.hidden = true;
    button.setAttribute('aria-pressed', 'false');
    if (drawer.contains(document.activeElement)) canvas.focus();
  };
}
