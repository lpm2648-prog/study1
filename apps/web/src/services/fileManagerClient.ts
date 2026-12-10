export interface SharedFolder {
  id: string;
  name: string;
  parentFolderId: string | null;
  branchId?: string | null;
  ownerUserId: string;
  createdAt: string;
  updatedAt: string;
  sharedBatchIds?: string[];
  sharedCourseIds?: string[];
  deletedAt?: string | null;
}

export interface SharedFile {
  id: string;
  folderId: string | null;
  originalFileName: string;
  mimeType: string;
  fileSizeBytes: number;
  ownerUserId: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

export interface FileManagerBatch {
  id: string;
  name: string;
  classLevel?: string | null;
  courseId?: string | null;
  courseName?: string | null;
}

export interface FileManagerCurriculum {
  id: string;
  name: string;
}

export class FileManagerApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'FileManagerApiError';
  }
}

export const isFileManagerUnauthorized = (error: unknown): boolean =>
  error instanceof FileManagerApiError && error.status === 401;

const responseError = (payload: unknown, fallback: string): string =>
  typeof payload === 'object' &&
  payload !== null &&
  'error' in payload &&
  typeof payload.error === 'string'
    ? payload.error
    : fallback;

const responseException = (
  response: Response,
  payload: unknown,
  fallback: string,
): FileManagerApiError =>
  new FileManagerApiError(responseError(payload, fallback), response.status);

const parseArray = <T,>(
  value: unknown,
  isRecord: (item: unknown) => item is T,
  error: string,
): T[] => {
  if (!Array.isArray(value) || !value.every(isRecord)) throw new Error(error);
  return value;
};

const isFolder = (value: unknown): value is SharedFolder =>
  typeof value === 'object' &&
  value !== null &&
  'id' in value && typeof value.id === 'string' &&
  'name' in value && typeof value.name === 'string' &&
  'ownerUserId' in value && typeof value.ownerUserId === 'string' &&
  'createdAt' in value && typeof value.createdAt === 'string' &&
  'updatedAt' in value && typeof value.updatedAt === 'string' &&
  'parentFolderId' in value &&
  (typeof value.parentFolderId === 'string' || value.parentFolderId === null) &&
  (!('branchId' in value) || typeof value.branchId === 'string' || value.branchId === null) &&
  (!('sharedBatchIds' in value) ||
    (Array.isArray(value.sharedBatchIds) && value.sharedBatchIds.every((id) => typeof id === 'string'))) &&
  (!('sharedCourseIds' in value) ||
    (Array.isArray(value.sharedCourseIds) && value.sharedCourseIds.every((id) => typeof id === 'string')));

const isFile = (value: unknown): value is SharedFile =>
  typeof value === 'object' &&
  value !== null &&
  'id' in value && typeof value.id === 'string' &&
  'originalFileName' in value && typeof value.originalFileName === 'string' &&
  'mimeType' in value && typeof value.mimeType === 'string' &&
  'fileSizeBytes' in value && typeof value.fileSizeBytes === 'number' &&
  'ownerUserId' in value && typeof value.ownerUserId === 'string' &&
  'createdAt' in value && typeof value.createdAt === 'string' &&
  'updatedAt' in value && typeof value.updatedAt === 'string' &&
  'folderId' in value &&
  (typeof value.folderId === 'string' || value.folderId === null);

const isBatch = (value: unknown): value is FileManagerBatch =>
  typeof value === 'object' &&
  value !== null &&
  'id' in value && typeof value.id === 'string' &&
  'name' in value && typeof value.name === 'string' &&
  (!('classLevel' in value) ||
    value.classLevel === null ||
    typeof value.classLevel === 'string') &&
  (!('courseId' in value) ||
    value.courseId === null ||
    typeof value.courseId === 'string') &&
  (!('courseName' in value) ||
    value.courseName === null ||
    typeof value.courseName === 'string');

const isCurriculum = (value: unknown): value is FileManagerCurriculum =>
  typeof value === 'object' &&
  value !== null &&
  'id' in value && typeof value.id === 'string' &&
  'name' in value && typeof value.name === 'string';

export const loadSharedFolders = async (scope?: 'trash'): Promise<SharedFolder[]> => {
  const query = scope === 'trash' ? '?scope=trash' : '';
  const response = await fetch(`/api/files/folders${query}`, { credentials: 'same-origin' });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw responseException(response, payload, 'Could not load folders.');
  return parseArray(payload, isFolder, 'The server returned invalid folder data.');
};

