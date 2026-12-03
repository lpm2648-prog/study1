/**
 * Add Course & Curriculum Modal
 * Allows administrators to add new preparation curricula
 */

import React, { useEffect, useState } from 'react';
import { X, FolderKanban } from 'lucide-react';
import { COURSE_TARGETS, COURSE_TARGET_LABELS } from '@highstudy/shared-types';
import type { ClassLevel, Course, CourseTarget, FeeComponent } from '@highstudy/shared-types';
import { useHighStudy } from '../../context/HighStudyContext';

interface AddCourseModalProps {
  isOpen: boolean;
  onClose: () => void;
  course?: Course | null;
  initialClassLevel?: CourseTarget;
}

const DEFAULT_TARGET_EXAMS: Record<ClassLevel, string> = {
  '10th': 'CBSE Class 10',
  '12th': 'Class 12 Boards',
  JEE: 'JEE Main & Advanced 2027',
  NEET: 'NEET-UG 2027',
  Other: 'Other',
};

const emptyForm = (classLevel: CourseTarget = 'NEET') => ({
  name: '',
  code: '',
  category: 'Medical' as Course['category'],
  classLevel: classLevel as ClassLevel,
  targetExam: DEFAULT_TARGET_EXAMS[classLevel],
  durationMonths: 24,
  totalFee: 145000,
  additionalFees: [] as FeeComponent[],
  description: '',
});

