import { toPluginComponentProps } from './component-props';
import { describe, expect, it } from 'vitest';

describe('toPluginComponentProps', () => {
  const user = { metadata: { name: 'u-1' }, spec: { email: 'staff@example.com' } };

  it('passes the context bar slot next to the current user', () => {
    const slot = { tagName: 'DIV' } as unknown as HTMLElement;
    expect(toPluginComponentProps(user as never, slot)).toEqual({
      currentUser: { uid: 'u-1', email: 'staff@example.com' },
      contextBarSlot: slot,
    });
  });

  it('passes null before the context bar mounts or outside the shell', () => {
    expect(toPluginComponentProps(undefined, null)).toEqual({
      currentUser: undefined,
      contextBarSlot: null,
    });
  });
});
