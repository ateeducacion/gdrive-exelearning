import { describe, expect, it } from 'vitest';
import { hasRemoteRevisionChanged, parseDriveState } from './drive-state';

describe('parseDriveState', () => {
  it('accepts an open state with ids and resource keys', () => {
    const state = encodeURIComponent(
      JSON.stringify({
        action: 'open',
        ids: ['abc'],
        resourceKeys: { abc: 'rk' },
        userId: 'user',
      }),
    );

    expect(parseDriveState(state)).toEqual({
      action: 'open',
      ids: ['abc'],
      resourceKeys: { abc: 'rk' },
      userId: 'user',
    });
  });

  it('rejects an open state without file ids', () => {
    expect(() =>
      parseDriveState(JSON.stringify({ action: 'open', ids: [] })),
    ).toThrow('at least one file id');
  });
});

describe('hasRemoteRevisionChanged', () => {
  it('distinguishes content changes from the thumbnail update', () => {
    const saved = { version: '2', headRevisionId: 'v1' };
    expect(
      hasRemoteRevisionChanged(saved, { version: '3', headRevisionId: 'v1' }),
    ).toBe(false);
    expect(
      hasRemoteRevisionChanged(saved, { version: '3', headRevisionId: 'v2' }),
    ).toBe(true);
  });

  it('falls back to the available revision fields on both sides', () => {
    const saved = {
      headRevisionId: 'v1',
      version: '2',
      modifiedTime: '2026-01-01T00:00:00Z',
    };
    expect(hasRemoteRevisionChanged(saved, { version: '3' })).toBe(true);
    expect(
      hasRemoteRevisionChanged(saved, { modifiedTime: '2026-01-02T00:00:00Z' }),
    ).toBe(true);
    expect(
      hasRemoteRevisionChanged(saved, { modifiedTime: saved.modifiedTime }),
    ).toBe(false);
  });

  it('compares Drive versions before modified time', () => {
    expect(
      hasRemoteRevisionChanged(
        { version: '1', modifiedTime: 'a' },
        { version: '2', modifiedTime: 'a' },
      ),
    ).toBe(true);
  });
});
