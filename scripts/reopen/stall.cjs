// For the reopen check's "late" step (scripts/reopen/main.cjs): loaded into the program that reads the autosave's
// file for the app (NODE_OPTIONS --require). A pipe is said to be a plain file there, so that it is really read —
// and a pipe nobody writes to never answers: the file of a folder on a network that went away after it was looked at.
const fs = require('node:fs');
const statSync = fs.statSync;
fs.statSync = (file, ...rest) => {
  const st = statSync(file, ...rest);
  return st.isFIFO() ? { isFile: () => true, size: 0 } : st;
};
