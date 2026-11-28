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
  document.documentElement.addEventListener('pointerleave', hideTooltip);
  // Clicking, typing or scrolling the panel puts the tooltip away until the pointer moves on.
  document.addEventListener('pointerdown', hideTooltip, true);
  document.addEventListener('scroll', hideTooltip, true);
  window.addEventListener('keydown', hideTooltip, true);
  window.addEventListener('blur', hideTooltip);
}
