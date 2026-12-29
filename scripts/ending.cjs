// For the checks that drive the real app: the app ended as the system ends it — a shutdown, a restart, a log-out —
// and not as a person closes its window. Nobody is asked about unsaved changes then (src/main/main.ts
// `systemEnds`): what was not saved to its file is kept by the app, and the file is opened with it the next time.
// No session is really ended here. What the system does is done in its place, system by system:
//   Linux    the signal a session that ends sends its programs (SIGTERM), sent to this very process;
//   macOS    Electron's word that the system powers off or logs out (powerMonitor 'shutdown'), then the quit the
//            system asks of the app;
//   Windows  the two things Electron tells the window (query-session-end, session-end) — after which Windows
//            ends the process at once, with no window closed: here the process ends itself (`exit`), once the
//            page has written what it keeps by itself (the write the app asks for at that moment), or after 5 s.
const { app, ipcMain, powerMonitor } = require('electron');

/** `win`'s app is ended as the system ends it. `exit`: ends the process (Windows only: elsewhere the app quits by itself, through `will-quit`). */
function endBySystem(win, exit) {
  if (process.platform === 'win32') {
    let over = false;
    const done = () => { if (!over) { over = true; exit(); } };
    ipcMain.once('flushed', done);
    setTimeout(done, 5000);
    win.emit('query-session-end', { reasons: ['shutdown'], preventDefault() {} });
    win.emit('session-end', { reasons: ['shutdown'] });
  } else if (process.platform === 'darwin') {
    powerMonitor.emit('shutdown', { preventDefault() {} });
    app.quit();
  } else {
    process.kill(process.pid, 'SIGTERM');
  }
}

module.exports = { endBySystem };
