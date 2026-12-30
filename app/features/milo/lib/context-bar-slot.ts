import { createContext, useContext } from 'react';

/**
 * The context bar's right-hand slot: an empty element on the breadcrumb row
 * that a page can portal a short status line into (`createPortal`). `MiloShell`
 * owns it; `null` before the bar mounts and outside the shell.
 */
export const ContextBarSlotContext = createContext<HTMLElement | null>(null);

/** The context bar's slot element, or `null` when there is none yet. */
export function useContextBarSlot(): HTMLElement | null {
  return useContext(ContextBarSlotContext);
}
