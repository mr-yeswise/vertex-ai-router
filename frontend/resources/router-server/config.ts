import type { PromptConfig } from './interface';

/**
 * Runtime configuration for the Router Studio UI.
 *
 * The model id here is only the UI's default: every request still carries its
 * own `model` field, and the router accepts any `gemini-*` id. Change it if you
 * want the Studio to open on a different model.
 */
export const runtimeConfig: PromptConfig = {
  model: 'google/gemini-4-argon',
  generationConfig: {
    temperature: 0.7,
    topP: 0.95,
    maxOutputTokens: 8192,
  },
};
