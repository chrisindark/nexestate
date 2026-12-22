import { buildSupabaseAdminHeaders } from './supabase-admin.util.js';

const STORAGE_DELETE_TIMEOUT_MS = 15_000;

export interface StorageObjectRef {
  bucketName: string;
  objectPath: string;
}

export function encodeStorageObjectPath(objectPath: string): string {
  return objectPath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

/**
 * Best-effort removal of Supabase Storage objects via the REST API using raw
 * slash-separated encoded paths (avoiding `%2F` double-encoding bugs).
 */
export async function deleteSupabaseStorageObjects(
  supabaseUrl: string,
  secretKey: string,
  objects: StorageObjectRef[],
): Promise<{ deletedCount: number; warnings: string[] }> {
  const baseUrl = supabaseUrl.replace(/\/+$/, '');
  const warnings: string[] = [];
  let deletedCount = 0;

  if (objects.length === 0) {
    return { deletedCount, warnings };
  }

  if (!baseUrl || !secretKey) {
    warnings.push(
      'SUPABASE_URL / SUPABASE_SECRET_KEY not configured; Storage files were not removed automatically.',
    );
    return { deletedCount, warnings };
  }

  const headers = buildSupabaseAdminHeaders(secretKey);

  for (const obj of objects) {
    if (!obj.bucketName || !obj.objectPath) continue;
    try {
      const response = await fetch(
        `${baseUrl}/storage/v1/object/${encodeURIComponent(obj.bucketName)}/${encodeStorageObjectPath(obj.objectPath)}`,
        {
          method: 'DELETE',
          headers,
          signal: AbortSignal.timeout(STORAGE_DELETE_TIMEOUT_MS),
        },
      );
      if (response.ok || response.status === 404) {
        deletedCount += 1;
      } else {
        const detail = await response.text().catch(() => '');
        warnings.push(
          `${obj.bucketName}/${obj.objectPath}: HTTP ${response.status}${detail ? ` ${detail.slice(0, 160)}` : ''}`,
        );
      }
    } catch (error) {
      warnings.push(
        `${obj.bucketName}/${obj.objectPath}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  return { deletedCount, warnings };
}
