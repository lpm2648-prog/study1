/**
 * Add Batch / Cohort Modal
 * Schedules a new student batch linked to physical branch and curriculum
 */

import React, { useEffect, useState } from 'react';
import { X, CalendarCheck } from 'lucide-react';
import { useHighStudy } from '../../context/HighStudyContext';
import { COURSE_TARGETS, COURSE_TARGET_LABELS, getCourseTargetForCourse } from '@highstudy/shared-types';
import type { Batch, CourseTarget } from '@highstudy/shared-types';

interface AddBatchModalProps {
  isOpen: boolean;
  onClose: () => void;
  batch?: Batch | null;
}

export const AddBatchModal: React.FC<AddBatchModalProps> = ({ isOpen, onClose, batch = null }) => {
  const { branches, courses, teachers, addBatch, updateBatch, ensureDefaultBranch } = useHighStudy();

  const [formData, setFormData] = useState({
    name: '',
    code: '',
    branchId: branches[0]?.id || '',
    courseId: courses[0]?.id || '',
    targetCourse: getCourseTargetForCourse(courses[0]) || 'NEET',
    teacherId: teachers[0]?.id || '',
    academicYear: '2026-2027',
    startDate: '2026-04-15',
    endDate: '2027-04-30',
    roomNumber: 'Hall 101',
    timing: '09:00 AM - 02:00 PM',
    maxCapacity: 50,
  });
  const [errorMessage, setErrorMessage] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setFormData({
      name: batch?.name || '',
      code: batch?.code || '',
      branchId: batch?.branchId || branches[0]?.id || '',
      courseId: batch?.courseId || courses[0]?.id || '',
      targetCourse: getCourseTargetForCourse(
        courses.find((course) => course.id === batch?.courseId) || courses[0],
      ) || 'NEET',
      teacherId: batch?.teacherIds[0] || teachers[0]?.id || '',
      academicYear: batch?.academicYear || '2026-2027',
      startDate: batch?.startDate || '2026-04-15',
      endDate: batch?.endDate || '2027-04-30',
      roomNumber: batch?.roomNumber || 'Hall 101',
      timing: batch?.timing || '09:00 AM - 02:00 PM',
      maxCapacity: batch?.maxCapacity || 50,
    });
    setErrorMessage('');
  }, [batch, branches, courses, isOpen, teachers]);

  if (!isOpen) return null;
  const targetCourses = courses.filter((course) => getCourseTargetForCourse(course) === formData.targetCourse);
  const selectedCourse = targetCourses.find((course) => course.id === formData.courseId) || targetCourses[0];
  const defaultBranch = branches.find((branch) => branch.id === formData.branchId) || branches[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) return;

    if (!selectedCourse) {
      setErrorMessage(`Select an existing curriculum for ${COURSE_TARGET_LABELS[formData.targetCourse]} before saving this batch.`);
      return;
    }

    setErrorMessage('');
    setIsSaving(true);
    try {
      const assignedBranch = defaultBranch || await ensureDefaultBranch();
      const batchValues = {
        name: formData.name.trim(),
        code: formData.code.trim() || `BATCH-${Date.now().toString().slice(-4)}`,
        branchId: assignedBranch.id,
        branchName: assignedBranch.name,
        courseId: selectedCourse.id,
        courseName: selectedCourse.name,
        classLevel: getCourseTargetForCourse(selectedCourse) || selectedCourse.classLevel,
        academicYear: formData.academicYear,
        startDate: formData.startDate,
        endDate: formData.endDate,
        roomNumber: formData.roomNumber,
        timing: formData.timing,
        maxCapacity: Number(formData.maxCapacity),
        teacherIds: batch ? batch.teacherIds : formData.teacherId ? [formData.teacherId] : [],
        status: batch?.status || 'ONGOING',
      };
      if (batch) {
        await updateBatch({ ...batch, ...batchValues });
      } else {
        await addBatch(batchValues);
      }
      onClose();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not save this batch.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-indigo-100 dark:bg-indigo-900/60 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
              <CalendarCheck className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {batch ? 'Edit Student Batch' : 'Schedule New Student Batch'}
              </h3>
              <p className="text-[11px] text-slate-500">Configure classroom allocation, timing, and capacity</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {errorMessage && <p role="alert" className="text-xs text-red-600">{errorMessage}</p>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-500 font-medium mb-1">Batch Name *</label>
              <input
                type="text"
                required
                placeholder="e.g. JEE 2027 Super-Rankers"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block text-slate-500 font-medium mb-1">Batch Code</label>
              <input
                type="text"
                placeholder="e.g. JEE-27-SR"
                value={formData.code}
                onChange={(e) => setFormData({ ...formData, code: e.target.value.toUpperCase() })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-mono uppercase focus:outline-hidden"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-slate-500 font-medium mb-1">Target Course *</label>
              <select
                required
                value={formData.targetCourse}
                onChange={(e) => {
                  const targetCourse = e.target.value as CourseTarget;
                  const matchingCourse = courses.find((course) => getCourseTargetForCourse(course) === targetCourse);
                  setFormData({
                    ...formData,
                    targetCourse,
                    courseId: matchingCourse?.id || '',
                  });
                }}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              >
                {COURSE_TARGETS.map((target) => (
                  <option key={target} value={target}>{COURSE_TARGET_LABELS[target]}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-500 font-medium mb-1">Course Curriculum *</label>
              <select
                required
                value={formData.courseId}
                onChange={(e) => setFormData({ ...formData, courseId: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              >
                {targetCourses.length === 0 ? (
                  <option value="" disabled>No curriculum for this target</option>
                ) : targetCourses.map((course) => (
                  <option key={course.id} value={course.id}>{course.name}</option>
                ))}
              </select>
            </div>
          </div>
          <p className="text-[11px] text-slate-500">
            {defaultBranch
              ? `Branch will be assigned automatically: ${defaultBranch.name}.`
              : 'A default Main Campus branch will be created automatically if none exists.'}
          </p>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-slate-500 font-medium mb-1">Room / Hall</label>
              <input
                type="text"
                placeholder="Hall 204"
                value={formData.roomNumber}
                onChange={(e) => setFormData({ ...formData, roomNumber: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block text-slate-500 font-medium mb-1">Daily Timing</label>
              <input
                type="text"
                placeholder="09:00 AM - 02:00 PM"
                value={formData.timing}
                onChange={(e) => setFormData({ ...formData, timing: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block text-slate-500 font-medium mb-1">Seat Capacity</label>
              <input
                type="number"
                min="10"
                max="200"
                value={formData.maxCapacity}
                onChange={(e) => setFormData({ ...formData, maxCapacity: parseInt(e.target.value) || 50 })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-mono tabular-nums focus:outline-hidden"
              />
            </div>
          </div>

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
              disabled={isSaving}
              className="px-4 py-2 font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-xs disabled:opacity-60"
            >
              {isSaving ? 'Saving...' : batch ? 'Save Changes' : 'Create Batch'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
