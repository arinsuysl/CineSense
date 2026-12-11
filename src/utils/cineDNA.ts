import { calculatePreferenceProfile } from '../../supabase/functions/_shared/preferences';
import { Movie, Rating } from '../services/movies';
import { translateGenre } from './genres';

export type GenrePreference = { genre: string; score: number; sampleSize: number };
export type CineDNAStats = { ratedMovieCount: number; averageRating: number | null; uniqueGenreCount: number; genrePreferences: GenrePreference[] };

export function calculateCineDNAStats(ratings: Rating[], movies: Movie[]): CineDNAStats {
  const profile = calculatePreferenceProfile(ratings, movies);
  return {
    ratedMovieCount: profile.rated_movie_count, averageRating: profile.average_rating,
    uniqueGenreCount: profile.unique_genre_count,
    genrePreferences: profile.genre_signals.slice(0, 6).map(g => ({ genre: translateGenre(g.genre), score: Math.round(g.average_rating * 10) / 10, sampleSize: g.sample_count })),
  };
}
