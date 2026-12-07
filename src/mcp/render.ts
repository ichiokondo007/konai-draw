// Drawing a .konai file to PNG with konai-draw itself (filled in by the render task).
import type { Box } from '../core/types.ts';

/** The PNG of the drawing in `file` (or of `region` of it), or why it could not be made. */
export async function renderFile(_file: string, _region: Box | null): Promise<Buffer | string> {
  return 'render is not available yet';
}
