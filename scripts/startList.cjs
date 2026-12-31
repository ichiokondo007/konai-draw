// For the checks that drive the real app: page code that holds once a start is over with its list of drafts shown,
// or with nothing to choose from. The list comes a moment after the start (it is read from the disk first): a busy
// machine takes longer for it than any fixed wait. (Not for a start that failed: it shows no list, whatever there is.)
module.exports = `!document.getElementById('works-window').hidden || (window.__konaiDebug.started() && window.konai.worksList().then((all) => !all.some((w) => !w.open)))`;
