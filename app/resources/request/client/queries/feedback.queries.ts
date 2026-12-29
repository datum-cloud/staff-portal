import {
  decideFeedbackSubmission,
  deleteFeedbackSubmission,
  getFeedbackAttachmentText,
  getFeedbackPost,
  getFeedbackSubmission,
  getFeedbackSubmissionReview,
  listAllFeedbackSubmissionReviews,
  listAllFeedbackSubmissions,
  listAllFeedbackSubscriptions,
  listAllFeedbackVotes,
  listFeedbackPosts,
  listFeedbackPostVotes,
  listFeedbackSources,
  listFeedbackUserSubmissions,
  listFeedbackUserSubscriptions,
  listFeedbackUserVotes,
  searchFeedbackPosts,
  setFeedbackPostHidden,
  type FeedbackPostScope,
  type FeedbackSubmissionReview,
  type FeedbackSubmissionReviewSpec,
} from '../apis/feedback.api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export const feedbackQueryKeys = {
  all: ['feedback'] as const,
  submissions: {
    all: () => ['feedback', 'submissions'] as const,
    list: () => ['feedback', 'submissions', 'list'] as const,
    user: (userId: string) => ['feedback', 'submissions', 'user', userId] as const,
    detail: (name: string) => ['feedback', 'submissions', 'detail', name] as const,
  },
  reviews: {
    all: () => ['feedback', 'reviews'] as const,
    list: () => ['feedback', 'reviews', 'list'] as const,
    detail: (name: string) => ['feedback', 'reviews', 'detail', name] as const,
  },
  posts: {
    all: () => ['feedback', 'posts'] as const,
    lists: () => ['feedback', 'posts', 'list'] as const,
    list: (scope: FeedbackPostScope) => ['feedback', 'posts', 'list', scope] as const,
    detail: (name: string) => ['feedback', 'posts', 'detail', name] as const,
    search: (query: string) => ['feedback', 'posts', 'search', query] as const,
    votes: (name: string) => ['feedback', 'posts', 'votes', name] as const,
  },
  votes: {
    list: () => ['feedback', 'votes', 'list'] as const,
    user: (userId: string) => ['feedback', 'votes', 'user', userId] as const,
  },
  subscriptions: {
    list: () => ['feedback', 'subscriptions', 'list'] as const,
    user: (userId: string) => ['feedback', 'subscriptions', 'user', userId] as const,
  },
  sources: () => ['feedback', 'sources'] as const,
  attachmentText: (submissionName: string, uploadRef: string) =>
    ['feedback', 'attachments', submissionName, uploadRef, 'text'] as const,
};

const QUEUE_STALE_TIME = 30 * 1000;
// A decision is carried out within seconds, apart from an approval, which
// waits for the GitHub issue to come back as a post.
const DECISION_POLL_MS = 5000;

export const useFeedbackSubmissionListQuery = () =>
  useQuery({
    queryKey: feedbackQueryKeys.submissions.list(),
    queryFn: ({ signal }) => listAllFeedbackSubmissions(signal),
    staleTime: QUEUE_STALE_TIME,
  });

export const useFeedbackSubmissionReviewListQuery = (options?: { enabled?: boolean }) =>
  useQuery({
    queryKey: feedbackQueryKeys.reviews.list(),
    queryFn: ({ signal }) => listAllFeedbackSubmissionReviews(signal),
    enabled: options?.enabled,
    staleTime: QUEUE_STALE_TIME,
  });

const decisionInProgress = (review: FeedbackSubmissionReview | undefined) =>
  Boolean(review?.spec?.decision) && !review?.status?.applied;

/**
 * One submission. While its decision is being carried out the page polls, so
 * the new status shows without a reload.
 */
export const useFeedbackSubmissionDetailQuery = (name: string, options?: { poll?: boolean }) =>
  useQuery({
    queryKey: feedbackQueryKeys.submissions.detail(name),
    queryFn: () => getFeedbackSubmission(name),
    enabled: !!name,
    refetchInterval: options?.poll ? DECISION_POLL_MS : false,
  });

export const useFeedbackSubmissionReviewDetailQuery = (name: string) =>
  useQuery({
    queryKey: feedbackQueryKeys.reviews.detail(name),
    queryFn: () => getFeedbackSubmissionReview(name),
    enabled: !!name,
    refetchInterval: (query) => (decisionInProgress(query.state.data) ? DECISION_POLL_MS : false),
  });

export const useFeedbackPostDetailQuery = (name: string) =>
  useQuery({
    queryKey: feedbackQueryKeys.posts.detail(name),
    queryFn: () => getFeedbackPost(name),
    enabled: !!name,
    staleTime: 60 * 1000,
  });

export const useFeedbackPostListQuery = (scope: FeedbackPostScope) =>
  useQuery({
    queryKey: feedbackQueryKeys.posts.list(scope),
    queryFn: ({ signal }) => listFeedbackPosts(scope, signal),
    staleTime: 60 * 1000,
  });

