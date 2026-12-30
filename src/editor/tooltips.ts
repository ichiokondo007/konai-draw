// Tooltips. The page draws its own: native ones (the title attribute) open a popup window, and on
// GNOME Wayland the mouse cursor could vanish when the pointer went from one back to the canvas.
import { placeTooltip } from '../core/tooltip.ts';
import { $ } from './editor.ts';

const TOOLTIP_DELAY = 500;

export function installTooltips(): void {
  const tooltip = $('tooltip');
  /** The button whose tooltip is shown or about to be. */
  let tipTarget: HTMLElement | null = null;
  let tipTimer: number | undefined;

  function hideTooltip() {
    clearTimeout(tipTimer);
    tipTarget = null;
    tooltip.hidden = true;
  }

  function showTooltip(el: HTMLElement) {
    if (!el.isConnected || !el.getClientRects().length) return;
    tooltip.textContent = el.dataset.tip ?? null;
    tooltip.hidden = false;
    const { left, top } = placeTooltip(
      el.getBoundingClientRect(),
      { width: tooltip.offsetWidth, height: tooltip.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
    );
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  }

  document.addEventListener('pointerover', (e) => {
    // Only HTML elements carry a tip (the toolbar's icons sit inside their buttons).
    const found = e.target instanceof Element ? e.target.closest('[data-tip]') : null;
    const el = found instanceof HTMLElement ? found : null;
    if (el === tipTarget) return;
    hideTooltip();
    if (!el || e.pointerType === 'touch') return;
    tipTarget = el;
    tipTimer = setTimeout(() => showTooltip(el), TOOLTIP_DELAY);
  });
  // An element that lets the pointer through to the canvas under it (data-tip-through: the drawing's name) never
  // gets the pointer, so its tooltip is shown by where the pointer is: resting over it, on the canvas, no button held.
  const through = [...document.querySelectorAll<HTMLElement>('[data-tip-through]')];
  /** The one put away by a click, a key or a scroll: not shown again until the pointer has left it. */
  let putAway: HTMLElement | null = null;
  const over = (el: HTMLElement, e: PointerEvent) => {
    if (el.hidden) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom;
  };
  document.addEventListener('pointermove', (e) => {
    // (Over a part of such an element that does take the pointer — the name's letters — the tooltip is shown as any element's: above.)
    if (e.target instanceof Node && through.some((t) => t.contains(e.target as Node))) return;
    const el = e.pointerType !== 'touch' && e.target instanceof HTMLCanvasElement ? through.find((t) => over(t, e)) ?? null : null;
    if (!el || el !== putAway) putAway = null;
    if (!el) { if (tipTarget && through.includes(tipTarget)) hideTooltip(); return; }
    if (e.buttons) { if (tipTarget === el) hideTooltip(); putAway = el; return; }
    if (el === tipTarget || el === putAway || !el.dataset.tip) return;
    hideTooltip();
    tipTarget = el;
    tipTimer = setTimeout(() => showTooltip(el), TOOLTIP_DELAY);
  });
  const putAwayTip = () => { if (tipTarget && through.includes(tipTarget)) putAway = tipTarget; hideTooltip(); };
  document.documentElement.addEventListener('pointerleave', hideTooltip);
  // Clicking, typing or scrolling the panel puts the tooltip away until the pointer moves on.
  document.addEventListener('pointerdown', putAwayTip, true);
  document.addEventListener('scroll', putAwayTip, true);
  document.addEventListener('wheel', putAwayTip, { capture: true, passive: true });
  window.addEventListener('keydown', putAwayTip, true);
  window.addEventListener('blur', hideTooltip);
}
