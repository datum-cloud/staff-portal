import type { ToolSet } from 'ai';

/**
 * Keeps tools from starting once the operator has pressed Stop. The SDK hands
 * each tool the request's abort signal but still starts tool calls that arrive
 * after it, so a contact change could go through.
 */
export function stopOnAbort<T extends ToolSet>(tools: T): T {
  return Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => {
      const { execute } = tool;
      if (!execute) return [name, tool];
      return [
        name,
        {
          ...tool,
          execute: (...args: Parameters<typeof execute>) => {
            args[1].abortSignal?.throwIfAborted();
            return execute(...args);
          },
        },
      ];
    })
  ) as T;
}
