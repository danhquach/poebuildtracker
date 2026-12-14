import { describe, expect, it } from 'vitest';
import { updateBanner } from '../../src/renderer/format';

describe('updateBanner', () => {
  it.each([
    [undefined, undefined],
    [{ state: 'checking' }, { text: 'Checking for updates…' }],
    [{ state: 'latest' }, { text: 'You have the latest version (v0.3.0).' }],
    [{ state: 'failed' }, { text: "Couldn't check for updates. Try again later." }],
    [{ state: 'available', version: '0.3.1', url: 'u' }, { text: 'v0.3.1 is available (you have v0.3.0)', button: 'Download' }],
    [{ state: 'downloading', version: '0.3.1', percent: 42 }, { text: 'Downloading v0.3.1… 42%' }],
    [{ state: 'ready', version: '0.3.1' }, { text: 'v0.3.1 is ready to install', button: 'Restart to update' }],
  ] as const)('%j', (s, want) => expect(updateBanner(s as never, '0.3.0')).toEqual(want));
});
