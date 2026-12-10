/**
 * HighStudy Teacher Dashboard & Workspace
 * Interactive attendance marking, study material uploader,
 * assignment evaluations, curriculum management, and exam desk across all tabs.
 */

import React, { useState } from 'react';
import { 
  Users, 
  BookOpen, 
  FileCheck2, 
  CalendarCheck, 
  Upload, 
  Check, 
  Plus,
  Eye,
  Clock,
  ClipboardList,
  Award,
  TrendingUp,
  Search,
  Trash2,
  MessageCircle,
  FileUp,
  FolderOpen,
  FileText,
  Video,
} from 'lucide-react';
import { useHighStudy } from '../../context/HighStudyContext';
import { UploadMaterialModal } from '../modals/UploadMaterialModal';
import { CLASS_LEVELS, COURSE_TARGETS, COURSE_TARGET_LABELS, getCourseTargetForCourse } from '@highstudy/shared-types';
import type { AssignmentSubmission, Batch, CourseTarget } from '@highstudy/shared-types';
import type { QuestionDraft } from '../../utils/parseQuestionPdf';

interface TeacherDashboardProps {
  activeTab?: string;
}

const getCourseTargetLabel = (target?: string): string => {
  if (!target) return '';
  const courseTarget = COURSE_TARGETS.find((item) => item === target);
  return courseTarget ? COURSE_TARGET_LABELS[courseTarget] : target;
};

