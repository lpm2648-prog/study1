import React, { useEffect, useMemo, useState } from 'react';
import type { UserRole } from '@highstudy/shared-types';
import {
  Archive,
  ArrowDownToLine,
  ChevronRight,
  Eye,
  File,
  FileImage,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  List,
  Music2,
  Presentation,
  Search,
  Video,
  LayoutGrid,
  MoreHorizontal,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  createSharedFolder,
  deleteSharedFolder,
  deleteSharedFile,
  getSharedFileDownloadUrl,
  isFileManagerUnauthorized,
  loadAuthorizedFileBatches,
  loadFileManagerCurricula,
  loadSharedFiles,
  loadSharedFolders,
  uploadSharedFile,
  restoreSharedFile,
  restoreSharedFolder,
  type FileManagerBatch,
  type FileManagerCurriculum,
  type SharedFile,
  type SharedFolder,
} from '../../services/fileManagerClient';

type FileScope = 'all' | 'mine' | 'shared' | 'recent' | 'trash';
type SortBy = 'name' | 'modified' | 'size';

interface FileManagerPageProps {
  role: UserRole;
  userId: string;
  onSessionExpired: () => void;
}

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};

const formatDate = (date: string): string => {
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime())
    ? 'Date unavailable'
    : parsed.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};

const fileIcon = (file: SharedFile) => {
  const mime = file.mimeType.toLowerCase();
  const extension = file.originalFileName.split('.').pop()?.toLowerCase();
  if (mime === 'application/pdf' || ['doc', 'docx', 'txt'].includes(extension || '')) return FileText;
  if (['xls', 'xlsx', 'csv'].includes(extension || '') || mime.includes('spreadsheet')) return FileSpreadsheet;
  if (['ppt', 'pptx'].includes(extension || '') || mime.includes('presentation')) return Presentation;
  if (mime.startsWith('image/')) return FileImage;
  if (mime.startsWith('video/')) return Video;
  if (mime.startsWith('audio/')) return Music2;
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(extension || '')) return Archive;
  return File;
};