export const useFeedbackPostVoteListQuery = (postName: string) =>
  useQuery({
    queryKey: feedbackQueryKeys.posts.votes(postName),
    queryFn: ({ signal }) => listFeedbackPostVotes(postName, signal),
    enabled: !!postName,
    staleTime: 60 * 1000,
  });

export const useFeedbackVoteListQuery = () =>
  useQuery({
    queryKey: feedbackQueryKeys.votes.list(),
    queryFn: ({ signal }) => listAllFeedbackVotes(signal),
    staleTime: 60 * 1000,
  });

export const useFeedbackSubscriptionListQuery = () =>
  useQuery({
    queryKey: feedbackQueryKeys.subscriptions.list(),
    queryFn: ({ signal }) => listAllFeedbackSubscriptions(signal),
    staleTime: 60 * 1000,
  });

export const useFeedbackUserVoteListQuery = (userId: string) =>
  useQuery({
    queryKey: feedbackQueryKeys.votes.user(userId),
    queryFn: ({ signal }) => listFeedbackUserVotes(userId, signal),
    enabled: !!userId,
    staleTime: 60 * 1000,
  });

export const useFeedbackUserSubscriptionListQuery = (userId: string) =>
  useQuery({
    queryKey: feedbackQueryKeys.subscriptions.user(userId),
    queryFn: ({ signal }) => listFeedbackUserSubscriptions(userId, signal),
    enabled: !!userId,
    staleTime: 60 * 1000,
  });

export const useFeedbackUserSubmissionListQuery = (userId: string) =>
  useQuery({
    queryKey: feedbackQueryKeys.submissions.user(userId),
    queryFn: ({ signal }) => listFeedbackUserSubmissions(userId, signal),
    enabled: !!userId,
    staleTime: QUEUE_STALE_TIME,
  });

export const useSetFeedbackPostHiddenMutation = (name: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (hidden: boolean) => setFeedbackPostHidden(name, hidden),
    onSuccess: async (post) => {
      if (post) queryClient.setQueryData(feedbackQueryKeys.posts.detail(name), post);
      // A hidden post moves between the lists, and search drops or regains it.
      await Promise.all([
        post
          ? undefined
          : queryClient.invalidateQueries({ queryKey: feedbackQueryKeys.posts.detail(name) }),
        queryClient.invalidateQueries({ queryKey: feedbackQueryKeys.posts.lists() }),
        queryClient.invalidateQueries({ queryKey: ['feedback', 'posts', 'search'] }),
      ]);
    },
  });
};

export const useFeedbackPostSearchQuery = (query: string, minLength: number = 2) =>
  useQuery({
    queryKey: feedbackQueryKeys.posts.search(query),
    queryFn: () => searchFeedbackPosts(query),
    enabled: query.trim().length >= minLength,
    staleTime: 60 * 1000,
  });

export const useFeedbackSourceListQuery = (options?: { enabled?: boolean }) =>
  useQuery({
    queryKey: feedbackQueryKeys.sources(),
    queryFn: ({ signal }) => listFeedbackSources(signal),
    enabled: options?.enabled ?? true,
    staleTime: 5 * 60 * 1000,
  });

export const useDecideFeedbackSubmissionMutation = (name: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (spec: FeedbackSubmissionReviewSpec) => decideFeedbackSubmission(name, spec),
    onSuccess: async (review) => {
      if (review) queryClient.setQueryData(feedbackQueryKeys.reviews.detail(name), review);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: feedbackQueryKeys.submissions.all() }),
        queryClient.invalidateQueries({ queryKey: feedbackQueryKeys.reviews.all() }),
      ]);
    },
  });
};

/** The start of a text attachment. An attachment never changes once uploaded. */
export const useFeedbackAttachmentTextQuery = (submissionName: string, uploadRef: string) =>
  useQuery({
    queryKey: feedbackQueryKeys.attachmentText(submissionName, uploadRef),
    queryFn: ({ signal }) => getFeedbackAttachmentText(submissionName, uploadRef, signal),
    enabled: !!submissionName && !!uploadRef,
    staleTime: Infinity,
    retry: false,
  });

export const useDeleteFeedbackSubmissionMutation = (name: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => deleteFeedbackSubmission(name),
    onSuccess: async () => {
      // It's gone: don't refetch it, and don't keep showing it.
      queryClient.removeQueries({ queryKey: feedbackQueryKeys.submissions.detail(name) });
      queryClient.removeQueries({ queryKey: feedbackQueryKeys.reviews.detail(name) });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: feedbackQueryKeys.submissions.list() }),
        queryClient.invalidateQueries({ queryKey: feedbackQueryKeys.reviews.list() }),
      ]);
    },
  });
};
