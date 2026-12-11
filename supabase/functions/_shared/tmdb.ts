export const TMDB_API_BASE_URL = 'https://api.themoviedb.org/3';
export const TMDB_TIMEOUT_MS = 15_000;

export type TmdbLanguage = 'tr-TR' | 'en-US';

export type TmdbApiErrorCode =
  | 'disabled'
  | 'missing_token'
  | 'invalid_movie_id'
  | 'invalid_language'
  | 'invalid_base_url'
  | 'timeout'
  | 'network_error'
  | 'invalid_json'
  | 'invalid_response'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'rate_limited'
  | 'server_error'
  | 'http_error';

export class TmdbApiError extends Error {
  readonly code: TmdbApiErrorCode;
  readonly status: number | null;
  readonly retryAfterSeconds: number | null;

  constructor(
    code: TmdbApiErrorCode,
    status: number | null = null,
    retryAfterSeconds: number | null = null,
  ) {
    super(code);
    this.name = 'TmdbApiError';
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export type TmdbConfiguration = {
  images: {
    base_url: string;
    secure_base_url: string;
    poster_sizes: string[];
    backdrop_sizes: string[];
  };
};

export type TmdbCredit = {
  id: number;
  name: string;
  department?: string;
  job?: string;
  character?: string;
};

export type TmdbMovieDetails = {
  id: number;
  title: string;
  original_title: string;
  overview: string;
  release_date: string;
  runtime: number | null;
  genres: Array<{ id: number; name: string }>;
  poster_path: string | null;
  backdrop_path: string | null;
  vote_average: number;
  vote_count: number;
  original_language: string;
  popularity: number;
  production_countries: Array<{ iso_3166_1: string; name: string }>;
  credits?: {
    cast: TmdbCredit[];
    crew: TmdbCredit[];
  };
};

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

function isSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function retryAfterSeconds(header: string | null, now = Date.now()): number | null {
  if (!header) return null;

  const seconds = Number(header.trim());
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(Math.floor(seconds), 3600);
  }

  const date = Date.parse(header);
  if (!Number.isFinite(date)) return null;
  return Math.min(Math.max(Math.ceil((date - now) / 1000), 0), 3600);
}

function validateConfiguration(value: unknown): TmdbConfiguration | null {
  if (!isRecord(value) || !isRecord(value.images)) return null;
  const images = value.images;

  if (
    typeof images.base_url !== 'string' ||
    typeof images.secure_base_url !== 'string' ||
    !isStringArray(images.poster_sizes) ||
    !isStringArray(images.backdrop_sizes)
  ) {
    return null;
  }

  return {
    images: {
      base_url: images.base_url,
      secure_base_url: images.secure_base_url,
      poster_sizes: images.poster_sizes,
      backdrop_sizes: images.backdrop_sizes,
    },
  };
}

function validateCredits(value: unknown): TmdbMovieDetails['credits'] | undefined {
  if (!isRecord(value)) return undefined;
  const cast = Array.isArray(value.cast) ? value.cast : [];
  const crew = Array.isArray(value.crew) ? value.crew : [];

  const normalize = (items: unknown[]): TmdbCredit[] => items
    .filter(isRecord)
    .map((item) => {
      const id = item.id;
      const name = item.name;
      if (!isSafeInteger(id) || typeof name !== 'string') return null;
      return {
        id,
        name,
        ...(typeof item.department === 'string' ? { department: item.department } : {}),
        ...(typeof item.job === 'string' ? { job: item.job } : {}),
        ...(typeof item.character === 'string' ? { character: item.character } : {}),
      };
    })
    .filter((item): item is TmdbCredit => item !== null);

  return { cast: normalize(cast), crew: normalize(crew) };
}

function validateMovieDetails(value: unknown, expectedId: number): TmdbMovieDetails | null {
  if (!isRecord(value) || value.id !== expectedId) return null;
  if (
    typeof value.title !== 'string' ||
    typeof value.original_title !== 'string' ||
    typeof value.overview !== 'string' ||
    typeof value.release_date !== 'string' ||
    (value.runtime !== null && !isSafeInteger(value.runtime)) ||
    !Array.isArray(value.genres) ||
    (value.poster_path !== null && typeof value.poster_path !== 'string') ||
    (value.backdrop_path !== null && typeof value.backdrop_path !== 'string') ||
    typeof value.vote_average !== 'number' ||
    typeof value.vote_count !== 'number' ||
    typeof value.original_language !== 'string' ||
    typeof value.popularity !== 'number'
  ) {
    return null;
  }

  const genres = value.genres
    .filter(isRecord)
    .map((genre) => {
      const id = genre.id;
      const name = genre.name;
      return isSafeInteger(id) && typeof name === 'string'
        ? { id, name }
        : null;
    })
    .filter((genre): genre is { id: number; name: string } => genre !== null);

  return {
    id: value.id,
    title: value.title,
    original_title: value.original_title,
    overview: value.overview,
    release_date: value.release_date,
    runtime: value.runtime,
    genres,
    poster_path: value.poster_path,
    backdrop_path: value.backdrop_path,
    vote_average: value.vote_average,
    vote_count: value.vote_count,
    original_language: value.original_language,
    popularity: value.popularity,
    production_countries: Array.isArray(value.production_countries)
      ? value.production_countries.filter(isRecord).map((country) => ({
        iso_3166_1: typeof country.iso_3166_1 === 'string' ? country.iso_3166_1 : '',
        name: typeof country.name === 'string' ? country.name : '',
      })).filter((country) => country.iso_3166_1 && country.name)
      : [],
    credits: validateCredits(value.credits),
  };
}

export function createTmdbClient(options: {
  token?: string;
  enabled?: boolean;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  baseUrl?: string;
}) {
  const token = options.token?.trim() ?? '';
  const denoEnv = (globalThis as typeof globalThis & {
    Deno?: { env?: { get(name: string): string | undefined } };
  }).Deno?.env?.get('TMDB_ENABLED');
  const enabled = options.enabled ?? denoEnv?.toLowerCase() === 'true';
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? TMDB_TIMEOUT_MS;
  const baseUrl = options.baseUrl ?? TMDB_API_BASE_URL;

  async function request<T>(path: string, validate: (value: unknown) => T | null): Promise<T> {
    if (!enabled) throw new TmdbApiError('disabled');
    if (!token) throw new TmdbApiError('missing_token');
    if (baseUrl !== TMDB_API_BASE_URL || !baseUrl.startsWith('https://')) {
      throw new TmdbApiError('invalid_base_url');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      let response: Response;
      try {
        response = await fetchImpl(`${baseUrl}${path}`, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
          },
          signal: controller.signal,
        });
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') {
          throw new TmdbApiError('timeout');
        }
        throw new TmdbApiError('network_error');
      }

