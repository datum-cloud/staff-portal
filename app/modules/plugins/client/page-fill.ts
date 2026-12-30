/**
 * Passes a plugin page's `data-page-fill` marker up through the host's
 * plugin outlet wrappers (see `PluginComponentProps` in `../types.ts`).
 *
 * Layout shells such as `DetailShell` grow only for a *direct* child marked
 * `data-page-fill`, but a plugin's own root sits two wrappers deeper. CSS can
 * make the wrappers themselves grow (`has-[[data-page-fill]]:…`) but can't put
 * the marker on the outermost wrapper, so this watches the wrapper's subtree
 * and reports whether any descendant carries it; the wrapper then renders
 * `data-page-fill` itself. Plugin pages load asynchronously and can toggle
 * the marker, hence an observer rather than a one-off check.
 */
import { useCallback, useState, useSyncExternalStore } from 'react';

/**
 * Classes for a plugin outlet wrapper (already `flex flex-1 flex-col`) that
 * let a filling plugin page shrink to the space left instead of its content
 * height. No effect unless something inside is marked `data-page-fill`.
 */
export const PAGE_FILL_WRAPPER_CLASSES = 'has-[[data-page-fill]]:min-h-0';

/**
 * Returns a callback ref for the outermost wrapper and whether anything
 * inside it is marked `data-page-fill`. Always `false` during SSR and before
 * the wrapper mounts, so server and first client render agree.
 */
export function usePageFillPassthrough(): [(el: HTMLElement | null) => void, boolean] {
  const [el, setEl] = useState<HTMLElement | null>(null);

  const subscribe = useCallback(
    (onChange: () => void) => {
      if (!el || typeof MutationObserver === 'undefined') return () => {};
      const observer = new MutationObserver(onChange);
      observer.observe(el, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['data-page-fill'],
      });
      return () => observer.disconnect();
    },
    [el]
  );

  const fill = useSyncExternalStore(
    subscribe,
    () => !!el?.querySelector('[data-page-fill]'),
    () => false
  );

  return [setEl, fill];
}