export const loadSharedFiles = async (scope?: 'trash'): Promise<SharedFile[]> => {
  const query = scope === 'trash' ? '?scope=trash' : '';
  const response = await fetch(`/api/files${query}`, { credentials: 'same-origin' });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw responseException(response, payload, 'Could not load files.');
  return parseArray(payload, isFile, 'The server returned invalid file data.');
};

export const loadAuthorizedFileBatches = async (): Promise<FileManagerBatch[]> => {
  const response = await fetch('/api/batches', {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw responseException(response, payload, 'Could not load your authorized classes.');
  }
  return parseArray(payload, isBatch, 'The server returned invalid class data.');
};

export const loadFileManagerCurricula = async (): Promise<FileManagerCurriculum[]> => {
  const response = await fetch('/api/courses', { credentials: 'same-origin' });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw responseException(response, payload, 'Could not load curricula.');
  }
  return parseArray(payload, isCurriculum, 'The server returned invalid curriculum data.');
};

export const createSharedFolder = async (
  name: string,
  parentFolderId: string | null,
  batchId?: string,
  courseId?: string,
): Promise<void> => {
  const response = await fetch('/api/files/folders', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      ...(parentFolderId ? { parentFolderId } : {}),
      ...(batchId ? { batchId } : {}),
      ...(courseId ? { courseId } : {}),
    }),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw responseException(response, payload, 'Could not create the folder.');
};

export const deleteSharedFolder = async (folderId: string): Promise<void> => {
  const response = await fetch(`/api/files/folders/${encodeURIComponent(folderId)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  });
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    throw responseException(response, payload, 'Could not delete this folder.');
  }
};
export const updateSharedFolder = async (
  folderId: string,
  updates: { name?: string; parentFolderId?: string | null },
): Promise<void> => {
  const response = await fetch(`/api/files/folders/${encodeURIComponent(folderId)}`, {
    method: 'PATCH',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw responseException(response, payload, 'Could not update this folder.');
};
export const restoreSharedFolder = async (folderId: string): Promise<void> => {
  const response = await fetch(`/api/files/folders/${encodeURIComponent(folderId)}/restore`, {
    method: 'POST',
    credentials: 'same-origin',
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw responseException(response, payload, 'Could not restore this folder.');
};
export const deleteSharedFile = async (fileId: string): Promise<void> => {
  const response = await fetch(`/api/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  });
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    throw responseException(response, payload, 'Could not delete this file.');
  }
};
export const updateSharedFile = async (
  fileId: string,
  updates: { name?: string; folderId?: string | null },
): Promise<void> => {
  const response = await fetch(`/api/files/${encodeURIComponent(fileId)}`, {
    method: 'PATCH',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw responseException(response, payload, 'Could not update this file.');
};
export const restoreSharedFile = async (fileId: string): Promise<void> => {
  const response = await fetch(`/api/files/${encodeURIComponent(fileId)}/restore`, {
    method: 'POST',
    credentials: 'same-origin',
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw responseException(response, payload, 'Could not restore this file.');
};

export const uploadSharedFile = (
  file: File,
  folderId: string | null,
  onProgress: (progress: number) => void,
): Promise<void> =>
  new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', '/api/files/upload');
    request.withCredentials = true;
    request.setRequestHeader('Content-Type', 'application/octet-stream');
    request.setRequestHeader('X-File-Mime-Type', file.type || 'application/octet-stream');
    request.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    if (folderId) request.setRequestHeader('X-Folder-Id', folderId);

    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onerror = () => reject(new Error('Upload failed because the server could not be reached.'));
    request.onabort = () => reject(new Error('Upload was cancelled.'));
    request.onload = () => {
      let payload: unknown;
      try {
        payload = request.responseText ? JSON.parse(request.responseText) : null;
      } catch {
        reject(new Error('The server returned an invalid upload response.'));
        return;
      }
      if (request.status < 200 || request.status >= 300) {
        reject(new FileManagerApiError(
          responseError(payload, `Upload failed (HTTP ${request.status}).`),
          request.status,
        ));
        return;
      }
      resolve();
    };
    request.send(file);
  });

export const getSharedFileDownloadUrl = async (fileId: string): Promise<string> => {
  const response = await fetch(`/api/files/${encodeURIComponent(fileId)}/download`, {
    credentials: 'same-origin',
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw responseException(response, payload, 'Could not prepare this download.');
  }
  if (
    typeof payload !== 'object' ||
    payload === null ||
    !('url' in payload) ||
    typeof payload.url !== 'string'
  ) {
    throw new Error('The server returned an invalid download link.');
  }
  return payload.url;
};
