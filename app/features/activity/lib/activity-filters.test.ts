import { orgFeedProjects } from './activity-filters';
import { describe, expect, it } from 'vitest';

const loaded = { projectNames: ['alpha', 'beta'], projectsLoading: false, userChose: false };
const loading = { projectNames: [], projectsLoading: true, userChose: false };

describe('orgFeedProjects', () => {
  describe('first visit, no projects in the URL', () => {
    it('waits while the project list loads', () => {
      expect(orgFeedProjects({ ...loading, requested: [] })).toBeUndefined();
    });

    it('takes the first project once the list has loaded', () => {
      expect(orgFeedProjects({ ...loaded, requested: [] })).toEqual(['alpha']);
    });

    it('shows the organization alone when it has no projects, or the list failed', () => {
      // A failed list is no longer loading and has no items.
      expect(orgFeedProjects({ ...loaded, projectNames: [], requested: [] })).toEqual([]);
    });
  });

  it('keeps the default once the URL has caught up, so the feed is not remounted', () => {
    const before = orgFeedProjects({ ...loaded, requested: [] });
    const after = orgFeedProjects({ ...loaded, requested: ['alpha'] });

    expect(after).toEqual(before);
  });

  it('respects a later clear', () => {
    expect(orgFeedProjects({ ...loaded, requested: [], userChose: true })).toEqual([]);
  });

  describe('projects in the URL', () => {
    it('uses them straight away while the list loads', () => {
      expect(orgFeedProjects({ ...loading, requested: ['beta', 'gone'] })).toEqual([
        'beta',
        'gone',
      ]);
    });

    it('drops names that are not projects of the organization', () => {
      expect(orgFeedProjects({ ...loaded, requested: ['beta', 'gone'] })).toEqual(['beta']);
    });

    it('does not pick a default when every name is unknown', () => {
      expect(orgFeedProjects({ ...loaded, requested: ['gone'] })).toEqual([]);
    });
  });
});
