import { t } from '../i18n';
import type { DriveFileMetadata } from './drive-api';

export type DriveOpenState = {
  action: 'open';
  ids: string[];
  resourceKeys?: Record<string, string>;
  userId?: string;
};

export type DriveCreateState = {
  action: 'create';
  folderId?: string;
  folderResourceKey?: string;
  userId?: string;
};

export type DriveState = DriveOpenState | DriveCreateState;

type Revision = Pick<
  DriveFileMetadata,
  'headRevisionId' | 'modifiedTime' | 'version'
>;

export function hasRemoteRevisionChanged(
  local: Revision,
  remote: Revision,
): boolean {
  // Drive bumps the file version without the ELPX changing: after a thumbnail
  // update, and by itself seconds after creating a file. So the version is
  // never compared. A new upload's answer has no headRevisionId yet.
  if (local.headRevisionId && remote.headRevisionId) {
    return local.headRevisionId !== remote.headRevisionId;
  }

  if (local.modifiedTime && remote.modifiedTime) {
    return Date.parse(remote.modifiedTime) > Date.parse(local.modifiedTime);
  }

  return false;
}

/**
 * Reconstruct a {@link DriveState} from the current page query string.
 *
 * Drive sends `?state=<JSON>` on the very first navigation, but {@link
 * cleanOpenUrl} / {@link cleanCreateUrl} rewrite that to a compact
 * `?fileId=…&userId=…` (open) or `?folderId=…&userId=…` (create) so the
 * address bar stays readable. A page refresh after that point would
 * otherwise lose the state entirely; we treat the compact form as a
 * lossy round-trip of the original instead.
 */
export function parseDriveStateFromParams(
  params: URLSearchParams,
  expectedAction: 'open' | 'create',
): DriveState {
  const rawState = params.get('state');
  if (rawState) {
    return parseDriveState(rawState);
  }

  const userId = params.get('userId') ?? undefined;
  if (expectedAction === 'open') {
    const fileId = params.get('fileId');
    if (fileId) {
      return { action: 'open', ids: [fileId], userId };
    }
  } else {
    const folderId = params.get('folderId') ?? undefined;
    return { action: 'create', folderId, userId };
  }

  throw new Error(t('error.missingState'));
}

export function parseDriveState(rawState: string | null): DriveState {
  if (!rawState) {
    throw new Error(t('error.missingState'));
  }

  const parsed = JSON.parse(decodeURIComponent(rawState)) as unknown;

  if (!isRecord(parsed) || typeof parsed.action !== 'string') {
    throw new Error(t('error.invalidState'));
  }

  if (parsed.action === 'open') {
    if (!Array.isArray(parsed.ids) || parsed.ids.length === 0) {
      throw new Error(t('error.stateNoIds'));
    }

    return {
      action: 'open',
      ids: parsed.ids.map(id => {
        if (typeof id !== 'string') {
          throw new Error(t('error.stateIdsStrings'));
        }
        return id;
      }),
      resourceKeys: parseResourceKeys(parsed.resourceKeys),
      userId: typeof parsed.userId === 'string' ? parsed.userId : undefined,
    };
  }

  if (parsed.action === 'create') {
    return {
      action: 'create',
      folderId:
        typeof parsed.folderId === 'string' ? parsed.folderId : undefined,
      folderResourceKey:
        typeof parsed.folderResourceKey === 'string'
          ? parsed.folderResourceKey
          : undefined,
      userId: typeof parsed.userId === 'string' ? parsed.userId : undefined,
    };
  }

  throw new Error(`Unsupported Google Drive action "${parsed.action}".`);
}

function parseResourceKeys(value: unknown): Record<string, string> | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (!isRecord(value)) {
    throw new Error(t('error.resourceKeysObject'));
  }

  const resourceKeys: Record<string, string> = {};
  for (const [fileId, resourceKey] of Object.entries(value)) {
    if (typeof resourceKey !== 'string') {
      throw new Error(t('error.resourceKeysStrings'));
    }
    resourceKeys[fileId] = resourceKey;
  }

  return resourceKeys;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
