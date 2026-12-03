/**
 * Admit Student Modal
 * Complete student admission workflow with parent linking and fee allocation
 */

import React, { useEffect, useState } from 'react';
import { X, GraduationCap } from 'lucide-react';
import { COURSE_TARGETS, COURSE_TARGET_LABELS, getCourseTargetForCourse } from '@highstudy/shared-types';
import type { CourseTarget } from '@highstudy/shared-types';
import { useHighStudy } from '../../context/HighStudyContext';

interface AdmitStudentModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AdmitStudentModal: React.FC<AdmitStudentModalProps> = ({ isOpen, onClose }) => {
  const { branches, courses, batches, admitStudent, currentUser } = useHighStudy();

  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    phone: '',
    gender: 'MALE' as 'MALE' | 'FEMALE' | 'OTHER',
    dateOfBirth: '2008-05-15',
    branchId: currentUser.branchId || branches[0]?.id || '',
    courseId: courses[0]?.id || '',
    targetCourse: getCourseTargetForCourse(courses[0]) || 'NEET' as CourseTarget,
    batchId: batches.find((batch) => batch.courseId === courses[0]?.id)?.id || '',
    rollNumber: `26-0${Math.floor(10 + Math.random() * 90)}`,
    parentName: '',
    parentPhone: '',
    parentEmail: '',
    parentRelation: 'FATHER' as 'FATHER' | 'MOTHER' | 'GUARDIAN',
    studentLoginId: '',
    studentPassword: '',
    parentLoginId: '',
    parentPassword: '',
    totalFee: courses[0]?.totalFee ?? 145000,
  });
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState<{
    studentLoginId: string;
    studentPassword: string;
    parentLoginId: string;
    parentPassword: string;
  } | null>(null);
  const targetCourses = courses.filter((course) => getCourseTargetForCourse(course) === formData.targetCourse);
  const courseForSelection = targetCourses.find((course) => course.id === formData.courseId);
  const courseBatches = batches.filter((batch) => batch.courseId === formData.courseId);
  const batchForSelection = courseBatches.find((batch) => batch.id === formData.batchId) || courseBatches[0];

  useEffect(() => {
    if (!isOpen) return;
    setFormData((previous) => {
      const selectedCourse = courses.find((course) =>
        course.id === previous.courseId && getCourseTargetForCourse(course) === previous.targetCourse,
      ) || courses.find((course) => getCourseTargetForCourse(course) === previous.targetCourse) || courses[0];
      const targetCourse = getCourseTargetForCourse(selectedCourse) || previous.targetCourse;
      const selectedBatches = batches.filter((batch) => batch.courseId === selectedCourse?.id);
      const selectedBatch = selectedBatches.find((batch) => batch.id === previous.batchId) || selectedBatches[0];
      return {
        ...previous,
        targetCourse,
        courseId: selectedCourse?.id || '',
        batchId: selectedBatch?.id || '',
        branchId: selectedBatch?.branchId || currentUser.branchId || branches[0]?.id || '',
        totalFee: selectedCourse?.totalFee ?? previous.totalFee,
      };
    });
  }, [isOpen, branches, courses, batches, currentUser.branchId]);

  if (!isOpen) return null;

  const handleClose = () => {
    setCreatedCredentials(null);
    setErrorMessage('');
    setFormData((previous) => ({
      ...previous,
      studentLoginId: '',
      studentPassword: '',
      parentLoginId: '',
      parentPassword: '',
    }));
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.fullName.trim()) return;
    if (!courseForSelection) {
      setErrorMessage(`Select a configured curriculum for ${COURSE_TARGET_LABELS[formData.targetCourse]} before admitting this student.`);
      return;
    }

    setErrorMessage('');
    setIsSubmitting(true);
    const selectedBranch = branches.find((b) => b.id === (batchForSelection?.branchId || formData.branchId)) || branches[0];
    const selectedCourse = courseForSelection;
    const selectedBatch = batchForSelection;
    const feeBreakdown = [
      { label: 'Tuition', amount: Number(formData.totalFee) },
      ...(selectedCourse?.additionalFees || []),
    ];
    const totalFee = feeBreakdown.reduce((sum, component) => sum + component.amount, 0);

    const enrollmentNum = `HS-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    try {
      await admitStudent({
        enrollmentNumber: enrollmentNum,
        fullName: formData.fullName.trim(),
        email: formData.email.trim(),
        phone: formData.phone.trim(),
        dateOfBirth: formData.dateOfBirth,
        gender: formData.gender,
        branchId: selectedBranch?.id || '',
        branchName: selectedBranch?.name || '',
        courseId: selectedCourse?.id || '',
        courseName: selectedCourse?.name || '',
        classLevel: getCourseTargetForCourse(selectedCourse) || selectedCourse?.classLevel,
        batchId: selectedBatch?.id || '',
        batchName: selectedBatch?.name || '',
        rollNumber: formData.rollNumber,
        admissionDate: new Date().toISOString().split('T')[0],
        parentName: formData.parentName.trim(),
        parentPhone: formData.parentPhone.trim(),
        parentEmail: formData.parentEmail.trim(),
        parentRelation: formData.parentRelation,
        studentLoginId: formData.studentLoginId.trim(),
        studentPassword: formData.studentPassword,
        parentLoginId: formData.parentLoginId.trim(),
        parentPassword: formData.parentPassword,
        totalFee,
        feeBreakdown,
      });

      setCreatedCredentials({
        studentLoginId: formData.studentLoginId.trim(),
        studentPassword: formData.studentPassword,
        parentLoginId: formData.parentLoginId.trim(),
        parentPassword: formData.parentPassword,
      });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not complete student admission.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="w-full max-w-xl bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-300 flex items-center justify-center">
              <GraduationCap className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Admit Student &amp; Assign Cohort</h3>
              <p className="text-[11px] text-slate-500">Generates unique enrollment ID and creates financial tuition ledger</p>
            </div>
          </div>
          <button onClick={handleClose} className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase pt-1">
            Student Details
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-500 font-medium mb-1">Student Full Name *</label>
              <input
                type="text"
                required
                placeholder="e.g. Priyanshu Sharma"
                value={formData.fullName}
                onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block text-slate-500 font-medium mb-1">Gender</label>
              <select
                value={formData.gender}
                onChange={(e) => setFormData({ ...formData, gender: e.target.value as any })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              >
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3">
            <div>
              <label className="block text-slate-500 font-medium mb-1">Student Email *</label>
              <input
                type="email"
                required
                autoComplete="email"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-500 font-medium mb-1">Mobile Contact</label>
            <input
              type="text"
              placeholder="+91 98765 43210"
              value={formData.phone}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
            />
          </div>

          <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase pt-2">
            Student Login Credentials
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-500 font-medium mb-1">Student Login ID *</label>
              <input
                type="text"
                required
                minLength={3}
                maxLength={64}
                pattern="[A-Za-z0-9._-]+"
                autoComplete="off"
                value={formData.studentLoginId}
                onChange={(e) => setFormData({ ...formData, studentLoginId: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block text-slate-500 font-medium mb-1">Initial Password *</label>
              <input
                type="password"
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                value={formData.studentPassword}
                onChange={(e) => setFormData({ ...formData, studentPassword: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
          </div>

          <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase pt-2">
            Academic Batch Allocation
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-slate-500 font-medium mb-1">Enrolled Class / Course</label>
              <select
                required
                value={formData.targetCourse}
                onChange={(e) => {
                  const targetCourse = e.target.value as CourseTarget;
                  const selectedCourse = courses.find((course) => getCourseTargetForCourse(course) === targetCourse);
                  const courseBatch = batches.find((batch) => batch.courseId === selectedCourse?.id);
                  setFormData({
                    ...formData,
                    targetCourse,
                    courseId: selectedCourse?.id || '',
                    batchId: courseBatch?.id || '',
                    branchId: courseBatch?.branchId || currentUser.branchId || branches[0]?.id || '',
                    totalFee: selectedCourse?.totalFee ?? formData.totalFee,
                  });
                }}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              >
                {COURSE_TARGETS.map((target) => (
                  <option key={target} value={target}>{COURSE_TARGET_LABELS[target]}</option>
                ))}
              </select>
              <p className="mt-1 text-[10px] text-slate-500">
                Class / program: {COURSE_TARGET_LABELS[formData.targetCourse]}
              </p>
            </div>
            <div>
              <label className="block text-slate-500 font-medium mb-1">Course Curriculum</label>
              <select
                required
                value={formData.courseId}
                onChange={(e) => {
                  const courseId = e.target.value;
                  const selectedCourse = targetCourses.find((course) => course.id === courseId);
                  const courseBatch = batches.find((batch) => batch.courseId === courseId);
                  setFormData({
                    ...formData,
                    courseId,
                    targetCourse: getCourseTargetForCourse(selectedCourse) || formData.targetCourse,
                    batchId: courseBatch?.id || '',
                    branchId: courseBatch?.branchId || currentUser.branchId || branches[0]?.id || '',
                    totalFee: selectedCourse?.totalFee ?? formData.totalFee,
                  });
                }}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              >
                {targetCourses.length === 0 ? (
                  <option value="" disabled>No curriculum for this target</option>
                ) : targetCourses.map((course) => (
                  <option key={course.id} value={course.id}>{course.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-500 font-medium mb-1">Batch Roster</label>
              <select
                value={formData.batchId}
                onChange={(e) => {
                  const selectedBatch = courseBatches.find((batch) => batch.id === e.target.value);
                  setFormData({
                    ...formData,
                    batchId: e.target.value,
                    branchId: selectedBatch?.branchId || formData.branchId,
                  });
                }}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              >
                {courseBatches.length === 0 ? (
                  <option value="">No batch for this course yet</option>
                ) : (
                  courseBatches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.classLevel ? `${b.classLevel === 'JEE' ? 'JEE-Mains' : b.classLevel} · ` : ''}{b.name}
                      {b.branchName ? ` · ${b.branchName}` : ''}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <div className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase pt-2">
            Parent &amp; Financial Details
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-500 font-medium mb-1">Parent / Guardian Name *</label>
              <input
                type="text"
                required
                placeholder="e.g. Ramesh Sharma"
                value={formData.parentName}
                onChange={(e) => setFormData({ ...formData, parentName: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block text-slate-500 font-medium mb-1">Parent / Guardian Email *</label>
              <input
                type="email"
                required
                autoComplete="email"
                value={formData.parentEmail}
                onChange={(e) => setFormData({ ...formData, parentEmail: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block text-slate-500 font-medium mb-1">Parent Mobile</label>
              <input
                type="text"
                placeholder="+91 98110 00000"
                value={formData.parentPhone}
                onChange={(e) => setFormData({ ...formData, parentPhone: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block text-slate-500 font-medium mb-1">Parent Login ID *</label>
              <input
                type="text"
                required
                minLength={3}
                maxLength={64}
                pattern="[A-Za-z0-9._-]+"
                autoComplete="off"
                value={formData.parentLoginId}
                onChange={(e) => setFormData({ ...formData, parentLoginId: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block text-slate-500 font-medium mb-1">Parent Initial Password *</label>
              <input
                type="password"
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                value={formData.parentPassword}
                onChange={(e) => setFormData({ ...formData, parentPassword: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block text-slate-500 font-medium mb-1">Tuition Fee (₹)</label>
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
              {(courseForSelection?.additionalFees || []).map((fee) => (
                <div key={fee.label} className="mt-1 flex justify-between text-[10px] text-slate-500">
                  <span>{fee.label}</span>
                  <span className="font-mono">₹{fee.amount.toLocaleString()}</span>
                </div>
              ))}
              <div className="mt-1 flex justify-between border-t border-slate-200 pt-1 font-semibold dark:border-slate-700">
                <span>Total Fee</span>
                <span className="font-mono text-emerald-600">
                  ₹{(Number(formData.totalFee) + (courseForSelection?.additionalFees || []).reduce((sum, fee) => sum + fee.amount, 0)).toLocaleString()}
                </span>
              </div>
              <p className="mt-1 text-[10px] text-slate-500">Tuition and additional items combined cannot exceed ₹2,00,000.</p>
            </div>
          </div>

          {createdCredentials && (
            <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
              <p className="font-semibold">Student and parent accounts created. Share each set securely:</p>
              <p className="mt-1">Student ID: <span className="font-mono">{createdCredentials.studentLoginId}</span></p>
              <p>Student password: <span className="font-mono">{createdCredentials.studentPassword}</span></p>
              <p className="mt-1">Parent ID: <span className="font-mono">{createdCredentials.parentLoginId}</span></p>
              <p>Parent password: <span className="font-mono">{createdCredentials.parentPassword}</span></p>
            </div>
          )}
          {errorMessage && <p role="alert" className="text-xs text-red-600">{errorMessage}</p>}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={handleClose}
              className="px-3.5 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
            >
              {createdCredentials ? 'Done' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !!createdCredentials}
              className="px-4 py-2 font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-xs disabled:opacity-60"
            >
              {isSubmitting ? 'Creating accounts...' : createdCredentials ? 'Accounts Created' : 'Complete Admission'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
