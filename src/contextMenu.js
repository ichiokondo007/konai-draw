// The right-click menu: an in-page panel that opens at the pointer and runs one item.

/**
 * `items` passed to open() are { id, label, keys, enabled, run } or 'separator'.
 * While the menu is open it takes every key, and a press outside closes it without doing anything else.
 */
export function createContextMenu(root, { onClose } = {}) {
  let isOpen = false;

  const buttons = () => [...root.querySelectorAll('[data-item]:not([aria-disabled="true"])')];

  function close() {
    if (!isOpen) return;
    isOpen = false;
    root.hidden = true;
    root.replaceChildren();
    window.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('wheel', close, true);
    window.removeEventListener('resize', close);
    window.removeEventListener('blur', close);
    onClose?.();
  }

  function onPointerDown(e) {
    if (root.contains(e.target)) return;
    close();
    // A right press goes on to open a new menu where it happened; any other press stops here.
    if (e.button !== 2) {
      e.stopPropagation();
      e.preventDefault();
      swallowNextClick();
    }
  }

  /** The click that ends the closing press must not press whatever is under it (a toolbar button). */
  function swallowNextClick() {
    const stop = (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
    };
    window.addEventListener('click', stop, true);
    // The click, if any, comes straight after the release; drop the guard once that has passed.
    window.addEventListener('pointerup', () => setTimeout(() => window.removeEventListener('click', stop, true)), { capture: true, once: true });
  }

  function onKey(e) {
    e.stopPropagation();
    const list = buttons();
    const at = list.indexOf(document.activeElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!list.length) return;
      const step = e.key === 'ArrowDown' ? 1 : -1;
      const next = at < 0 ? (step > 0 ? 0 : list.length - 1) : (at + step + list.length) % list.length;
      list[next].focus();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (at >= 0) list[at].click();
    } else if (e.key === 'Tab' || e.ctrlKey || e.metaKey) {
      // Shortcuts, clipboard ones included, wait until the menu is closed.
      e.preventDefault();
    }
  }

  function open(items, clientX, clientY) {
    close();
    root.replaceChildren(...items.map((item) => {
      if (item === 'separator') {
        const sep = document.createElement('div');
        sep.className = 'menu-sep';
        sep.setAttribute('role', 'separator');
        return sep;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.item = item.id;
      btn.setAttribute('role', 'menuitem');
      btn.tabIndex = -1;
      const label = document.createElement('span');
      label.textContent = item.label;
      const kbd = document.createElement('kbd');
      kbd.textContent = item.keys;
      btn.append(label, kbd);
      if (!item.enabled) btn.setAttribute('aria-disabled', 'true');
      btn.addEventListener('click', () => {
        if (!item.enabled) return;
        close();
        item.run();
      });
      return btn;
    }));
    root.hidden = false;
    isOpen = true;
    // Keep the whole menu on screen: shift it left / up from the pointer when it would run off.
    const { width, height } = root.getBoundingClientRect();
    root.style.left = `${Math.max(0, Math.min(clientX, window.innerWidth - width))}px`;
    root.style.top = `${Math.max(0, Math.min(clientY, window.innerHeight - height))}px`;
    root.focus();
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('wheel', close, true);
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
  }

  return { open, close, isOpen: () => isOpen };
}
