export const SUPPORTED_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export function isSupportedGeminiModel(model: string) {
  return model === SUPPORTED_GEMINI_MODEL;
}

export function isAiEnabledFlag(value: string | undefined) {
  return value?.toLowerCase() === 'true';
}

export function isSyntheticTestUser(configuredUserId: string | undefined, userId: string) {
  return typeof configuredUserId === 'string'
    && configuredUserId.trim().length > 0
    && configuredUserId.trim() === userId;
}
