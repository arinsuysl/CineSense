type Metadata = Record<string, unknown>;

function record(value: unknown): value is Metadata {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, maxLength: number) {
  if (typeof value !== 'string') return undefined;
  const normalized = value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  return normalized ? normalized.slice(0, maxLength) : undefined;
}

function nonNegativeNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function nonNegativeInteger(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function stringArray(value: unknown, maxItems: number, maxLength: number) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === 'string')
    .map((item) => text(item, maxLength)).filter((item): item is string => Boolean(item)))].slice(0, maxItems);
}

function validDate(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  return Number.isNaN(new Date(`${value}T00:00:00Z`).getTime()) ? undefined : value;
}

function director(value: unknown) {
  if (!Array.isArray(value)) return undefined;
  const match = value.find((crew) => record(crew)
    && crew.job === 'Director'
    && text(crew.name, 120));
  return record(match) ? text(match.name, 120) : undefined;
}

function cast(value: unknown) {
  if (!Array.isArray(value)) return [];
  return stringArray(value.map((item) => record(item) ? item.name : undefined), 3, 120);
}

function overview(source: Metadata) {
  const tr = text(source.overview_tr, 2000);
  if (tr) return { value: tr, language: 'tr-TR' };
  const en = text(source.overview_en, 2000);
  if (en) return { value: en, language: 'en-US' };
  const fallback = text(source.overview, 2000);
  return fallback ? { value: fallback, language: text(source.overview_language, 20) } : {};
}

export function mergeTmdbMetadata(existing: unknown, source: unknown, updatedAt = new Date().toISOString()): Metadata | null {
  const current = record(existing) ? existing : {};
  if (!record(source)) return Object.keys(current).length ? { ...current } : null;
  const result: Metadata = {};
  const sourceOverview = overview(source);
  const originalTitle = text(source.original_title, 500);
  const title = text(source.title, 500);
  if (originalTitle) result.original_title = originalTitle;
  if (title) result.title = title;
  const trOverview = text(source.overview_tr, 2000);
  const enOverview = text(source.overview_en, 2000);
  if (trOverview) result.overview_tr = trOverview;
  if (enOverview) result.overview_en = enOverview;
  if (trOverview || !text(current.overview_tr, 2000)) {
    if (sourceOverview.value) result.overview = sourceOverview.value;
  }
  if (sourceOverview.language) result.overview_language = sourceOverview.language;
  const releaseDate = validDate(source.release_date);
  if (releaseDate) result.release_date = releaseDate;
  const runtime = nonNegativeInteger(source.runtime);
  if (runtime !== undefined && runtime <= 1440) result.runtime = runtime;
  const selectedDirector = director((source.credits as Metadata | null | undefined)?.crew);
  if (selectedDirector) result.director = selectedDirector;
  const selectedCast = cast((source.credits as Metadata | null | undefined)?.cast);
  if (selectedCast.length) result.cast = selectedCast;
  const poster = text(source.poster_path, 300);
  if (poster?.startsWith('/')) result.poster_path = poster;
  const backdrop = text(source.backdrop_path, 300);
  if (backdrop?.startsWith('/')) result.backdrop_path = backdrop;
  const voteAverage = nonNegativeNumber(source.vote_average);
  if (voteAverage !== undefined && voteAverage <= 10) result.vote_average = voteAverage;
  const voteCount = nonNegativeInteger(source.vote_count);
  if (voteCount !== undefined) result.vote_count = voteCount;
  const originalLanguage = text(source.original_language, 20);
  if (originalLanguage) result.original_language = originalLanguage;
  const popularity = nonNegativeNumber(source.popularity);
  if (popularity !== undefined) result.popularity = popularity;
  const genres = stringArray(source.genres, 10, 80);
  if (genres.length) result.genres = genres;
  const countries = stringArray(source.production_countries, 20, 80);
  if (countries.length) result.production_countries = countries;
  return Object.keys(result).length ? { ...current, ...result, metadata_updated_at: updatedAt } : { ...current };
}
