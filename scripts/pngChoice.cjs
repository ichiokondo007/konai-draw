// For the checks that run the app: the window that asks what a PNG is to hold (src/editor/pngWindow.ts) is answered
// by the page itself as soon as it comes, with `window.__pngChoice`: 'drawing' (where it can be chosen), 'picture',
// or null: it is left for the check to answer.
module.exports = `(() => {
  window.__pngChoice = 'drawing';
  const root = document.getElementById('png-window');
  new MutationObserver(() => {
    if (root.hidden || !window.__pngChoice) return;
    const wanted = document.getElementById(window.__pngChoice === 'drawing' ? 'png-drawing' : 'png-picture');
    if (!wanted.disabled) wanted.click();
    document.getElementById('png-run').click();
  }).observe(root, { attributes: true, attributeFilter: ['hidden'] });
})()`;
