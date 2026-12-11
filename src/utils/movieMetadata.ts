export type MovieMetadata = {
  title?: string;
  title_tr?: string;
  title_en?: string;
  original_title?: string;
  overview?: string;
  overview_tr?: string;
  overview_en?: string;
  overview_language?: 'tr-TR' | 'en-US' | string;
  release_date?: string;
  runtime?: number;
  director?: string;
  cast?: string[];
  poster_path?: string;
  backdrop_path?: string;
  vote_average?: number;
  vote_count?: number;
  original_language?: string;
  popularity?: number;
  genres?: string[];
  production_countries?: string[];
  image_source?: 'tmdb';
  image_license?: string;
  image_author?: string;
  image_source_url?: string;
  metadata_updated_at?: string;
};

export type TmdbMetadataResponse = {
  title?: unknown;
  original_title?: unknown;
  overview?: unknown;
  overview_tr?: unknown;
  overview_en?: unknown;
  overview_language?: unknown;
  release_date?: unknown;
  runtime?: unknown;
  poster_path?: unknown;
  backdrop_path?: unknown;
  vote_average?: unknown;
  vote_count?: unknown;
  original_language?: unknown;
  popularity?: unknown;
  genres?: unknown;
  production_countries?: unknown;
  credits?: { crew?: unknown; cast?: unknown } | null;
};

const TMDB_IMAGE_BASE_URL = 'https://image.tmdb.org/t/p';
const TMDB_IMAGE_SIZES = new Set(['w185', 'w342', 'w500', 'w780', 'w1280', 'original']);

export function tmdbImageUrl(path: unknown, size = 'w500'): string | null {
  if (typeof path !== 'string' || !/^\/[A-Za-z0-9_./-]+$/.test(path) || !TMDB_IMAGE_SIZES.has(size)) return null;
  return `${TMDB_IMAGE_BASE_URL}/${size}${path}`;
}

type MovieWithMetadata = { metadata?: Record<string, unknown> | null };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  return normalized ? normalized.slice(0, maxLength) : undefined;
}

function positiveNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function positiveInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function stringArray(value: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === 'string')
    .map((item) => text(item, maxLength)).filter((item): item is string => Boolean(item)))].slice(0, maxItems);
}

function isoDate(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? undefined : value;
}

function directorFromCredits(value: unknown): string | undefined {
  if (!Array.isArray(value)) return undefined;
  const director = value.find((crew) => isRecord(crew)
    && crew.job === 'Director'
    && text(crew.name, 120));
  return isRecord(director) ? text(director.name, 120) : undefined;
}

function castFromCredits(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return stringArray(value.map((item) => isRecord(item) ? item.name : undefined), 3, 120);
}

function preferredOverview(source: TmdbMetadataResponse): { value?: string; language?: string } {
  const turkish = text(source.overview_tr, 2_000);
  if (turkish) return { value: turkish, language: 'tr-TR' };
  const english = text(source.overview_en, 2_000);
  if (english) return { value: english, language: 'en-US' };
  const overview = text(source.overview, 2_000);
  if (overview) return { value: overview, language: text(source.overview_language, 20) };
  return {};
}

/** Converts only approved TMDB fields; raw credits and unknown fields are discarded. */
export function normalizeTmdbMetadata(source: unknown): MovieMetadata | null {
  if (!isRecord(source)) return null;
  const input = source as TmdbMetadataResponse;
  const result: MovieMetadata = {};
  const originalTitle = text(input.original_title, 500);
  const title = text(input.title, 500);
  const overview = preferredOverview(input);
  if (originalTitle) result.original_title = originalTitle;
  if (title) result.title = title;
  const overviewTr = text(input.overview_tr, 2_000);
  const overviewEn = text(input.overview_en, 2_000);
  if (overviewTr) result.overview_tr = overviewTr;
  if (overviewEn) result.overview_en = overviewEn;
  if (overview.value) result.overview = overview.value;
  if (overview.language) result.overview_language = overview.language;

  const releaseDate = isoDate(input.release_date);
  if (releaseDate) result.release_date = releaseDate;
  const runtime = positiveInteger(input.runtime);
  if (runtime !== undefined && runtime <= 1_440) result.runtime = runtime;
  const director = directorFromCredits(input.credits?.crew);
  if (director) result.director = director;
  const cast = castFromCredits(input.credits?.cast);
  if (cast.length) result.cast = cast;

  const posterPath = text(input.poster_path, 300);
  if (posterPath?.startsWith('/')) result.poster_path = posterPath;
  const backdropPath = text(input.backdrop_path, 300);
  if (backdropPath?.startsWith('/')) result.backdrop_path = backdropPath;
  const voteAverage = positiveNumber(input.vote_average);
  if (voteAverage !== undefined && voteAverage <= 10) result.vote_average = voteAverage;
  const voteCount = positiveInteger(input.vote_count);
  if (voteCount !== undefined) result.vote_count = voteCount;
  const originalLanguage = text(input.original_language, 20);
  if (originalLanguage) result.original_language = originalLanguage;
  const popularity = positiveNumber(input.popularity);
  if (popularity !== undefined) result.popularity = popularity;
  const genres = stringArray(input.genres, 10, 80);
  if (genres.length > 0) result.genres = genres;
  const countries = stringArray(input.production_countries, 20, 80);
  if (countries.length > 0) result.production_countries = countries;
  return Object.keys(result).length > 0 ? result : null;
}

export function mergeTmdbMetadata(
  existing: Record<string, unknown> | null | undefined,
  source: unknown,
  updatedAt = new Date().toISOString(),
): Record<string, unknown> | null {
  const normalized = normalizeTmdbMetadata(source);
  if (!normalized) return existing && isRecord(existing) ? { ...existing } : null;
  return { ...(existing && isRecord(existing) ? existing : {}), ...normalized, metadata_updated_at: updatedAt };
}

export function metadataValue(movie: MovieWithMetadata, keys: string[]) {
  const metadata = movie.metadata && isRecord(movie.metadata) ? movie.metadata : {};
  for (const key of keys) {
    const value = metadata[key];
    if (value !== null && value !== undefined && value !== '') return value;
  }
  return null;
}

export function metadataNumber(movie: MovieWithMetadata, keys: string[]) {
  const value = metadataValue(movie, keys);
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function metadataOverview(movie: MovieWithMetadata) {
  const metadata = movie.metadata && isRecord(movie.metadata) ? movie.metadata : {};
  const turkish = text(metadata.overview_tr, 2_000);
  if (turkish) return turkish;
  const overviewLanguage = text(metadata.overview_language, 32)?.toLowerCase();
  const overview = text(metadata.overview, 2_000);
  return overview && overviewLanguage?.startsWith('tr') ? overview : null;
}
