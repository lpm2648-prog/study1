/**
 * Upload Study Material & VOD Modal
 * Allows faculty to upload chapter notes, video lecture URLs, and formula sheets
 */

import React, { useState } from 'react';
import { X, Upload, BookOpen } from 'lucide-react';
import { CLASS_LEVELS } from '@highstudy/shared-types';
import type { ClassLevel } from '@highstudy/shared-types';
import { useHighStudy } from '../../context/HighStudyContext';

const MAX_MATERIAL_FILE_SIZE = 2 * 1024 * 1024 * 1024;
const formatFileSize = (bytes: number) => bytes >= 1024 * 1024 * 1024
  ? `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
  : `${(bytes / (1024 * 1024)).toFixed(2)} MB`;

interface UploadMaterialModalProps {
  isOpen: boolean;
  onClose: () => void;
  teacherName?: string;
}

export const UploadMaterialModal: React.FC<UploadMaterialModalProps> = ({ isOpen, onClose, teacherName }) => {
  const { subjects, chapters, batches, courses, addStudyMaterial } = useHighStudy();

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    subjectId: subjects[0]?.id || '',
    classLevel: 'ALL' as ClassLevel | 'ALL',
    chapterName: 'Rotational Dynamics',
    type: 'PDF_NOTE' as 'PDF_NOTE' | 'VIDEO_LECTURE' | 'FORMULA_SHEET' | 'PRACTICE_SET',
    fileUrl: '',
    durationMinutes: 60,
  });
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim()) return;

    setErrorMessage('');
    setIsSubmitting(true);
    try {
      let fileUrl = formData.fileUrl.trim();
      let fileSizeBytes: number | undefined;
      if (selectedFile) {
        const extension = selectedFile.name.slice(selectedFile.name.lastIndexOf('.')).toLowerCase();
        const allowedExtensions = formData.type === 'VIDEO_LECTURE'
          ? ['.mp4', '.webm', '.mov', '.mp3', '.m4a', '.wav']
          : ['.pdf', '.doc', '.docx', '.ppt', '.pptx', '.txt', '.csv'];
        if (!allowedExtensions.includes(extension)) {
          throw new Error('Choose a supported file type for the selected resource format.');
        }
        if (selectedFile.size > MAX_MATERIAL_FILE_SIZE) {
          throw new Error('Files must be 2 GB or smaller.');
        }

        const response = await fetch('/api/materials/upload', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-File-Name': encodeURIComponent(selectedFile.name),
          },
          body: selectedFile,
        });
        const result: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          const message = typeof result === 'object' && result !== null && 'error' in result &&
            typeof result.error === 'string'
            ? result.error
            : response.status === 404
              ? 'The upload endpoint is unavailable. Restart the Learning Space server and try again.'
              : response.status === 413
                ? 'Files must be 2 GB or smaller.'
                : `Upload failed (HTTP ${response.status}). Please try again.`;
          throw new Error(message);
        }
        if (
          typeof result !== 'object' ||
          result === null ||
          !('fileUrl' in result) ||
          typeof result.fileUrl !== 'string' ||
          !('fileSizeBytes' in result) ||
          typeof result.fileSizeBytes !== 'number'
        ) {
          throw new Error('The upload service returned an invalid response.');
        }
        fileUrl = result.fileUrl;
        fileSizeBytes = result.fileSizeBytes;
      } else {
        if (!fileUrl) {
          throw new Error('Choose a file from your device or enter a resource URL.');
        }
        let resourceUrl: URL;
        try {
          resourceUrl = new URL(fileUrl);
        } catch {
          throw new Error('Enter a valid http or https resource URL.');
        }
        if (resourceUrl.protocol !== 'http:' && resourceUrl.protocol !== 'https:') {
          throw new Error('Resource URLs must use http or https.');
        }
      }

      const selectedSubj = subjects.find((s) => s.id === formData.subjectId) || subjects[0];
      const selectedChap = chapters.find((c) => c.title === formData.chapterName) || chapters[0];
      const selectedBatches = batches.filter((batch) => {
        if (formData.classLevel === 'ALL') return true;
        const batchClassLevel = batch.classLevel || courses.find((course) => course.id === batch.courseId)?.classLevel;
        return batchClassLevel === formData.classLevel;
      });

      await addStudyMaterial({
        title: formData.title.trim(),
        description: formData.description.trim() || 'Comprehensive study resource with derivations and practice problems.',
        classLevel: formData.classLevel === 'ALL' ? undefined : formData.classLevel,
        subjectId: selectedSubj?.id || '',
        subjectName: selectedSubj?.name || 'Curriculum Subject',
        chapterId: selectedChap?.id || '',
        chapterName: formData.chapterName || selectedChap?.title || 'General',
        batchIds: selectedBatches.map((batch) => batch.id),
        type: formData.type,
        fileUrl,
        durationMinutes: formData.type === 'VIDEO_LECTURE' ? Number(formData.durationMinutes) : undefined,
        fileSizeBytes,
        uploaderTeacherName: teacherName || 'Academic Faculty',
      });

      onClose();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not upload this resource.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-900/60 text-blue-600 dark:text-blue-300 flex items-center justify-center">
              <Upload className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Publish Study Material or VOD</h3>
              <p className="text-[11px] text-slate-500">Resource will instantly sync to all enrolled student portals</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div>
            <label className="block text-slate-500 font-medium mb-1">Document / Lecture Title *</label>
            <input
              type="text"
              required
              placeholder="e.g. Rigid Body Equilibrium & Moment of Inertia Notes"
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-500 font-medium mb-1">Subject</label>
              <select
                value={formData.subjectId}
                onChange={(e) => setFormData({ ...formData, subjectId: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              >
                <option value="">General / All subjects</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-500 font-medium mb-1">Class / Program</label>
              <select
                value={formData.classLevel}
                onChange={(e) => setFormData({ ...formData, classLevel: e.target.value as ClassLevel | 'ALL' })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              >
                <option value="ALL">Any class</option>
                {CLASS_LEVELS.map((classLevel) => (
                  <option key={classLevel} value={classLevel}>{classLevel}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-500 font-medium mb-1">Resource Format</label>
              <select
                value={formData.type}
                onChange={(e) => setFormData({ ...formData, type: e.target.value as any })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              >
                <option value="PDF_NOTE">PDF Master Notes</option>
                <option value="VIDEO_LECTURE">Recorded 4K Video Lecture</option>
                <option value="FORMULA_SHEET">High-Yield Formula Sheet</option>
                <option value="PRACTICE_SET">Chapter Practice Set</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-500 font-medium mb-1">Chapter Title</label>
              <input
                type="text"
                placeholder="e.g. Rotational Motion"
                value={formData.chapterName}
                onChange={(e) => setFormData({ ...formData, chapterName: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
            {formData.type === 'VIDEO_LECTURE' && (
              <div>
                <label className="block text-slate-500 font-medium mb-1">Video Duration (Minutes)</label>
                <input
                  type="number"
                  min="1"
                  value={formData.durationMinutes}
                  onChange={(e) => setFormData({ ...formData, durationMinutes: parseInt(e.target.value) || 1 })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-mono tabular-nums focus:outline-hidden"
                />
              </div>
            )}
          </div>

          <div>
            <span className="mb-1 block font-medium text-slate-500">Upload from your device</span>
            <label className="relative inline-flex cursor-pointer items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 font-semibold text-blue-700 hover:bg-blue-100 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300">
              <Upload className="h-4 w-4" />
              {selectedFile ? 'Choose a different file' : 'Choose file from system'}
              <input
                type="file"
                aria-label="Choose file from system"
                accept={formData.type === 'VIDEO_LECTURE'
                  ? '.mp4,.webm,.mov,.mp3,.m4a,.wav'
                  : '.pdf,.doc,.docx,.ppt,.pptx,.txt,.csv'}
                onChange={(event) => {
                  setSelectedFile(event.currentTarget.files?.[0] || null);
                  event.currentTarget.value = '';
                }}
                className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
              />
            </label>
            <p className="mt-1 text-[11px] text-slate-500">
              {selectedFile
                ? `${selectedFile.name} · ${formatFileSize(selectedFile.size)}`
                : 'Maximum file size: 2 GB. Or use a hosted URL below.'}
            </p>
          </div>

          <div>
            <label htmlFor="material-url" className="block text-slate-500 font-medium mb-1">
              Existing Resource URL / CDN Link (optional)
            </label>
            <input
              id="material-url"
              type="text"
              placeholder="https://example.org/materials/..."
              value={formData.fileUrl}
              onChange={(e) => setFormData({ ...formData, fileUrl: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-mono focus:outline-hidden"
            />
          </div>

          <div>
            <label className="block text-slate-500 font-medium mb-1">Pedagogical Summary &amp; Key Highlights</label>
            <textarea
              rows={2}
              placeholder="Explain derivations, key laws covered, and homework exercises included..."
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
            />
          </div>

          {errorMessage && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400">
              {errorMessage}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? 'Uploading...' : 'Publish to Students'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