export const TeacherDashboard: React.FC<TeacherDashboardProps> = ({ activeTab = 'overview' }) => {
  const { 
    batches, 
    courses,
    subjects,
    students, 
    materials, 
    assignments, 
    submissions, 
    markBatchAttendance, 
    evaluateSubmission,
    currentUser,
    addAssignment,
    exams,
    createExam,
    examAttempts,
    deleteStudyMaterial,
    studentTeacherQuestions,
    refreshStudentTeacherQuestions,
    answerStudentQuestion,
  } = useHighStudy();

  const getBatchTarget = (batch: Batch): CourseTarget | undefined => {
    const course = courses.find((item) => item.id === batch.courseId);
    return getCourseTargetForCourse(course) ??
      COURSE_TARGETS.find((target) => target === batch.classLevel);
  };
  const initialExamClass: CourseTarget =
    batches.map(getBatchTarget).find((target): target is CourseTarget => Boolean(target)) || '10th';
  const [selectedBatchId, setSelectedBatchId] = useState<string>(batches[0]?.id || '');
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isAddAsnOpen, setIsAddAsnOpen] = useState(false);
  const [attendanceSavedMessage, setAttendanceSavedMessage] = useState<string | null>(null);

  // Filter students by selected batch, or show all if batch has no explicit filter
  const batchStudents = students.filter((s) => !selectedBatchId || s.batchId === selectedBatchId);
  const displayStudents = batchStudents.length > 0 ? batchStudents : students;

  // Local attendance status tracking before save
  const [attendanceStatusMap, setAttendanceStatusMap] = useState<Record<string, 'PRESENT' | 'ABSENT' | 'LATE'>>({});

  // Submissions review
  const [selectedSubmission, setSelectedSubmission] = useState<AssignmentSubmission | null>(null);
  const [evalMarks, setEvalMarks] = useState<number>(45);
  const [evalFeedback, setEvalFeedback] = useState<string>('Strong analytical approach and clear steps.');

  // New Assignment form state
  const [newAsnTitle, setNewAsnTitle] = useState('');
  const [newAsnMaxMarks, setNewAsnMaxMarks] = useState(50);

  // New Exam creation state
  const [isCreateExamOpen, setIsCreateExamOpen] = useState(false);
  const [selectedExamClass, setSelectedExamClass] = useState<CourseTarget>(initialExamClass);
  const [selectedExamBatchId, setSelectedExamBatchId] = useState(
    batches.find((batch) => getBatchTarget(batch) === initialExamClass)?.id || '',
  );
  const [newExamTitle, setNewExamTitle] = useState('');
  const [newExamDuration, setNewExamDuration] = useState(45);
  const [newExamMarks, setNewExamMarks] = useState(20);
  const [newExamNegativeMarks, setNewExamNegativeMarks] = useState(0);
  const [examCreateError, setExamCreateError] = useState('');
  const [isCreatingExam, setIsCreatingExam] = useState(false);
  const [examQuestionDrafts, setExamQuestionDrafts] = useState<QuestionDraft[]>([{
    questionText: '',
    options: ['', '', '', ''],
    correctOptionIndex: 0,
    explanation: '',
  }]);
  const [isQuestionPdfLoading, setIsQuestionPdfLoading] = useState(false);
  const [questionAnswerDrafts, setQuestionAnswerDrafts] = useState<Record<string, string>>({});
  const [questionAnswerError, setQuestionAnswerError] = useState('');
  const [savingAnswerId, setSavingAnswerId] = useState<string | null>(null);
  const examBatchesForClass = batches.filter((batch) => getBatchTarget(batch) === selectedExamClass);
  const selectedExamBatch = batches.find((batch) => batch.id === selectedExamBatchId);
  const selectedExamCourse = courses.find((course) => course.id === selectedExamBatch?.courseId);

  const getStudentStatus = (studentId: string): 'PRESENT' | 'ABSENT' | 'LATE' => {
    return attendanceStatusMap[studentId] || 'PRESENT';
  };

  const handleToggleAttendance = (studentId: string, status: 'PRESENT' | 'ABSENT' | 'LATE') => {
    setAttendanceStatusMap((prev) => ({
      ...prev,
      [studentId]: status,
    }));
  };

  const handleSaveAttendance = () => {
    if (displayStudents.length === 0) return;
    const currentBatch = batches.find((b) => b.id === selectedBatchId) || batches[0];
    const records = displayStudents.map((s) => ({
      studentId: s.id,
      studentName: s.fullName,
      roll: s.rollNumber,
      status: getStudentStatus(s.id),
    }));

    markBatchAttendance(
      currentBatch?.id || 'batch-01',
      currentBatch?.name || 'Assigned Cohort',
      records,
      currentUser.name
    );

    setAttendanceSavedMessage(`Attendance logged for ${records.length} students! Data synced to student & parent portals.`);
    setTimeout(() => setAttendanceSavedMessage(null), 4000);
  };

  const handleSaveEvaluation = () => {
    if (!selectedSubmission) return;
    evaluateSubmission(selectedSubmission.id, evalMarks, evalFeedback);
    setSelectedSubmission(null);
  };

  const handleCreateAssignment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAsnTitle.trim()) return;

    addAssignment({
      title: newAsnTitle.trim(),
      description: 'Solve all numerical calculation exercises and show complete free-body force equations.',
      subjectId: 'subj-01',
      subjectName: 'Physics for Medical',
      batchId: selectedBatchId || batches[0]?.id || 'batch-01',
      batchName: batches.find((b) => b.id === selectedBatchId)?.name || 'NEET Achievers A1',
      assignedByTeacherName: currentUser.name,
      dueDate: new Date(Date.now() + 7 * 86400000).toISOString(),
      maxMarks: Number(newAsnMaxMarks) || 50,
    });

    setNewAsnTitle('');
    setIsAddAsnOpen(false);
  };

  const handleCreateExamSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newExamTitle.trim()) return;
    const selectedBatch = batches.find((batch) => batch.id === selectedExamBatchId);
    const selectedCourse = courses.find((course) => course.id === selectedBatch?.courseId);
    if (!selectedBatch || !selectedCourse || getBatchTarget(selectedBatch) !== selectedExamClass) {
      setExamCreateError('Choose a class and one of its batches with a configured course before publishing.');
      return;
    }
    if (examQuestionDrafts.some((question) =>
      !question.questionText.trim() ||
      question.options.some((option) => !option.trim()) ||
      question.correctOptionIndex === null,
    )) {
      setExamCreateError('Each question needs text, four options, and a selected correct answer.');
      return;
    }

    const questionMarks = Number(newExamMarks) || 1;
    const subject = subjects.find((item) => item.courseId === selectedCourse.id) || subjects[0];
    setIsCreatingExam(true);
    try {
      await createExam({
        title: newExamTitle.trim(),
        classLevel: selectedExamClass,
        courseId: selectedCourse.id,
        courseName: selectedCourse.name,
        batchIds: [selectedBatch.id],
        batchNames: [selectedBatch.name],
        totalQuestions: examQuestionDrafts.length,
        totalMarks: questionMarks * examQuestionDrafts.length,
        passingMarks: Math.ceil(questionMarks * examQuestionDrafts.length * 0.4),
        durationMinutes: Number(newExamDuration) || 45,
        startsAt: new Date().toISOString(),
        endsAt: new Date(Date.now() + 7 * 86400000).toISOString(),
        type: 'MOCK_TEST',
        questions: examQuestionDrafts.map((draft, questionIndex) => ({
          id: `question-${Date.now()}-${questionIndex + 1}`,
          subjectId: subject?.id || selectedCourse.id,
          subjectName: subject?.name || selectedCourse.name,
          questionText: draft.questionText.trim(),
          difficulty: 'MEDIUM',
          options: draft.options.map((optionText, index) => ({
            id: `option-${index + 1}`,
            optionText: optionText.trim(),
            isCorrect: index === draft.correctOptionIndex,
          })),
          explanation: draft.explanation.trim(),
          marks: questionMarks,
          negativeMarks: Number(newExamNegativeMarks) || 0,
        })),
      });
    } catch (error) {
      setExamCreateError(error instanceof Error ? error.message : 'Could not publish assessment.');
      return;
    } finally {
      setIsCreatingExam(false);
    }

    setNewExamTitle('');
    setExamQuestionDrafts([{
      questionText: '',
      options: ['', '', '', ''],
      correctOptionIndex: 0,
      explanation: '',
    }]);
    setExamCreateError('');
    setIsCreateExamOpen(false);
  };

  const handleQuestionPdfImport = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      setExamCreateError('PDF files must be 20 MB or smaller.');
      return;
    }

    setIsQuestionPdfLoading(true);
    setExamCreateError('');
    try {
      const { parseQuestionPdf } = await import('../../utils/parseQuestionPdf');
      const questions = await parseQuestionPdf(file);
      setExamQuestionDrafts(questions);
    } catch (error) {
      setExamCreateError(error instanceof Error ? error.message : 'Could not read questions from this PDF.');
    } finally {
      setIsQuestionPdfLoading(false);
    }
  };

  const handleQuestionAnswer = async (questionId: string) => {
    const answerText = questionAnswerDrafts[questionId]?.trim();
    if (!answerText) {
      setQuestionAnswerError('Write an answer before submitting.');
      return;
    }
    setSavingAnswerId(questionId);
    setQuestionAnswerError('');
    try {
      await answerStudentQuestion(questionId, answerText);
      setQuestionAnswerDrafts((drafts) => ({ ...drafts, [questionId]: '' }));
    } catch (error) {
      setQuestionAnswerError(error instanceof Error ? error.message : 'Could not save your answer.');
      await refreshStudentTeacherQuestions().catch((refreshError: unknown) => {
        console.error('Could not reload teacher questions after an answer failed:', refreshError);
      });
    } finally {
      setSavingAnswerId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Teacher Workspace Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            Faculty Workspace — {currentUser.name}
          </h1>
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1">
            <span>Biology Academic Division</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{batches.length} Assigned Batches</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{students.length} Enrolled Students</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsUploadModalOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Material / VOD</span>
          </button>

          <button
            onClick={() => setIsAddAsnOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-blue-500" />
            <span>Post Assignment</span>
          </button>
        </div>
      </div>

      {/* KPI Cards (Overview) */}
      {(activeTab === 'overview' || !activeTab) && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>Assigned Batches</span>
              <Users className="w-4 h-4 text-blue-500" />
            </div>
            <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white tabular-nums">
              {batches.length} Cohorts
            </div>
            <div className="text-[11px] text-slate-500">
              {students.length} active students
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>Study Materials &amp; VODs</span>
              <BookOpen className="w-4 h-4 text-emerald-500" />
            </div>
            <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white tabular-nums">
              {materials.length} Resources
            </div>
            <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
              Available across all student devices
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>Submissions for Review</span>
              <FileCheck2 className="w-4 h-4 text-amber-500" />
            </div>
            <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white tabular-nums">
              {submissions.filter((s) => s.status === 'PENDING').length} Pending
            </div>
            <div className="text-[11px] text-amber-600 dark:text-amber-400">
              {submissions.filter((s) => s.status === 'EVALUATED').length} Evaluated
            </div>
          </div>
        </div>
      )}

      {/* TAB: BATCHES */}
      {activeTab === 'batches' && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">My Academic Cohorts &amp; Student Roster</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Classroom timings, student enrollments, and syllabus progress
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {batches.map((batch) => {
              const enrolled = students.filter((s) => s.batchId === batch.id);
              return (
                <div
                  key={batch.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 space-y-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white text-sm">{batch.name}</div>
                      <div className="text-slate-500 text-[11px]">
                        {batch.classLevel ? `${batch.classLevel} · ` : ''}{batch.courseName}
                      </div>
                    </div>
                    <span className="font-mono text-[10px] text-slate-400 uppercase bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">
                      {batch.code}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center pt-2 border-t border-slate-200/60 dark:border-slate-700/60 text-[11px]">
                    <div>
                      <div className="text-slate-400">Room</div>
                      <div className="font-semibold text-slate-900 dark:text-white">{batch.roomNumber}</div>
                    </div>
                    <div>
                      <div className="text-slate-400">Schedule</div>
                      <div className="font-semibold text-slate-900 dark:text-white">{batch.timing}</div>
                    </div>
                    <div>
                      <div className="text-slate-400">Enrolled</div>
                      <div className="font-semibold text-blue-600 font-mono">{enrolled.length} Students</div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-200/60 dark:border-slate-700/60 flex items-center justify-between">
                    <span className="text-[11px] text-slate-500">Physical Campus: {batch.branchName}</span>
                    <button
                      onClick={() => {
                        setSelectedBatchId(batch.id);
                        handleToggleAttendance(batch.id, 'PRESENT');
                      }}
                      className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      View Student Roster →
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Attendance Marking Module */}
      {(activeTab === 'overview' || activeTab === 'attendance') && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <CalendarCheck className="w-4 h-4 text-blue-600" />
                <span>Mark Lecture Attendance</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Select batch and toggle individual student attendance status
              </p>
            </div>

            <div className="flex items-center gap-2">
              <select
                value={selectedBatchId}
                onChange={(e) => setSelectedBatchId(e.target.value)}
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
              >
                {batches.length === 0 ? (
                  <option value="">No batch created</option>
                ) : (
                  batches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name} ({b.roomNumber})</option>
                  ))
                )}
              </select>

              <button
                onClick={handleSaveAttendance}
                disabled={displayStudents.length === 0}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 rounded-lg transition-colors flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Save Attendance Record</span>
              </button>
            </div>
          </div>

          {attendanceSavedMessage && (
            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-lg text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-600" />
              <span>{attendanceSavedMessage}</span>
            </div>
          )}

          {displayStudents.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
              No students enrolled in this batch yet. Use the Super Admin portal to admit students.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              {displayStudents.map((student) => {
                const currentStatus = getStudentStatus(student.id);
                return (
                  <div
                    key={student.id}
                    className="px-4 py-3 flex items-center justify-between text-xs bg-white dark:bg-slate-900 hover:bg-slate-50/50 dark:hover:bg-slate-800/50"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center font-bold text-slate-700 dark:text-slate-300 text-xs">
                        {student.fullName.charAt(0)}
                      </div>
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">{student.fullName}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {student.rollNumber} · Current Rate: {student.attendanceRate}%
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      {(['PRESENT', 'ABSENT', 'LATE'] as const).map((status) => {
                        const isActive = currentStatus === status;
                        return (
                          <button
                            key={status}
                            onClick={() => handleToggleAttendance(student.id, status)}
                            className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                              isActive
                                ? status === 'PRESENT'
                                ? 'bg-emerald-600 text-white'
                                : status === 'ABSENT'
                                ? 'bg-red-600 text-white'
                                : 'bg-amber-600 text-white'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
                            }`}
                          >
                            {status}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Materials List Section (if activeTab is 'materials' or 'overview') */}
      {(activeTab === 'materials' || activeTab === 'overview') && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Uploaded Study Materials &amp; VODs</h2>
              <p className="text-xs text-slate-500">Resources published by faculty</p>
            </div>
            <button
              onClick={() => setIsUploadModalOpen(true)}
              className="text-xs text-blue-600 dark:text-blue-400 font-semibold hover:underline"
            >
              + Upload New Resource
            </button>
          </div>

          <div className="space-y-5">
            {[...CLASS_LEVELS, 'Any class'].map((classLevel) => {
              const classMaterials = materials.filter((mat) =>
                classLevel === 'Any class' ? !mat.classLevel : mat.classLevel === classLevel,
              );

              const notes = classMaterials.filter((mat) => mat.type !== 'VIDEO_LECTURE');
              const videos = classMaterials.filter((mat) => mat.type === 'VIDEO_LECTURE');

              return (
                <section key={classLevel} className="space-y-3">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                    <FolderOpen className="w-4 h-4 text-amber-500" />
                    {classLevel} Class
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {[
                      { label: 'Notes', icon: FileText, items: notes },
                      { label: 'Videos', icon: Video, items: videos },
                    ].map(({ label, icon: FolderIcon, items }) => (
                      <div key={label} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/20 p-3 space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
                            <FolderIcon className="w-4 h-4 text-blue-600" />
                            {label}
                          </div>
                          <span className="text-[10px] text-slate-400">{items.length} items</span>
                        </div>

                        {items.length === 0 ? (
                          <p className="py-3 text-center text-[11px] text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
                            No {label.toLowerCase()} uploaded
                          </p>
                        ) : items.map((mat) => (
                          <div key={mat.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs space-y-1.5">
                            <div className="flex justify-between gap-2">
                              <span className="font-semibold text-blue-600">{mat.subjectName}</span>
                              <span className="font-mono text-[10px] text-slate-400 shrink-0">{mat.type.replace('_', ' ')}</span>
                            </div>
                            <div className="font-bold text-slate-900 dark:text-white">{mat.title}</div>
                            <div className="text-[11px] text-slate-500 line-clamp-1">{mat.description}</div>
                            <div className="pt-2 border-t border-slate-200/60 dark:border-slate-700/60 flex items-center justify-between">
                              <span className="text-[10px] text-slate-400 font-mono">
                                {mat.fileSizeBytes !== undefined
                                  ? mat.fileSizeBytes >= 1024 * 1024 * 1024
                                    ? `${(mat.fileSizeBytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
                                    : `${(mat.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB`
                                  : `${mat.durationMinutes} mins`}
                              </span>
                              <div className="flex items-center gap-3">
                                {mat.fileUrl && (
                                  <a href={mat.fileUrl} target="_blank" rel="noreferrer" className="font-semibold text-blue-600 hover:underline">Open</a>
                                )}
                                <button
                                  onClick={() => {
                                    void deleteStudyMaterial(mat.id).catch((error: unknown) => {
                                      console.error('Failed to remove shared study material:', error);
                                    });
                                  }}
                                  className="text-red-500 hover:text-red-700 p-1"
                                  title="Remove resource"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}

      {/* Assignment Evaluation Section */}
      {(activeTab === 'overview' || activeTab === 'assignments') && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Student Homework Submissions</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Grade student solution files and return personalized comments
              </p>
            </div>
            <button
              onClick={() => setIsAddAsnOpen(true)}
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
            >
              + Create Assignment
            </button>
          </div>

          {submissions.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
              No homework submissions turned in yet.
            </div>
          ) : (
            <div className="space-y-3">
              {submissions.map((sub) => (
                <div
                  key={sub.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 space-y-3 text-xs"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white text-sm">
                        {sub.studentName}
                      </span>
                      <div className="text-slate-500 text-[11px] mt-0.5">
                        Submitted: {new Date(sub.submittedAt).toLocaleDateString()} {sub.remarks && `· "${sub.remarks}"`}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="font-mono text-emerald-600 font-bold tabular-nums">
                        {sub.obtainedMarks !== undefined ? `${sub.obtainedMarks} Marks Awarded` : 'Pending Review'}
                      </span>
                      <button
                        onClick={() => {
                          setSelectedSubmission(sub);
                          setEvalMarks(sub.obtainedMarks || 45);
                          setEvalFeedback(sub.teacherFeedback || 'Well structured calculations.');
                        }}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg hover:opacity-90"
                      >
                        {sub.status === 'EVALUATED' ? 'Edit Evaluation' : 'Evaluate'}
                      </button>
                    </div>
                  </div>

                  {sub.teacherFeedback && (
                    <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                      <strong className="text-slate-900 dark:text-white">Teacher Feedback: </strong>
                      {sub.teacherFeedback}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: EXAMS / TEST CREATION DESK */}
      {activeTab === 'exams' && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-purple-600" />
                <span>Test Creation &amp; Examination Desk</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Design mock exams, schedule diagnostic assessments, and analyze cohort attempts
              </p>
            </div>

            <button
              onClick={() => setIsCreateExamOpen(true)}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg flex items-center gap-1.5 shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create New Mock Assessment</span>
            </button>
          </div>

          <div className="space-y-3">
            {exams.map((ex) => (
              <div
                key={ex.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900 dark:text-white text-sm">{ex.title}</span>
                  <span className="px-2 py-0.5 rounded font-mono text-[10px] bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-bold">
                    {ex.status}
                  </span>
                </div>

                <div className="text-slate-500 text-[11px]">
                  {ex.classLevel && `${getCourseTargetLabel(ex.classLevel)} · `}
                  Course: {ex.courseName} · Batches: {ex.batchNames.join(', ')}
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-200/60 dark:border-slate-700/60 text-slate-600 dark:text-slate-400">
                  <span className="font-mono tabular-nums">{ex.durationMinutes} Minutes</span>
                  <span className="font-mono tabular-nums">{ex.totalQuestions} Questions · {ex.totalMarks} Marks</span>
                  <span className="font-mono tabular-nums text-blue-600 font-semibold">
                    {examAttempts.filter((a) => a.examId === ex.id).length} Attempts Recorded
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'qna' && (
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <MessageCircle className="h-4 w-4 text-blue-600" />
                Student Questions
              </h2>
              <p className="mt-1 text-xs text-slate-500">Reply to students assigned directly to you.</p>
            </div>
            <button
              type="button"
              onClick={() => void refreshStudentTeacherQuestions().catch((error: unknown) =>
                setQuestionAnswerError(error instanceof Error ? error.message : 'Could not refresh questions.'),
              )}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Refresh
            </button>
          </div>

          {questionAnswerError && <p role="alert" className="text-xs text-red-600">{questionAnswerError}</p>}
          {studentTeacherQuestions.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500 dark:border-slate-800">
              No student questions yet. New questions will appear here.
            </div>
          ) : (
            <div className="space-y-3">
              {studentTeacherQuestions.map((question) => (
                <article key={question.id} className="space-y-3 rounded-xl border border-slate-200 p-4 text-xs dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {question.studentName} <span className="font-normal text-slate-500">· {question.subjectName}</span>
                    </div>
                    <time className="text-[11px] text-slate-500">{new Date(question.createdAt).toLocaleString()}</time>
                  </div>
                  <p className="whitespace-pre-wrap leading-relaxed text-slate-700 dark:text-slate-300">{question.questionText}</p>
                  {question.answerText && (
                    <div className="rounded-lg bg-emerald-50 p-3 text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
                      <strong>Current answer:</strong> {question.answerText}
                    </div>
                  )}
                  <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <label className="block font-medium text-slate-600 dark:text-slate-300" htmlFor={`answer-${question.id}`}>
                      {question.answerText ? 'Update your answer' : 'Your answer'}
                    </label>
                    <textarea
                      id={`answer-${question.id}`}
                      rows={3}
                      maxLength={5000}
                      value={questionAnswerDrafts[question.id] ?? question.answerText ?? ''}
                      onChange={(event) => setQuestionAnswerDrafts((drafts) => ({
                        ...drafts,
                        [question.id]: event.target.value,
                      }))}
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      placeholder="Write a clear explanation for the student"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={savingAnswerId === question.id}
                        onClick={() => void handleQuestionAnswer(question.id)}
                        className="rounded-lg bg-blue-600 px-3 py-2 font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        {savingAnswerId === question.id ? 'Saving…' : question.answerText ? 'Update Answer' : 'Send Answer'}
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Create Exam Modal */}
      {isCreateExamOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 rounded-xl p-5 border border-slate-200 dark:border-slate-800 space-y-3 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Design Online Mock Assessment</h3>
            <form onSubmit={handleCreateExamSubmit} className="space-y-3 text-xs">
              {examCreateError && <p role="alert" className="text-xs text-red-600">{examCreateError}</p>}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block font-medium text-slate-500">
                  Class *
                  <select
                    required
                    value={selectedExamClass}
                    onChange={(event) => {
                      const nextTarget = COURSE_TARGETS.find((target) => target === event.target.value);
                      if (!nextTarget) return;
                      setSelectedExamClass(nextTarget);
                      setSelectedExamBatchId(batches.find((batch) => getBatchTarget(batch) === nextTarget)?.id || '');
                      setExamCreateError('');
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    {COURSE_TARGETS.map((target) => (
                      <option key={target} value={target}>{COURSE_TARGET_LABELS[target]}</option>
                    ))}
                  </select>
                </label>
                <label className="block font-medium text-slate-500">
                  Batch *
                  <select
                    required
                    value={selectedExamBatchId}
                    onChange={(event) => {
                      setSelectedExamBatchId(event.target.value);
                      setExamCreateError('');
                    }}
                    disabled={examBatchesForClass.length === 0}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="">
                      {examBatchesForClass.length ? 'Select a batch' : 'No batches for this class'}
                    </option>
                    {examBatchesForClass.map((batch) => (
                      <option key={batch.id} value={batch.id}>{batch.name}</option>
                    ))}
                  </select>
                </label>
              </div>
              {examBatchesForClass.length === 0 ? (
                <p className="text-[11px] text-amber-700 dark:text-amber-300">
                  Create a batch for {COURSE_TARGET_LABELS[selectedExamClass]} in Batch Schedules before publishing this assessment.
                </p>
              ) : selectedExamCourse ? (
                <p className="text-[11px] text-slate-500">
                  Course: {selectedExamCourse.name} · Questions will be assigned to students in the selected batch.
                </p>
              ) : selectedExamBatch ? (
                <p role="alert" className="text-[11px] text-red-600">
                  The selected batch has no configured course. Update the batch before publishing.
                </p>
              ) : null}
              <div>
                <label className="block text-slate-500 mb-1 font-medium">Exam Title *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. NEET Grand Physics Mock — Rotational Dynamics & Gravitation"
                  value={newExamTitle}
                  onChange={(e) => setNewExamTitle(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-500 mb-1 font-medium">Duration (Mins)</label>
                  <input
                    type="number"
                    min="1"
                    value={newExamDuration}
                    onChange={(e) => setNewExamDuration(parseInt(e.target.value) || 45)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1 font-medium">Question Marks</label>
                  <input
                    type="number"
                    min="1"
                    value={newExamMarks}
                    onChange={(e) => setNewExamMarks(parseInt(e.target.value) || 20)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1 font-medium">Negative Marks</label>
                  <input
                    type="number"
                    min="0"
                    step="0.25"
                    value={newExamNegativeMarks}
                    onChange={(e) => setNewExamNegativeMarks(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-mono"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="flex w-fit cursor-pointer items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 font-semibold text-blue-700 hover:bg-blue-100 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-300">
                  <FileUp className="h-4 w-4" />
                  {isQuestionPdfLoading ? 'Reading PDF…' : 'Import questions from PDF'}
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    disabled={isQuestionPdfLoading}
                    onChange={(event) => void handleQuestionPdfImport(event)}
                    className="sr-only"
                  />
                </label>
                <p className="text-[10px] leading-relaxed text-slate-500">
                  PDF text is extracted in this browser. Numbered questions and A–D options are recognized; review every question and correct answer before publishing. Scanned/image-only PDFs need OCR and are not supported.
                </p>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-500">Questions *</span>
                <button
                  type="button"
                  onClick={() => setExamQuestionDrafts((drafts) => [...drafts, {
                    questionText: '',
                    options: ['', '', '', ''],
                    correctOptionIndex: 0,
                    explanation: '',
                  }])}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-blue-600 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  + Add question
                </button>
              </div>

              {examQuestionDrafts.map((draft, questionIndex) => (
                <fieldset key={questionIndex} className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                  <div className="flex items-center justify-between">
                    <legend className="font-semibold text-slate-700 dark:text-slate-200">Question {questionIndex + 1}</legend>
                    {examQuestionDrafts.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Remove question ${questionIndex + 1}`}
                        onClick={() => setExamQuestionDrafts((drafts) => drafts.filter((_, index) => index !== questionIndex))}
                        className="rounded p-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <textarea
                    required
                    rows={3}
                    value={draft.questionText}
                    onChange={(event) => setExamQuestionDrafts((drafts) =>
                      drafts.map((item, index) => index === questionIndex ? { ...item, questionText: event.target.value } : item),
                    )}
                    placeholder="Write the question students will answer"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />

                  <div className="space-y-2">
                    <div className="font-medium text-slate-500">Answer options (select the correct answer) *</div>
                    {draft.options.map((option, optionIndex) => (
                      <div key={optionIndex}>
                        <label className="mb-1 block text-slate-500">Option {String.fromCharCode(65 + optionIndex)}</label>
                        <div className="flex items-center gap-2">
                          <input
                            type="radio"
                            name={`correct-exam-option-${questionIndex}`}
                            aria-label={`Mark option ${String.fromCharCode(65 + optionIndex)} as correct for question ${questionIndex + 1}`}
                            checked={draft.correctOptionIndex === optionIndex}
                            onChange={() => setExamQuestionDrafts((drafts) =>
                              drafts.map((item, index) => index === questionIndex ? { ...item, correctOptionIndex: optionIndex } : item),
                            )}
                            className="h-4 w-4 accent-blue-600"
                          />
                          <input
                            type="text"
                            required
                            value={option}
                            onChange={(event) => setExamQuestionDrafts((drafts) =>
                              drafts.map((item, index) => index === questionIndex
                                ? { ...item, options: item.options.map((value, valueIndex) => valueIndex === optionIndex ? event.target.value : value) }
                                : item,
                              ),
                            )}
                            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  <div>
                    <label className="mb-1 block font-medium text-slate-500">Answer Explanation</label>
                    <textarea
                      rows={2}
                      value={draft.explanation}
                      onChange={(event) => setExamQuestionDrafts((drafts) =>
                        drafts.map((item, index) => index === questionIndex ? { ...item, explanation: event.target.value } : item),
                      )}
                      placeholder="Explain why the selected answer is correct"
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                </fieldset>
              ))}

              <p className="text-[10px] text-slate-500">
                The assessment will be assigned to {selectedExamBatch?.name || 'the selected batch'} for {COURSE_TARGET_LABELS[selectedExamClass]}.
              </p>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsCreateExamOpen(false)}
                  className="px-3 py-1.5 text-slate-500"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreatingExam}
                  className="px-4 py-1.5 font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isCreatingExam ? 'Publishing...' : 'Publish Assessment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Post Assignment Modal */}
      {isAddAsnOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-xl p-5 border border-slate-200 dark:border-slate-800 space-y-3 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Post New Assignment Task</h3>
            <form onSubmit={handleCreateAssignment} className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-500 mb-1 font-medium">Assignment Title *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Thermodynamics Carnot Cycle Practice Set 04"
                  value={newAsnTitle}
                  onChange={(e) => setNewAsnTitle(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1 font-medium">Max Marks</label>
                <input
                  type="number"
                  value={newAsnMaxMarks}
                  onChange={(e) => setNewAsnMaxMarks(parseInt(e.target.value) || 50)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-mono tabular-nums"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsAddAsnOpen(false)}
                  className="px-3 py-1.5 text-slate-500"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700"
                >
                  Publish Assignment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Evaluate Modal */}
      {selectedSubmission && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-xl p-5 border border-slate-200 dark:border-slate-800 space-y-4 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Evaluate Homework — {selectedSubmission.studentName}
            </h3>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-500 mb-1 font-medium">Award Marks</label>
                <input
                  type="number"
                  value={evalMarks}
                  onChange={(e) => setEvalMarks(parseFloat(e.target.value))}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-mono tabular-nums"
                />
              </div>

              <div>
                <label className="block text-slate-500 mb-1 font-medium">Pedagogical Review &amp; Remarks</label>
                <textarea
                  rows={3}
                  value={evalFeedback}
                  onChange={(e) => setEvalFeedback(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                onClick={() => setSelectedSubmission(null)}
                className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-400"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveEvaluation}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700"
              >
                Save Marks
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Study Material Modal */}
      <UploadMaterialModal
        isOpen={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
        teacherName={currentUser.name}
      />
    </div>
  );
};
