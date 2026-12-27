import { BadRequestException } from '@nestjs/common';
import { PROVIDERS } from '../socket/provider-config.service';

export interface RequestOptions {
  provider?: string;
  temporary?: boolean;
  model?: string;
}

const MODEL_PROVIDERS: [RegExp, string][] = [
  [/^(chatgpt|gpt|o\d)/, 'chatgpt'],
  [/^claude/, 'claude'],
  [/^gemini/, 'gemini'],
  [/^(glm|zai)/, 'zai'],
  [/^deepseek/, 'deepseek'],
];

const readText = (query: Record<string, unknown>, name: string) => {
  const value = query[name];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new BadRequestException(`Send "${name}" only once in the URL.`);
  }
  return value.trim().replace(/\/$/, '');
};

export function readRequestOptions(
  query: Record<string, unknown>,
): RequestOptions {
  const options: RequestOptions = {};
  const names = PROVIDERS.join(', ');

  const model = readText(query, 'model');
  if (model) options.model = model;

  const provider = readText(query, 'provider')?.toLowerCase();
  if (provider !== undefined) {
    if (!PROVIDERS.includes(provider)) {
      throw new BadRequestException(
        `Unknown provider in the URL. Use one of: ${names}.`,
      );
    }
    options.provider = provider;
  } else if (model) {
    const match = MODEL_PROVIDERS.find(([p]) => p.test(model.toLowerCase()));
    if (!match) {
      throw new BadRequestException(
        `Can't tell which provider the model in the URL belongs to. Add provider with one of: ${names}.`,
      );
    }
    options.provider = match[1];
  }

  const temporary = readText(query, 'temporary')?.toLowerCase();
  if (temporary !== undefined) {
    if (['', 'true', '1'].includes(temporary)) options.temporary = true;
    else if (['false', '0'].includes(temporary)) options.temporary = false;
    else throw new BadRequestException('"temporary" must be true or false.');
  }

  return options;
}
