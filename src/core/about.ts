// What the 「konai-draw について」 box says. Pure, no Electron: the main process passes the versions in.

export const REPOSITORY_URL = 'https://github.com/ichiokondo007/konai-draw';

export interface AboutVersions {
  version: string;
  electron: string;
  chrome: string;
  node: string;
}

export interface AboutBox {
  title: string;
  message: string;
  detail: string;
  buttons: string[];
  defaultId: number;
  cancelId: number;
  /** The button that opens the repository page. */
  openRepository: number;
}

export function aboutBox(v: AboutVersions): AboutBox {
  return {
    title: 'konai-draw について',
    message: `konai-draw\nバージョン ${v.version}`,
    detail: [
      '手書き風の簡単なドローソフト',
      '',
      `Electron ${v.electron} / Chromium ${v.chrome} / Node.js ${v.node}`,
      'MIT License © 2026 KD',
      REPOSITORY_URL,
    ].join('\n'),
    buttons: ['OK', 'GitHub を開く'],
    defaultId: 0,
    cancelId: 0,
    openRepository: 1,
  };
}
