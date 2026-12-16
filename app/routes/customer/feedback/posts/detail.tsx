import { getPostIssueRef, PostDetail } from '@/features/feedback';
import { metaObject } from '@/utils/helpers';
import { t } from '@lingui/core/macro';
import { useParams, type MetaFunction } from 'react-router';

function PostBreadcrumb() {
  const { postName } = useParams<{ postName: string }>();
  return <span>{postName ? getPostIssueRef(postName) : ''}</span>;
}

export const handle = {
  // The breadcrumb is called with `match.loaderData`, not params, so read the
  // param through the router.
  breadcrumb: () => <PostBreadcrumb />,
};

export const meta: MetaFunction = () => metaObject(t`Feedback Post`);

export default function Page() {
  const { postName = '' } = useParams();
  return <PostDetail postName={postName} />;
}
