/**
 * True when no part of the path (before any query string) can change which
 * resource it names: no `.` or `..` segments and no slashes, encoded or not,
 * and no `#` or whitespace, which URL parsing cuts out.
 */
export function isSafePath(path: string): boolean {
  const [pathname] = path.split('?');
  if (/[#\s]/.test(pathname)) return false;
  return pathname.split('/').every((segment) => {
    const decoded = safeDecode(segment);
    return decoded !== null && decoded !== '.' && decoded !== '..' && !/[\\/]/.test(decoded);
  });
}

function safeDecode(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}
