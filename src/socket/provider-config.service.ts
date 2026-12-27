import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { readFileSync, unwatchFile, watchFile } from 'fs';
import { resolve } from 'path';

export interface ProviderSettings {
  urls: { newChat: string; temporaryChat: string };
  selectors: Record<string, string[]>;
  labels?: Record<string, string[]>;
  parser: 'local' | 'server';
}

export interface ProviderConfig {
  version: number;
  providers: Record<string, ProviderSettings>;
}

export const PROVIDERS = ['chatgpt', 'claude', 'gemini', 'zai', 'deepseek'];
const REQUIRED_SELECTORS = ['input', 'sendButton'];
const WATCH_INTERVAL_MS = 5000;

const isObject = (value: unknown): value is Record<string, any> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isTextList = (value: unknown) =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every((item) => typeof item === 'string' && item.trim() !== '');

export function validateProviderConfig(config: any): ProviderConfig {
  if (!isObject(config) || !Number.isInteger(config.version)) {
    throw new Error('"version" must be a whole number');
  }
  if (!isObject(config.providers)) {
    throw new Error('"providers" is missing');
  }
  for (const name of PROVIDERS) {
    if (!isObject(config.providers[name])) {
      throw new Error(`provider "${name}" is missing`);
    }
  }
  for (const [name, provider] of Object.entries(config.providers)) {
    if (!isObject(provider)) throw new Error(`${name} must be an object`);
    for (const key of ['newChat', 'temporaryChat']) {
      const url = provider.urls?.[key];
      if (typeof url !== 'string' || !url.startsWith('https://')) {
        throw new Error(`${name}.urls.${key} must be an https URL`);
      }
    }
    for (const key of REQUIRED_SELECTORS) {
      if (!provider.selectors?.[key]) {
        throw new Error(`${name}.selectors.${key} is missing`);
      }
    }
    for (const group of ['selectors', 'labels']) {
      for (const [key, list] of Object.entries(provider[group] ?? {})) {
        if (!isTextList(list)) {
          throw new Error(`${name}.${group}.${key} must be a list of text`);
        }
      }
    }
    if (provider.parser !== 'local' && provider.parser !== 'server') {
      throw new Error(`${name}.parser must be "local" or "server"`);
    }
  }
  return config as ProviderConfig;
}

@Injectable()
export class ProviderConfigService implements OnModuleInit, OnModuleDestroy {
  private readonly path = resolve(
    process.env.PROVIDER_CONFIG_PATH || 'config/providers.json',
  );
  private raw = '';
  private config: ProviderConfig | null = null;
  private listener: (config: ProviderConfig) => void = () => undefined;

  onModuleInit() {
    this.reload();
    watchFile(
      this.path,
      { interval: WATCH_INTERVAL_MS, persistent: false },
      () => this.reload(),
    );
  }

  onModuleDestroy() {
    unwatchFile(this.path);
  }

  get(): ProviderConfig | null {
    return this.config;
  }

  onChange(listener: (config: ProviderConfig) => void) {
    this.listener = listener;
  }

  reload() {
    try {
      const raw = readFileSync(this.path, 'utf8');
      if (raw === this.raw) return;
      this.config = validateProviderConfig(JSON.parse(raw));
      this.raw = raw;
    } catch {
      return;
    }
    this.listener(this.config);
  }
}
