export type ProfileRating = { movie_id: number; rating: number };
export type ProfileMovie = { id: number; genres: string[] | null };
export function validRating(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0.5 && value <= 5 && Number.isInteger(value * 2);
}
export function calculatePreferenceProfile(ratings: ProfileRating[], movies: ProfileMovie[]) {
  const unique = new Map(ratings.filter(r => Number.isSafeInteger(r.movie_id) && r.movie_id > 0 && validRating(r.rating)).map(r => [r.movie_id, r.rating]));
  const byId = new Map(movies.map(m => [m.id, m]));
  const totals = new Map<string, { total: number; count: number }>();
  for (const [id, rating] of unique) for (const genre of new Set(byId.get(id)?.genres ?? [])) {
    if (typeof genre !== 'string' || !genre.trim() || genre.length > 50) continue;
    const item = totals.get(genre) ?? { total: 0, count: 0 };
    item.total += rating; item.count++; totals.set(genre, item);
  }
  const genre_signals = [...totals].map(([genre, item]) => ({ genre, average_rating: item.total / item.count, sample_count: item.count,
    tendency: item.count < 2 ? 'mixed' as const : item.total / item.count >= 4 ? 'liked' as const : item.total / item.count <= 2.5 ? 'lower_rated' as const : 'mixed' as const,
  })).sort((a, b) => b.average_rating - a.average_rating || b.sample_count - a.sample_count || a.genre.localeCompare(b.genre));
  const average_rating = unique.size ? [...unique.values()].reduce((a, b) => a + b, 0) / unique.size : null;
  return { rated_movie_count: unique.size, average_rating, unique_genre_count: totals.size,
    preference_tendency: average_rating === null ? 'insufficient_data' as const : average_rating >= 4 ? 'positive' as const : average_rating <= 2.5 ? 'selective' as const : 'mixed' as const,
    confidence: unique.size >= 10 ? 'high' as const : unique.size >= 5 ? 'moderate' as const : 'low' as const,
    preferred_genres: genre_signals.filter(g => g.tendency === 'liked').slice(0, 5).map(g => g.genre),
    less_preferred_genres: genre_signals.filter(g => g.tendency === 'lower_rated').slice(0, 5).map(g => g.genre), genre_signals,
    rating_snapshot: [...unique].sort((a, b) => a[0] - b[0]),
  };
}
export type PreferenceProfile = ReturnType<typeof calculatePreferenceProfile>;
export type GenericTasteProfile = { archetype: string; preferred_genres: string[]; cinema_traits: string[] };
const GENERIC_GENRES = ['Action', 'Adventure', 'Animation', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Family', 'Fantasy', 'Horror', 'Mystery', 'Romance', 'Sci-Fi', 'Thriller'] as const;
export function toGenericTasteProfile(profile: PreferenceProfile): GenericTasteProfile {
  const genres = [...new Set(profile.genre_signals.filter((signal) => GENERIC_GENRES.includes(signal.genre as typeof GENERIC_GENRES[number])).sort((a, b) => b.average_rating - a.average_rating || b.sample_count - a.sample_count).map((signal) => signal.genre))];
  const dominant = genres.slice(0, 3);
  const has = (...values: string[]) => values.some((value) => dominant.includes(value));
  if (has('Horror', 'Thriller')) return { archetype: 'Gerilim ve gizem odaklı sinema', preferred_genres: ['Horror', 'Thriller', 'Mystery'], cinema_traits: ['karanlık atmosfer', 'sürprizli anlatı'] };
  if (has('Sci-Fi', 'Fantasy')) return { archetype: 'Bilim kurgu ve fantezi odaklı sinema', preferred_genres: ['Sci-Fi', 'Fantasy', 'Adventure'], cinema_traits: ['dünya kurma', 'keşif duygusu'] };
  if (has('Action', 'Adventure')) return { archetype: 'Aksiyon ve macera odaklı sinema', preferred_genres: ['Action', 'Adventure', 'Thriller'], cinema_traits: ['yüksek tempo', 'keşif duygusu'] };
  if (has('Comedy', 'Animation', 'Family')) return { archetype: 'Neşeli ve yaratıcı sinema', preferred_genres: ['Comedy', 'Animation', 'Family'], cinema_traits: ['oyuncu ton', 'hafif anlatı'] };
  if (has('Drama', 'Romance')) return { archetype: 'Duygusal ve karakter odaklı sinema', preferred_genres: ['Drama', 'Romance', 'Mystery'], cinema_traits: ['karakter gelişimi', 'duygusal anlatı'] };
  if (has('Documentary', 'Crime', 'Mystery')) return { archetype: 'Araştırmacı ve gerçeklik odaklı sinema', preferred_genres: ['Documentary', 'Crime', 'Mystery'], cinema_traits: ['gözlem', 'katmanlı anlatı'] };
  return { archetype: 'Çeşitli sinema deneyimlerine açık profil', preferred_genres: ['Drama', 'Comedy', 'Adventure'], cinema_traits: ['tür çeşitliliği', 'farklı dönemler'] };
}
export function materiallyChanged(previous: PreferenceProfile, next: PreferenceProfile) {
  const before = new Map(previous.rating_snapshot);
  const after = new Map(next.rating_snapshot);
  const changed = [...new Set([...before.keys(), ...after.keys()])].filter(id => before.get(id) !== after.get(id)).length;
  return changed >= 5 || (next.rated_movie_count >= 5 && JSON.stringify([...previous.preferred_genres].sort()) !== JSON.stringify([...next.preferred_genres].sort()));
}
export function promptProfile(profile: PreferenceProfile) {
  const { rating_snapshot: _snapshot, ...summary } = profile;
  return { ...summary, genre_signals: summary.genre_signals.slice(0, 20) };
}