export const FileManagerPage: React.FC<FileManagerPageProps> = ({
  role,
  userId,
  onSessionExpired,
}) => {
  const [folders, setFolders] = useState<SharedFolder[]>([]);
  const [files, setFiles] = useState<SharedFile[]>([]);
  const [batches, setBatches] = useState<FileManagerBatch[]>([]);
  const [batchErrorMessage, setBatchErrorMessage] = useState('');
  const [curricula, setCurricula] = useState<FileManagerCurriculum[]>([]);
  const [curriculaErrorMessage, setCurriculaErrorMessage] = useState('');
  const [scope, setScope] = useState<FileScope>(
    role === 'SUPER_ADMIN' ? 'all' : role === 'STUDENT' ? 'shared' : 'mine',
  );
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortBy>('name');
  const [isGrid, setIsGrid] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [notice, setNotice] = useState('');
  const [isFolderDialogOpen, setIsFolderDialogOpen] = useState(false);
  const [isClassUploadOpen, setIsClassUploadOpen] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [batchId, setBatchId] = useState('');
  const [classUploadCourseId, setClassUploadCourseId] = useState('');
  const [classUploadFile, setClassUploadFile] = useState<File | null>(null);
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [deletingFolderId, setDeletingFolderId] = useState<string | null>(null);

  const showRequestError = (error: unknown, fallback: string) => {
    if (isFileManagerUnauthorized(error)) {
      onSessionExpired();
      return;
    }
    setErrorMessage(error instanceof Error ? error.message : fallback);
  };

  const refresh = async (quiet = false) => {
    if (quiet) setIsRefreshing(true);
    else setIsLoading(true);
    setErrorMessage('');
    try {
      const [nextFolders, nextFiles] = await Promise.all([
        loadSharedFolders(scope === 'trash' ? 'trash' : undefined),
        loadSharedFiles(scope === 'trash' ? 'trash' : undefined),
      ]);
      setFolders(nextFolders);
      setFiles(nextFiles);
      if (['SUPER_ADMIN', 'BRANCH_ADMIN', 'TEACHER'].includes(role)) {
        try {
          setCurricula(await loadFileManagerCurricula());
          setCurriculaErrorMessage('');
        } catch (error) {
          if (isFileManagerUnauthorized(error)) throw error;
          setCurricula([]);
          setCurriculaErrorMessage(error instanceof Error ? error.message : 'Could not load curricula.');
        }
        try {
          setBatches(await loadAuthorizedFileBatches());
          setBatchErrorMessage('');
        } catch (error) {
          if (isFileManagerUnauthorized(error)) throw error;
          setBatches([]);
          setBatchErrorMessage(error instanceof Error ? error.message : 'Could not load your authorized classes.');
        }
      }
    } catch (error) {
      showRequestError(error, 'Could not load files.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, [role, scope]);

  const visibleFolders = useMemo(() => {
    if (scope === 'trash') return folders.filter((folder) =>
      search.trim() ? folder.name.toLowerCase().includes(search.trim().toLowerCase()) : true,
    ).sort((left, right) => left.name.localeCompare(right.name));
    let result = folders.filter((folder) => folder.parentFolderId === currentFolderId);
    if (currentFolderId === null && scope === 'mine') result = result.filter((folder) => folder.ownerUserId === userId);
    if (currentFolderId === null && scope === 'shared') result = result.filter((folder) => folder.ownerUserId !== userId);
    if (scope === 'recent') result = [];
    if (search.trim()) result = result.filter((folder) => folder.name.toLowerCase().includes(search.trim().toLowerCase()));
    return result.sort((left, right) => sortBy === 'modified'
      ? new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime()
      : left.name.localeCompare(right.name));
  }, [folders, currentFolderId, scope, userId, search, sortBy]);

  const visibleFiles = useMemo(() => {
    if (scope === 'trash') return files.filter((file) =>
      search.trim() ? file.originalFileName.toLowerCase().includes(search.trim().toLowerCase()) : true,
    ).sort((left, right) => left.originalFileName.localeCompare(right.originalFileName));
    let result = scope === 'recent'
      ? files
      : files.filter((file) => file.folderId === currentFolderId);
    if (currentFolderId === null && scope === 'mine') result = result.filter((file) => file.ownerUserId === userId);
    if (currentFolderId === null && scope === 'shared') result = result.filter((file) => file.ownerUserId !== userId);
    if (search.trim()) result = result.filter((file) => file.originalFileName.toLowerCase().includes(search.trim().toLowerCase()));
    return result.sort((left, right) => {
      if (sortBy === 'size') return right.fileSizeBytes - left.fileSizeBytes;
      if (sortBy === 'modified') return new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime();
      return left.originalFileName.localeCompare(right.originalFileName);
    });
  }, [files, currentFolderId, scope, userId, search, sortBy]);

  const pathFolders = useMemo(() => {
    const path: SharedFolder[] = [];
    let folder = folders.find((item) => item.id === currentFolderId);
    const seen = new Set<string>();
    while (folder && !seen.has(folder.id)) {
      seen.add(folder.id);
      path.unshift(folder);
      folder = folders.find((item) => item.id === folder?.parentFolderId);
    }
    return path;
  }, [folders, currentFolderId]);

  const scopeLabel = scope === 'mine'
    ? 'My Files'
    : scope === 'shared'
      ? 'Shared with Me'
      : scope === 'all'
        ? 'All Files'
      : scope === 'trash'
        ? 'Trash'
        : 'Recent Files';
  const canManageFiles = [
    'SUPER_ADMIN',
    'INSTITUTE_ADMIN',
    'BRANCH_ADMIN',
    'TEACHER',
    'STUDENT',
  ].includes(role);

  const canCreateBatchFolders = [
    'SUPER_ADMIN',
    'BRANCH_ADMIN',
    'TEACHER',
  ].includes(role);

  const folderCreateCanShare = canCreateBatchFolders &&
    currentFolderId === null && batches.length > 0;
  const canUploadByClass = canCreateBatchFolders &&
    curricula.length > 0;

  const openFolderDialog = async () => {
    setIsFolderDialogOpen(true);
    if (!canCreateBatchFolders) return;

    try {
      setBatches(await loadAuthorizedFileBatches());
      setBatchErrorMessage('');
    } catch (error) {
      if (isFileManagerUnauthorized(error)) {
        onSessionExpired();
        return;
      }
      setBatchErrorMessage(error instanceof Error ? error.message : 'Could not load your authorized classes.');
    }
  };

  const handleCreateFolder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!folderName.trim()) return;
    setIsCreatingFolder(true);
    setErrorMessage('');
    try {
      await createSharedFolder(folderName.trim(), currentFolderId, batchId || undefined);
      setFolderName('');
      setBatchId('');
      setIsFolderDialogOpen(false);
      setNotice('Folder created.');
      await refresh(true);
    } catch (error) {
      showRequestError(error, 'Could not create the folder.');
    } finally {
      setIsCreatingFolder(false);
    }
  };

  const handleUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setIsUploading(true);
    setUploadProgress(0);
    setNotice('');
    setErrorMessage('');
    try {
      await uploadSharedFile(file, currentFolderId, setUploadProgress);
      setNotice(`${file.name} uploaded.`);
      await refresh(true);
    } catch (error) {
      showRequestError(error, 'Could not upload this file.');
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
    }
  };

  const handleDeleteFolder = async (folder: SharedFolder) => {
    const confirmed = window.confirm(
      `Delete "${folder.name}" and everything inside it? Files will be removed from the file manager, but their stored data will be retained.`,
    );
    if (!confirmed) return;

    setDeletingFolderId(folder.id);
    setErrorMessage('');
    setNotice('');
    try {
      await deleteSharedFolder(folder.id);
      setNotice(`"${folder.name}" and its contents were deleted from the file manager.`);
      await refresh(true);
    } catch (error) {
      showRequestError(error, 'Could not delete this folder.');
    } finally {
      setDeletingFolderId(null);
    }
  };
  const handleDeleteFile = async (file: SharedFile) => {
    if (!window.confirm(`Move "${file.originalFileName}" to Trash?`)) return;
    setErrorMessage('');
    try {
      await deleteSharedFile(file.id);
      setNotice(`"${file.originalFileName}" moved to Trash.`);
      await refresh(true);
    } catch (error) {
      showRequestError(error, 'Could not delete this file.');
    }
  };
  const handleRestoreFolder = async (folder: SharedFolder) => {
    setErrorMessage('');
    try {
      await restoreSharedFolder(folder.id);
      setNotice(`"${folder.name}" restored.`);
      await refresh(true);
    } catch (error) {
      showRequestError(error, 'Could not restore this folder.');
    }
  };
  const handleRestoreFile = async (file: SharedFile) => {
    setErrorMessage('');
    try {
      await restoreSharedFile(file.id);
      setNotice(`"${file.originalFileName}" restored.`);
      await refresh(true);
    } catch (error) {
      showRequestError(error, 'Could not restore this file.');
    }
  };

  const handleClassUpload = async (event: React.FormEvent) => {
    event.preventDefault();
    const curriculum = curricula.find((item) => item.id === classUploadCourseId);
    if (!curriculum || !classUploadFile) {
      setErrorMessage('Select a curriculum and choose a file to upload.');
      return;
    }

    setIsUploading(true);
    setUploadProgress(0);
    setNotice('');
    setErrorMessage('');
    try {
      let classFolder = folders.find((folder) =>
        !folder.parentFolderId && folder.sharedCourseIds?.includes(curriculum.id),
      );
      if (!classFolder) {
        const proposedFolderName = `${curriculum.name} Resources`;
        await createSharedFolder(proposedFolderName.slice(0, 120), null, undefined, curriculum.id);
        const latestFolders = await loadSharedFolders();
        setFolders(latestFolders);
        classFolder = latestFolders.find((folder) =>
          !folder.parentFolderId && folder.sharedCourseIds?.includes(curriculum.id),
        );
      }
      if (!classFolder) {
        throw new Error('The curriculum folder was not available after creation. Refresh and try again.');
      }

      await uploadSharedFile(classUploadFile, classFolder.id, setUploadProgress);
      setNotice(`${classUploadFile.name} uploaded to ${curriculum.name}.`);
      setIsClassUploadOpen(false);
      setClassUploadFile(null);
      setClassUploadCourseId('');
      await refresh(true);
    } catch (error) {
      showRequestError(error, 'Could not upload this class file.');
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
    }
  };

  const handleDownload = async (file: SharedFile) => {
    setErrorMessage('');
    const downloadTab = window.open('about:blank', '_blank');
    try {
      const url = await getSharedFileDownloadUrl(file.id);
      if (downloadTab) downloadTab.location.href = url;
      else window.location.assign(url);
    } catch (error) {
      downloadTab?.close();
      showRequestError(error, 'Could not download this file.');
    }
  };

  const handleView = async (file: SharedFile) => {
    setErrorMessage('');
    const viewTab = window.open('about:blank', '_blank');
    try {
      const url = await getSharedFileDownloadUrl(file.id);
      if (viewTab) viewTab.location.href = url;
      else window.location.assign(url);
    } catch (error) {
      viewTab?.close();
      showRequestError(error, 'Could not open this file.');
    }
  };

  const navigateToScope = (nextScope: FileScope) => {
    setScope(nextScope);
    setCurrentFolderId(null);
    setSearch('');
    if (nextScope === 'recent') setSortBy('modified');
    setNotice('');
  };

  const closeClassUpload = () => {
    if (isUploading) return;
    setIsClassUploadOpen(false);
    setClassUploadFile(null);
    setClassUploadCourseId('');
  };

  const breadcrumbRoot = scopeLabel;
  const sortedItemsExist = visibleFolders.length > 0 || visibleFiles.length > 0;

  return (
    <div className="flex min-h-full flex-col gap-5">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">{scopeLabel}</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Organize and access your Learning Space files.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void refresh(true)} disabled={isRefreshing || isLoading} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} /> Refresh
          </button>
          {canManageFiles && (
            <button type="button" onClick={() => void openFolderDialog()} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
              <Folder className="h-4 w-4 text-blue-600" /> New Folder
            </button>
          )}
          {canUploadByClass && (
            <button type="button" onClick={() => { setClassUploadCourseId(''); setClassUploadFile(null); setIsClassUploadOpen(true); }} disabled={isUploading} className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-950/70">
              <Upload className="h-4 w-4" /> Upload by class
            </button>
          )}
          {canManageFiles && (
            <label className={`relative inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 ${isUploading ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}>
              <Upload className="h-4 w-4" />
              {isUploading ? `Uploading ${uploadProgress}%` : 'Upload File'}
              <input
                type="file"
                aria-label="Choose file to upload"
                className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
                disabled={isUploading}
                onChange={(event) => void handleUpload(event)}
              />
            </label>
          )}
        </div>
      </header>

      <div className="grid min-h-[520px] gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <nav className="flex gap-2 overflow-x-auto lg:flex-col" aria-label="File locations">
            {([
              ...(role === 'SUPER_ADMIN' ? [['all', 'All Files', FolderOpen] as const] : []),
              ['mine', 'My Files', Folder],
              ['shared', 'Shared with Me', FolderOpen],
              ['recent', 'Recent Files', RefreshCw],
              ...(role === 'STUDENT' ? [] : [['trash', 'Trash', Trash2] as const]),
            ] as const).map(([id, label, Icon]) => (
              <button key={id} type="button" onClick={() => navigateToScope(id)} className={`flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition-colors ${scope === id ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300' : 'text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800'}`}>
                <Icon className="h-4 w-4" />{label}
              </button>
            ))}
          </nav>
          <div className="mt-4 hidden border-t border-slate-100 pt-4 text-xs leading-relaxed text-slate-500 dark:border-slate-800 dark:text-slate-400 lg:block">
            Files are stored privately and only shown when your account has access.
          </div>
        </aside>

        <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1 overflow-x-auto whitespace-nowrap text-sm">
              <button type="button" onClick={() => setCurrentFolderId(null)} className="font-medium text-slate-600 hover:text-blue-600 dark:text-slate-300">{breadcrumbRoot}</button>
              {pathFolders.map((folder, index) => (
                <React.Fragment key={folder.id}>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                  <button type="button" onClick={() => setCurrentFolderId(folder.id)} className={`max-w-40 truncate ${index === pathFolders.length - 1 ? 'font-semibold text-slate-900 dark:text-white' : 'text-slate-600 hover:text-blue-600 dark:text-slate-300'}`}>{folder.name}</button>
                </React.Fragment>
              ))}
            </nav>
            <div className="flex items-center gap-2">
              <label className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search files and folders" className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:ring-blue-950" />
              </label>
              <select aria-label="Sort files" value={sortBy} onChange={(event) => setSortBy(event.target.value as SortBy)} className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                <option value="name">Name</option><option value="modified">Date modified</option><option value="size">File size</option>
              </select>
              <div className="hidden rounded-lg border border-slate-200 p-0.5 sm:flex dark:border-slate-700">
                <button aria-label="Grid view" type="button" onClick={() => setIsGrid(true)} className={`rounded-md p-1.5 ${isGrid ? 'bg-blue-50 text-blue-600 dark:bg-blue-950 dark:text-blue-300' : 'text-slate-500'}`}><LayoutGrid className="h-4 w-4" /></button>
                <button aria-label="List view" type="button" onClick={() => setIsGrid(false)} className={`rounded-md p-1.5 ${!isGrid ? 'bg-blue-50 text-blue-600 dark:bg-blue-950 dark:text-blue-300' : 'text-slate-500'}`}><List className="h-4 w-4" /></button>
              </div>
            </div>
          </div>

          {notice && <p role="status" className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">{notice}</p>}
          {errorMessage && <p role="alert" className="mt-3 flex items-start justify-between gap-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">{errorMessage}<button type="button" onClick={() => setErrorMessage('')} aria-label="Dismiss error"><X className="h-4 w-4" /></button></p>}
          {batchErrorMessage && <p role="alert" className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">Class upload is unavailable: {batchErrorMessage}</p>}
          {curriculaErrorMessage && <p role="alert" className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">Curricula are unavailable: {curriculaErrorMessage}</p>}
          {isUploading && <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full bg-blue-600 transition-all" style={{ width: `${uploadProgress}%` }} /></div>}

          {isLoading ? (
            <div className="flex min-h-64 items-center justify-center gap-3 text-sm text-slate-500"><span className="h-5 w-5 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />Loading files…</div>
          ) : !sortedItemsExist ? (
            <div className="flex min-h-64 flex-col items-center justify-center px-4 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-300"><FolderOpen className="h-7 w-7" /></div>
              <h2 className="mt-4 font-semibold text-slate-900 dark:text-white">{search ? 'No matching items' : 'This folder is empty'}</h2>
              <p className="mt-1 max-w-sm text-sm text-slate-500 dark:text-slate-400">{search ? 'Try another search term.' : 'Create a folder or upload a file to get started.'}</p>
            </div>
          ) : (
            <div className={isGrid ? 'grid grid-cols-1 gap-3 pt-4 sm:grid-cols-2 xl:grid-cols-3' : 'divide-y divide-slate-100 pt-2 dark:divide-slate-800'}>
              {visibleFolders.map((folder) => (
                <div key={folder.id} className={isGrid ? 'group flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 p-4 hover:border-blue-300 hover:bg-blue-50/40 dark:border-slate-800 dark:hover:border-blue-800 dark:hover:bg-blue-950/20' : 'group flex min-w-0 items-center gap-3 py-3'}>
                  <button type="button" onClick={() => setCurrentFolderId(folder.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <Folder className="h-9 w-9 shrink-0 fill-blue-100 text-blue-600 dark:fill-blue-950 dark:text-blue-400" />
                    <span className="min-w-0"><span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">{folder.name}</span><span className="block text-xs text-slate-500">Folder · {formatDate(folder.updatedAt)}</span></span>
                  </button>
                  <details className="relative">
                  <summary aria-label={`Actions for ${folder.name}`} className="cursor-pointer list-none rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"><MoreHorizontal className="h-4 w-4" /></summary>
                    <div className="absolute right-0 z-10 mt-1 w-36 rounded-lg border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-800">
                      <button type="button" onClick={() => setCurrentFolderId(folder.id)} className="w-full rounded-md px-3 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-700">Open folder</button>
                    {scope === 'trash' ? (
                      <button type="button" onClick={() => void handleRestoreFolder(folder)} className="w-full rounded-md px-3 py-2 text-left text-xs text-blue-600 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-950/40">Restore folder</button>
                    ) : role !== 'STUDENT' && (role === 'SUPER_ADMIN' ||
                      (role !== 'PARENT' && folder.ownerUserId === userId)) ? (
                      <button
                        type="button"
                        disabled={deletingFolderId !== null}
                        onClick={() => void handleDeleteFolder(folder)}
                        className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs text-red-600 hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {deletingFolderId === folder.id ? 'Deleting…' : 'Delete folder'}
                      </button>
                    ) : null}
                    </div>
                  </details>
                </div>
              ))}
              {visibleFiles.map((file) => {
                const Icon = fileIcon(file);
                return (
                  <div key={file.id} className={isGrid ? 'group flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 p-4 hover:border-blue-300 hover:bg-slate-50 dark:border-slate-800 dark:hover:border-blue-800 dark:hover:bg-slate-800/60' : 'group flex min-w-0 items-center gap-3 py-3'}>
                    <Icon className="h-8 w-8 shrink-0 text-blue-600 dark:text-blue-400" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-white" title={file.originalFileName}>{file.originalFileName}</p>
                      <p className="truncate text-xs text-slate-500">{formatBytes(file.fileSizeBytes)} · {formatDate(file.updatedAt)} · {file.mimeType.split('/').pop()?.toUpperCase() || 'FILE'}</p>
                    </div>
                    <button type="button" onClick={() => void handleDownload(file)} title="Download file" aria-label={`Download ${file.originalFileName}`} className="rounded-lg p-2 text-slate-500 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950/50 dark:hover:text-blue-300"><ArrowDownToLine className="h-4 w-4" /></button>
                    <details className="relative">
                      <summary className="cursor-pointer list-none rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"><MoreHorizontal className="h-4 w-4" /></summary>
                      <div className="absolute right-0 z-10 mt-1 w-36 rounded-lg border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-800">
                        <button type="button" onClick={() => void handleView(file)} className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-700"><Eye className="h-3.5 w-3.5" />View</button>
                        <button type="button" onClick={() => void handleDownload(file)} className="w-full rounded-md px-3 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-700">Download</button>
                        {scope === 'trash' ? (
                          <button type="button" onClick={() => void handleRestoreFile(file)} className="w-full rounded-md px-3 py-2 text-left text-xs text-blue-600 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-950/40">Restore</button>
                        ) : role !== 'STUDENT' ? (
                          <button type="button" onClick={() => void handleDeleteFile(file)} className="w-full rounded-md px-3 py-2 text-left text-xs text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40">Move to Trash</button>
                        ) : null}
                      </div>
                    </details>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {isFolderDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form onSubmit={(event) => void handleCreateFolder(event)} className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between"><h2 className="text-lg font-bold text-slate-900 dark:text-white">Create folder</h2><button type="button" onClick={() => setIsFolderDialogOpen(false)} aria-label="Close"><X className="h-5 w-5 text-slate-500" /></button></div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Folder name<input autoFocus maxLength={120} required value={folderName} onChange={(event) => setFolderName(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white" /></label>
            {folderCreateCanShare && (
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Share as a batch folder (optional)<select value={batchId} onChange={(event) => setBatchId(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"><option value="">Private folder</option>{batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.name}</option>)}</select><span className="mt-1 block text-xs text-slate-500">Batch folders are visible to authorized members. This option is only available at the root.</span></label>
            )}

            <div className="flex justify-end gap-2"><button type="button" onClick={() => setIsFolderDialogOpen(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200">Cancel</button><button type="submit" disabled={isCreatingFolder || !folderName.trim()} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">{isCreatingFolder ? 'Creating…' : 'Create folder'}</button></div>
          </form>
        </div>
      )}

      {isClassUploadOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form onSubmit={(event) => void handleClassUpload(event)} className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">Upload by class</h2>
                <p className="mt-1 text-xs text-slate-500">Students enrolled in the selected curriculum can access these files.</p>
              </div>
              <button type="button" onClick={closeClassUpload} aria-label="Close"><X className="h-5 w-5 text-slate-500" /></button>
            </div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
              Curriculum
              <select required value={classUploadCourseId} onChange={(event) => setClassUploadCourseId(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white">
                <option value="">Select a curriculum</option>
                {curricula.map((curriculum) => (
                  <option key={curriculum.id} value={curriculum.id}>
                    {curriculum.name}
                  </option>
                ))}
              </select>
            </label>
            <div>
              <span className="block text-sm font-medium text-slate-700 dark:text-slate-300">File</span>
              <label className="relative mt-1 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-100 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-950">
                <Upload className="h-4 w-4" />
                Choose file
                <input
                  required
                  type="file"
                  aria-label="Choose a class file"
                  onChange={(event) => setClassUploadFile(event.target.files?.[0] || null)}
                  className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
                />
              </label>
              <p className="mt-2 truncate text-xs text-slate-500 dark:text-slate-400">
                {classUploadFile?.name || 'No file selected'}
              </p>
            </div>
            {isUploading && <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full bg-blue-600 transition-all" style={{ width: `${uploadProgress}%` }} /></div>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={closeClassUpload} disabled={isUploading} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200">Cancel</button>
              <button type="submit" disabled={isUploading || !classUploadCourseId || !classUploadFile} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">{isUploading ? `Uploading ${uploadProgress}%` : 'Upload to curriculum'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
