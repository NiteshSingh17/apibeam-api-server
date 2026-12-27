import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  ProviderConfigService,
  validateProviderConfig,
} from './provider-config.service';

const shipped = () =>
  JSON.parse(
    readFileSync(join(__dirname, '../../config/providers.json'), 'utf8'),
  );

describe('provider config', () => {
  it('accepts the shipped config', () => {
    expect(() => validateProviderConfig(shipped())).not.toThrow();
  });

  it.each([
    ['missing provider', (c: any) => delete c.providers.claude],
    ['empty list', (c: any) => (c.providers.zai.selectors.input = [])],
    ['http URL', (c: any) => (c.providers.zai.urls.newChat = 'http://x.com')],
    ['unknown parser', (c: any) => (c.providers.zai.parser = 'cloud')],
  ])('rejects a config with %s', (_name, breakIt) => {
    const config = shipped();
    breakIt(config);
    expect(() => validateProviderConfig(config)).toThrow();
  });

  it('announces valid edits and keeps the last good config', () => {
    const dir = mkdtempSync(join(tmpdir(), 'apibeam-'));
    const path = join(dir, 'providers.json');
    process.env.PROVIDER_CONFIG_PATH = path;
    try {
      writeFileSync(path, JSON.stringify(shipped()));
      const service = new ProviderConfigService();
      const listener = jest.fn();
      service.reload();
      service.onChange(listener);

      writeFileSync(path, '{ broken');
      service.reload();
      expect(service.get().version).toBe(1);
      expect(listener).not.toHaveBeenCalled();

      writeFileSync(path, JSON.stringify({ ...shipped(), version: 2 }));
      service.reload();
      expect(service.get().version).toBe(2);
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      delete process.env.PROVIDER_CONFIG_PATH;
      rmSync(dir, { recursive: true });
    }
  });
});