      let bodyText: string;
      try {
        bodyText = await response.text();
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') {
          throw new TmdbApiError('timeout');
        }
        throw new TmdbApiError('network_error');
      }

      if (!response.ok) {
        if (response.status === 401) throw new TmdbApiError('unauthorized', 401);
        if (response.status === 403) throw new TmdbApiError('forbidden', 403);
        if (response.status === 404) throw new TmdbApiError('not_found', 404);
        if (response.status === 429) {
          throw new TmdbApiError('rate_limited', 429, retryAfterSeconds(response.headers.get('retry-after')));
        }
        if (response.status >= 500) throw new TmdbApiError('server_error', response.status);
        throw new TmdbApiError('http_error', response.status);
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(bodyText);
      } catch {
        throw new TmdbApiError('invalid_json', response.status);
      }

      const validated = validate(parsed);
      if (validated === null) throw new TmdbApiError('invalid_response', response.status);
      return validated;
    } finally {
      clearTimeout(timeout);
    }
  }

  return {
    getConfiguration: () => request('/configuration', validateConfiguration),
    getMovieDetails: (tmdbId: number, language: TmdbLanguage = 'tr-TR') => {
      if (!isSafeInteger(tmdbId) || tmdbId <= 0) {
        return Promise.reject(new TmdbApiError('invalid_movie_id'));
      }
      if (language !== 'tr-TR' && language !== 'en-US') {
        return Promise.reject(new TmdbApiError('invalid_language'));
      }

      const query = new URLSearchParams({
        language,
        append_to_response: 'credits',
      });
      return request(`/movie/${tmdbId}?${query.toString()}`, (value) => validateMovieDetails(value, tmdbId));
    },
  };
}
