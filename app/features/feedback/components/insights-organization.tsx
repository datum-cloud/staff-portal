import {
  getOrganizationPosts,
  getOrganizationSubmissions,
  type AccountPerson,
  type AccountPost,
} from '../lib/account-feedback';
import {
  AccountPostsCard,
  AccountSubmissionsCard,
  combineQueries,
  waitFor,
} from './account-feedback';
import { PageHeader } from '@/components/page-header';
import {
  useContactAllListQuery,
  useFeedbackSubmissionListQuery,
  useFeedbackSubscriptionListQuery,
  useFeedbackVoteListQuery,
  useOrgMemberListQuery,
} from '@/resources/request/client';
import { orgRoutes, userRoutes } from '@/utils/config/routes.config';
import { LinkButton } from '@datum-cloud/datum-ui/button';
import { Trans } from '@lingui/react/macro';
import { Fragment, useMemo, type ReactNode } from 'react';
import { Link } from 'react-router';

type OrganizationFeedbackProps = {
  orgName: string;
};

/** {@link OrganizationFeedback} as a page of its own, under Feedback. */
export function OrganizationFeedbackPage({ orgName }: OrganizationFeedbackProps) {
  return (
    <div className="m-4 flex flex-col gap-4">
      <PageHeader
        title={orgName}
        description={<Trans>What this organization sent, voted for and follows</Trans>}
        actions={
          <LinkButton type="secondary" theme="outline" href={orgRoutes.detail(orgName)}>
            <Trans>Open organization</Trans>
          </LinkButton>
        }
      />
      <OrganizationFeedback orgName={orgName} />
    </div>
  );
}

/**
 * What one organization wants: what its people sent, voted for and follow.
 * For a customer call, or to see who to tell when something ships.
 */
export function OrganizationFeedback({ orgName }: OrganizationFeedbackProps) {
  const membersQuery = useOrgMemberListQuery(orgName);
  const votesQuery = useFeedbackVoteListQuery();
  const subscriptionsQuery = useFeedbackSubscriptionListQuery();
  const submissionsQuery = useFeedbackSubmissionListQuery();
  const contactsQuery = useContactAllListQuery();

  // Someone invited isn't in the organization until they accept.
  const memberNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const member of membersQuery.data ?? []) {
      if (member.type !== 'member' || !member.userName) continue;
      const name = `${member.givenName ?? ''} ${member.familyName ?? ''}`.trim();
      names.set(member.userName, name || member.email || member.userName);
    }
    return names;
  }, [membersQuery.data]);
  const members = useMemo(() => new Set(memberNames.keys()), [memberNames]);

  const contactNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const contact of contactsQuery.data?.items ?? []) {
      const userId = contact.spec?.subject?.name;
      if (!userId) continue;
      const name = `${contact.spec?.givenName ?? ''} ${contact.spec?.familyName ?? ''}`.trim();
      names.set(userId, name || contact.spec?.email || userId);
    }
    return names;
  }, [contactsQuery.data]);

  const posts = useMemo(
    () =>
      getOrganizationPosts(
        orgName,
        members,
        votesQuery.data?.items ?? [],
        subscriptionsQuery.data?.items ?? []
      ),
    [orgName, members, votesQuery.data?.items, subscriptionsQuery.data?.items]
  );
  const submissions = useMemo(
    () => getOrganizationSubmissions(orgName, members, submissionsQuery.data?.items ?? []),
    [orgName, members, submissionsQuery.data?.items]
  );

  const person = (userId: string) => (
    <>
      <Link to={userRoutes.detail(userId)}>
        {memberNames.get(userId) ?? contactNames.get(userId) ?? userId}
      </Link>
      {!membersQuery.data || members.has(userId) ? null : (
        <>
          {' '}
          <Trans>(not a member now)</Trans>
        </>
      )}
    </>
  );

  // An organization that was deleted has no member list, but what was recorded
  // against it still stands.
  const withoutMembers = {
    query: membersQuery,
    missing: (
      <Trans>
        Couldn&apos;t load this organization&apos;s members, so this only shows what was recorded
        against it.
      </Trans>
    ),
  };

  return (
    <div className="flex flex-col gap-4" data-e2e="feedback-organization">
      <AccountSubmissionsCard
        submissions={submissions}
        query={waitFor(combineQueries(submissionsQuery), membersQuery)}
        optional={[withoutMembers]}
        renderSender={person}
        orgName={orgName}
      />
      <AccountPostsCard
        posts={posts}
        query={waitFor(combineQueries(votesQuery), subscriptionsQuery, membersQuery)}
        optional={[
          withoutMembers,
          {
            query: subscriptionsQuery,
            missing: <Trans>Couldn&apos;t load follows, so this only shows votes.</Trans>,
          },
        ]}
        renderActivity={(post) => <PeopleActivity post={post} person={person} />}
      />
    </div>
  );
}

/** Voting follows the post too, so only people who follow without voting are named again. */
function PeopleActivity({
  post,
  person,
}: {
  post: AccountPost;
  person: (userId: string) => ReactNode;
}) {
  const voted = new Set(post.voters.map((voter) => voter.userId));
  const onlyFollow = post.followers.filter((follower) => !voted.has(follower.userId));
  const people = (list: AccountPerson[]) =>
    list.map(({ userId }, index) => (
      <Fragment key={userId}>
        {index ? ', ' : null}
        {person(userId)}
      </Fragment>
    ));

  return (
    <>
      {post.voters.length ? (
        <>
          <Trans>Voted by</Trans> {people(post.voters)}
        </>
      ) : null}
      {post.voters.length && onlyFollow.length ? ' · ' : null}
      {onlyFollow.length ? (
        <>
          <Trans>Followed by</Trans> {people(onlyFollow)}
        </>
      ) : null}
    </>
  );
}
