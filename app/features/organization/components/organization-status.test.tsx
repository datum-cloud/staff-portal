import { OrganizationStatus } from './organization-status';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';

describe('OrganizationStatus', () => {
  test('shows deleting instead of the status', () => {
    const html = renderToStaticMarkup(<OrganizationStatus deleting status="Active" />);

    expect(html).toContain('Deleting');
    expect(html).toContain('animate-spin');
    expect(html).not.toContain('ACTIVE');
  });

  test('shows the status otherwise', () => {
    const html = renderToStaticMarkup(<OrganizationStatus deleting={false} status="Active" />);

    expect(html).toContain('ACTIVE');
    expect(html).not.toContain('Deleting');
  });
});
