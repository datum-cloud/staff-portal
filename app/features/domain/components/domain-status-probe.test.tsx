import { DomainStatusProbe } from './domain-status-probe';
import { useDomainStatus } from '@/features/domain/hooks/useDomainStatus';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/features/domain/hooks/useDomainStatus', () => ({ useDomainStatus: vi.fn() }));
vi.mock('@lingui/react/macro', () => ({
  useLingui: () => ({ t: (strings: TemplateStringsArray) => strings.join('') }),
}));

const render = (result: { data?: unknown; isLoading?: boolean; error?: Error | null }) => {
  vi.mocked(useDomainStatus).mockReturnValue({ isLoading: false, error: null, ...result } as never);
  return renderToStaticMarkup(
    <DomainStatusProbe projectName="p1" domainName="example-com" namespace="default" />
  );
};

describe('DomainStatusProbe', () => {
  it('shows a deleted domain as deleted, without a spinner', () => {
    const html = render({ data: null });

    expect(html).toContain('Deleted');
    expect(html).not.toContain('animate-spin');
  });

  it('shows an unknown status when there was nothing to look up', () => {
    const html = render({ data: undefined });

    expect(html).toContain('Unknown');
    expect(html).not.toContain('animate-spin');
  });

  it('still shows a failed lookup as an error', () => {
    expect(render({ error: new Error('500') })).toContain('Failed to load status');
  });

  it('still shows a pending domain as in progress', () => {
    const html = render({
      data: { status: { conditions: [{ type: 'Verified', status: 'False' }] } },
    });

    expect(html).toContain('Verification in progress...');
  });
});