export const AddCourseModal: React.FC<AddCourseModalProps> = ({
  isOpen,
  onClose,
  course = null,
  initialClassLevel = 'NEET',
}) => {
  const { addCourse, updateCourse } = useHighStudy();
  const [formData, setFormData] = useState(emptyForm);
  const [errorMessage, setErrorMessage] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setFormData(course ? {
      name: course.name,
      code: course.code,
      category: course.category,
      classLevel: course.classLevel || 'NEET',
      targetExam: course.targetExam,
      durationMonths: course.durationMonths,
      totalFee: course.totalFee,
      additionalFees: course.additionalFees || [],
      description: course.description,
    } : emptyForm(initialClassLevel));
    setErrorMessage('');
  }, [course, initialClassLevel, isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) return;
    const additionalFees = formData.additionalFees.map((fee) => ({
      label: fee.label.trim(),
      amount: Number(fee.amount),
    }));
    const totalFee = Number(formData.totalFee) + additionalFees.reduce((sum, fee) => sum + fee.amount, 0);
    if (additionalFees.some((fee) => !fee.label || !Number.isInteger(fee.amount) || fee.amount < 0)) {
      setErrorMessage('Each additional fee needs a name and a whole-number amount of at least ₹0.');
      return;
    }
    if (!Number.isInteger(Number(formData.totalFee)) || Number(formData.totalFee) < 0 || totalFee > 200000) {
      setErrorMessage('Tuition plus additional fees must total between ₹0 and ₹2,00,000.');
      return;
    }

    setErrorMessage('');
    setIsSaving(true);
    const courseData = {
      name: formData.name.trim(),
      code: formData.code.trim() || `CRS-${Date.now().toString().slice(-4)}`,
      category: formData.category,
      classLevel: formData.classLevel,
      targetExam: formData.targetExam,
      durationMonths: Number(formData.durationMonths) || 24,
      totalFee: Number(formData.totalFee),
      additionalFees,
      description: formData.description.trim() || 'Comprehensive coaching program designed for competitive excellence.',
      isActive: true,
    };
    try {
      if (course) await updateCourse(course.id, courseData);
      else await addCourse(courseData);
      onClose();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not save this course.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-900/60 text-blue-600 dark:text-blue-300 flex items-center justify-center">
              <FolderKanban className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">{course ? 'Edit Course Curriculum' : 'Create Course Curriculum'}</h3>
              <p className="text-[11px] text-slate-500">Set the class, target exam, tuition, and additional fees</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-500 font-medium mb-1">Course Title *</label>
              <input
                type="text"
                required
                placeholder="e.g. NEET Ultimate 2-Year Masterclass"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block text-slate-500 font-medium mb-1">Course Code</label>
              <input
                type="text"
                placeholder="e.g. NEET-MED-2Y"
                value={formData.code}
                onChange={(e) => setFormData({ ...formData, code: e.target.value.toUpperCase() })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-mono uppercase focus:outline-hidden"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-500 font-medium mb-1">Curriculum Category</label>
              <select
                value={formData.category}
                onChange={(e) => setFormData({ ...formData, category: e.target.value as Course['category'] })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              >
                <option value="Medical">Medical (NEET / AIIMS)</option>
                <option value="Engineering">Engineering (JEE Main &amp; Adv)</option>
                <option value="Foundation">Foundation (CBSE / Olympiad)</option>
                <option value="Boards">Senior Secondary Boards</option>
                <option value="Commerce">Commerce &amp; CA Foundation</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-500 font-medium mb-1">Class / Program</label>
              <select
                value={formData.classLevel}
                onChange={(e) => {
                  const classLevel = e.target.value as ClassLevel;
                  const targetExam = formData.targetExam === DEFAULT_TARGET_EXAMS[formData.classLevel]
                    ? DEFAULT_TARGET_EXAMS[classLevel]
                    : formData.targetExam;
                  setFormData({ ...formData, classLevel, targetExam });
                }}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              >
                {COURSE_TARGETS.map((classLevel) => (
                  <option key={classLevel} value={classLevel}>{COURSE_TARGET_LABELS[classLevel]}</option>
                ))}
                {formData.classLevel === 'Other' && <option value="Other">Other (existing course)</option>}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-slate-500 font-medium mb-1">Target Examination</label>
            <input
              type="text"
              placeholder="e.g. CBSE Class 10, Class 12 Boards, NEET-UG 2027"
              value={formData.targetExam}
              onChange={(e) => setFormData({ ...formData, targetExam: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-500 font-medium mb-1">Duration (Months)</label>
              <input
                type="number"
                min="1"
                max="48"
                value={formData.durationMonths}
                onChange={(e) => setFormData({ ...formData, durationMonths: parseInt(e.target.value) || 12 })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-mono tabular-nums focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block text-slate-500 font-medium mb-1">Tuition Fee (INR) *</label>
              <input
                type="number"
                min={0}
                max={200000}
                step={1}
                required
                value={formData.totalFee}
                onChange={(e) => setFormData({ ...formData, totalFee: e.target.value === '' ? 0 : Number(e.target.value) })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-mono tabular-nums focus:outline-hidden"
              />
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
            <div className="flex items-center justify-between">
              <label className="font-semibold text-slate-700 dark:text-slate-200">Additional Fee Items</label>
              <button
                type="button"
                onClick={() => setFormData((previous) => ({
                  ...previous,
                  additionalFees: [...previous.additionalFees, { label: '', amount: 0 }],
                }))}
                className="text-[11px] font-semibold text-blue-600 hover:underline"
              >
                + Add fee item
              </button>
            </div>
            {formData.additionalFees.map((fee, index) => (
              <div key={index} className="grid grid-cols-[1fr_120px_auto] gap-2">
                <input
                  type="text"
                  required
                  aria-label={`Additional fee ${index + 1} name`}
                  placeholder="e.g. Books and materials"
                  value={fee.label}
                  onChange={(e) => setFormData((previous) => ({
                    ...previous,
                    additionalFees: previous.additionalFees.map((item, itemIndex) =>
                      itemIndex === index ? { ...item, label: e.target.value } : item,
                    ),
                  }))}
                  className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <input
                  type="number"
                  min={0}
                  max={200000}
                  step={1}
                  required
                  aria-label={`Additional fee ${index + 1} amount`}
                  value={fee.amount}
                  onChange={(e) => setFormData((previous) => ({
                    ...previous,
                    additionalFees: previous.additionalFees.map((item, itemIndex) =>
                      itemIndex === index ? { ...item, amount: e.target.value === '' ? 0 : Number(e.target.value) } : item,
                    ),
                  }))}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <button
                  type="button"
                  aria-label={`Remove additional fee ${index + 1}`}
                  onClick={() => setFormData((previous) => ({
                    ...previous,
                    additionalFees: previous.additionalFees.filter((_, itemIndex) => itemIndex !== index),
                  }))}
                  className="px-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
            <div className="flex justify-between border-t border-slate-100 pt-2 font-semibold dark:border-slate-700">
              <span className="text-slate-500">Total course fees</span>
              <span className="font-mono text-emerald-600">
                ₹{(Number(formData.totalFee) + formData.additionalFees.reduce((sum, fee) => sum + Number(fee.amount || 0), 0)).toLocaleString()}
              </span>
            </div>
            <p className="text-[10px] text-slate-500">Tuition and all additional items combined cannot exceed ₹2,00,000.</p>
          </div>

          <div>
            <label className="block text-slate-500 font-medium mb-1">Program Overview &amp; Highlights</label>
            <textarea
              rows={2}
              placeholder="Describe analytical problem banks, revision schedules, and test cadence..."
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
            />
          </div>

          {errorMessage && <p role="alert" className="text-xs text-red-600">{errorMessage}</p>}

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
              className="px-4 py-2 font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs disabled:opacity-60"
            >
              {isSaving ? 'Saving...' : course ? 'Save Changes' : 'Publish Curriculum'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
