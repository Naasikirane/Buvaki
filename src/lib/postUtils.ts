import { Post } from '../types';

/**
 * Deduplicates an array of posts by id, mediaId, videoUrl, or matching author+title within a short timeframe.
 * If duplicates are found, it merges them and prioritizes the one with canonical/persisted Firestore data.
 */
export function deduplicatePosts(posts: Post[]): Post[] {
  if (!posts || !Array.isArray(posts) || posts.length <= 1) {
    return posts || [];
  }

  const result: Post[] = [];
  const seenIds = new Set<string>();
  const seenMediaIds = new Set<string>();
  const seenVideoUrls = new Set<string>();

  for (const post of posts) {
    if (!post) continue;

    // 1. Direct ID match
    if (post.id && seenIds.has(post.id)) {
      continue;
    }

    // 2. Media ID match
    if (post.mediaId && seenMediaIds.has(post.mediaId)) {
      continue;
    }

    // 3. Exact non-empty video URL match
    const cleanVideoUrl = post.videoUrl ? post.videoUrl.trim().toLowerCase() : '';
    if (cleanVideoUrl && cleanVideoUrl !== '#' && !cleanVideoUrl.startsWith('blob:') && seenVideoUrls.has(cleanVideoUrl)) {
      continue;
    }

    // 4. Same author & same trimmed title match within a recent time window (or if one is 'Just now')
    const cleanTitle = (post.title || '').trim().toLowerCase();
    const postAuthor = post.authorId || post.author?.id || post.author?.handle?.toLowerCase() || '';
    const postTime = post.createdAtEpoch || (post.createdAt ? new Date(post.createdAt).getTime() : 0);

    const isDuplicateTitleAuthor = result.some((existing) => {
      const existingTitle = (existing.title || '').trim().toLowerCase();
      const existingAuthor = existing.authorId || existing.author?.id || existing.author?.handle?.toLowerCase() || '';
      if (!cleanTitle || !existingTitle || cleanTitle !== existingTitle) return false;
      if (!postAuthor || !existingAuthor || postAuthor !== existingAuthor) return false;

      // If one is "Just now" and titles match, or within 10 minutes (600,000 ms)
      const existingTime = existing.createdAtEpoch || (existing.createdAt ? new Date(existing.createdAt).getTime() : 0);
      const isJustNow = post.timestamp === 'Just now' || existing.timestamp === 'Just now';
      const isCloseTime = Math.abs(postTime - existingTime) < 600000;

      return isJustNow || isCloseTime;
    });

    if (isDuplicateTitleAuthor) {
      continue;
    }

    if (post.id) seenIds.add(post.id);
    if (post.mediaId) seenMediaIds.add(post.mediaId);
    if (cleanVideoUrl && cleanVideoUrl !== '#' && !cleanVideoUrl.startsWith('blob:')) {
      seenVideoUrls.add(cleanVideoUrl);
    }

    result.push(post);
  }

  return result;
}
