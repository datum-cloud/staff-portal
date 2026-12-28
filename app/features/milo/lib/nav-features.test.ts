import { NAV_SECTIONS, withEnabledItems, type NavSection, type NavSubItem } from './nav-config';
import { resolveActiveNav, withEnabledFeatures } from './use-active-section';
import { isFeatureEnabled } from '@/hooks/use-features';
import { feedbackRoutes } from '@/utils/config/routes.config';
import { Activity } from 'lucide-react';
import { describe, expect, it } from 'vitest';

const labels = (sections: NavSection[], id: string) =>
  sections
    .find((section) => section.id === id)
    ?.subNav?.groups.flatMap((group) => group.items.map((item) => item.label));

const everything = () => true;
const nothing = (feature: NavSubItem['feature']) => !feature;

describe('withEnabledFeatures', () => {
  it('lists Feedback under Customers where the feedback service is deployed', () => {
    const sections = withEnabledFeatures(NAV_SECTIONS, (feature) =>
      isFeatureEnabled({ FEEDBACK_ENABLED: true }, feature)
    );

    expect(labels(sections, 'customers')).toContain('Feedback');
  });

  it('leaves Feedback out where it is not, and keeps every other entry', () => {
    const sections = withEnabledFeatures(NAV_SECTIONS, (feature) => isFeatureEnabled({}, feature));

    expect(labels(sections, 'customers')).toEqual(
      labels(NAV_SECTIONS, 'customers')?.filter((label) => label !== 'Feedback')
    );
    for (const section of NAV_SECTIONS) {
      if (section.id === 'customers') continue;
      expect(labels(sections, section.id)).toEqual(labels(NAV_SECTIONS, section.id));
    }
  });

  it('does not highlight a nav entry on a feedback page when feedback is off', () => {
    const sections = withEnabledFeatures(NAV_SECTIONS, nothing);

    const active = resolveActiveNav(sections, feedbackRoutes.posts.list());

    expect(active.section?.id).toBe('customers');
    expect(active.subItem).toBeUndefined();
  });

  it('filters nested entries too', () => {
    const sections: NavSection[] = [
      {
        id: 'ops',
        label: 'Ops',
        icon: Activity,
        href: '/ops',
        subNav: {
          groups: [
            {
              items: [
                {
                  label: 'Group',
                  children: [
                    { label: 'Always', href: '/ops/always' },
                    { label: 'Gated', href: '/ops/gated', feature: 'feedback' },
                  ],
                },
              ],
            },
          ],
        },
      },
    ];

    const children = (list: NavSection[]) =>
      list[0].subNav?.groups[0].items[0].children?.map((child) => child.label);

    expect(children(withEnabledFeatures(sections, nothing))).toEqual(['Always']);
    expect(children(withEnabledFeatures(sections, everything))).toEqual(['Always', 'Gated']);
  });

  it('returns a section without a sub-nav as it is', () => {
    const plain: NavSection = { id: 'inbox', label: 'Inbox', icon: Activity, href: '/inbox' };

    expect(withEnabledFeatures([plain], nothing)).toEqual([plain]);
  });
});

describe('withEnabledItems', () => {
  it("leaves a detail page's tab out where its feature is off", () => {
    const groups = [
      {
        items: [
          { label: 'Overview', href: '/x' },
          { label: 'Feedback', href: '/x/feedback', feature: 'feedback' as const },
        ],
      },
    ];
    const tabs = (isEnabled: (feature: NavSubItem['feature']) => boolean) =>
      withEnabledItems(groups, isEnabled)[0].items.map((item) => item.label);

    expect(tabs(nothing)).toEqual(['Overview']);
    expect(tabs(everything)).toEqual(['Overview', 'Feedback']);
  });
});
