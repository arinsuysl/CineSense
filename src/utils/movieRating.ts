import { metadataNumber } from './movieMetadata';

type MovieWithMetadata = { metadata?: Record<string, unknown> | null };

export function formatTmdbRating(movie: MovieWithMetadata): string {
  const rating = metadataNumber(movie, ['vote_average', 'tmdb_rating']);
  return rating === null ? '—' : rating.toFixed(1);
}

export function tmdbRatingValue(movie: MovieWithMetadata): number | null {
  return metadataNumber(movie, ['vote_average', 'tmdb_rating']);
}
