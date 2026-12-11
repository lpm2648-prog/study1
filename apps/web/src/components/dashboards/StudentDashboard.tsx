/**
 * HighStudy Student Dashboard — Premium Smart Learning Experience
 * Real interactive video lectures, downloadable notes, online assessments,
 * assignment submissions, instant AI tutor mentorship, and fee records across all tabs.
 */

import React, { useEffect, useState } from 'react';
import { 
  BookOpen, 
  CalendarCheck, 
  Flame, 
  TrendingUp, 
  Play, 
  FileText, 
  Download, 
  Video, 
  Clock, 
  Sparkles,
  Award,
  Send,
  Eye,
  CheckCircle2,
  X,
  CreditCard,
  HelpCircle,
  FileCheck2,
  Target,
  FolderOpen,
} from 'lucide-react';
import { useHighStudy } from '../../context/HighStudyContext';
import { FeeStatementModal } from '../modals/FeeStatementModal';
import type { Course, FeeComponent, StudyMaterial, Assignment } from '@highstudy/shared-types';
import {
  getSharedFileDownloadUrl,
  loadSharedFiles,
  loadSharedFolders,
} from '../../services/fileManagerClient';
import type { SharedFile, SharedFolder } from '../../services/fileManagerClient';

interface StudentDashboardProps {
  activeTab?: string;
  onLaunchExam: (examId: string) => void;
  onOpenAiTutor: () => void;
}

export const StudentDashboard: React.FC<StudentDashboardProps> = ({
  activeTab = 'overview',
  onLaunchExam,
  onOpenAiTutor,
}) => {
  const { 
    currentUser,
    students, 
    courses,
    materials, 
    assignments, 
    exams, 
    examAttempts, 
    submitAssignment,
    submissions,
    feePayments,
    timetable,
    questionTeachers,
    studentTeacherQuestions,
    askTeacherQuestion,
    refreshStudentTeacherQuestions,
  } = useHighStudy();

  const student = students.find((record) => record.userId === currentUser.id) || students[0];
  const studentCourse = courses.find((course) => course.id === student?.courseId);
  const [isFeeStatementOpen, setIsFeeStatementOpen] = useState(false);

  const [activeLearningTab, setActiveLearningTab] = useState<'NOTES' | 'VIDEOS'>('NOTES');
  const [selectedSubject, setSelectedSubject] = useState<string>('ALL');
  const [sharedFiles, setSharedFiles] = useState<SharedFile[]>([]);
  const [sharedFolders, setSharedFolders] = useState<SharedFolder[]>([]);
  const [sharedFilesLoading, setSharedFilesLoading] = useState(true);
  const [sharedFilesError, setSharedFilesError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setSharedFilesLoading(true);
    Promise.all([loadSharedFiles(), loadSharedFolders()])
      .then(([files, folders]) => {
        if (!cancelled) {
          setSharedFiles(files);
          setSharedFolders(folders);
          setSharedFilesError('');
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setSharedFilesError(error instanceof Error ? error.message : 'Could not load shared files.');
        }
      })
      .finally(() => {
        if (!cancelled) setSharedFilesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Assignment Submission Modal
  const [selectedAssignmentForSubmission, setSelectedAssignmentForSubmission] = useState<Assignment | null>(null);
  const [submissionUrl, setSubmissionUrl] = useState('');
  const [submissionRemarks, setSubmissionRemarks] = useState('');
  const [submissionSuccess, setSubmissionSuccess] = useState<string | null>(null);

  // Material Reader Modal
  const [activeReadingMaterial, setActiveReadingMaterial] = useState<StudyMaterial | null>(null);
  const [selectedQuestionTeacherId, setSelectedQuestionTeacherId] = useState('');
  const [selectedQuestionSubject, setSelectedQuestionSubject] = useState('');
  const [questionDraft, setQuestionDraft] = useState('');
  const [questionSendError, setQuestionSendError] = useState('');
  const [isSendingQuestion, setIsSendingQuestion] = useState(false);
  const [questionSentMessage, setQuestionSentMessage] = useState('');

  if (!student) {
    return (
      <div className="p-12 text-center space-y-3 bg-white dark:bg-slate-900 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
        <div className="text-base font-bold text-slate-900 dark:text-white">No Enrolled Student Records</div>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          No student admissions have been recorded in the central database yet. Use the Super Admin or Branch Admin portal to admit a candidate.
        </p>
      </div>
    );
  }

  const exam = exams.find((item) => {
    if (item.status === 'COMPLETED') return false;
    if (item.batchIds.includes(student.batchId) || item.batchNames.includes(student.batchName)) return true;
    return item.batchIds.length === 0 &&
      (item.batchNames.length === 0 || item.batchNames.includes('All Batches'));
  }) || null;
  const studentExamAttempts = examAttempts.filter((attempt) => attempt.studentId === student.id);
  const latestAttempt = exam
    ? studentExamAttempts.find((attempt) => attempt.examId === exam.id) || null
    : null;
  const courseFeeBreakdown: FeeComponent[] = studentCourse
    ? [{ label: 'Tuition', amount: studentCourse.totalFee }, ...(studentCourse.additionalFees || [])]
    : [];
  const courseFeeTotal = courseFeeBreakdown.reduce((sum, item) => sum + item.amount, 0);
  const feeBreakdown = student.feeBreakdown?.length
    ? student.feeBreakdown
    : courseFeeTotal === student.totalFee
      ? courseFeeBreakdown
      : [{ label: 'Program fee', amount: student.totalFee }];
  const displayClassLevel = student.classLevel || studentCourse?.classLevel;
  const selectedQuestionTeacher = questionTeachers.find((teacher) => teacher.userId === selectedQuestionTeacherId);

  const handleAskTeacher = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedQuestionTeacherId || !selectedQuestionSubject || questionDraft.trim().length < 3) {
      setQuestionSendError('Choose a teacher and subject, then enter your question.');
      return;
    }
    setIsSendingQuestion(true);
    setQuestionSendError('');
    setQuestionSentMessage('');
    try {
      await askTeacherQuestion({
        teacherUserId: selectedQuestionTeacherId,
        subjectName: selectedQuestionSubject,
        questionText: questionDraft.trim(),
      });
      setQuestionDraft('');
      setQuestionSentMessage('Your question was sent to the teacher.');
    } catch (error) {
      setQuestionSendError(error instanceof Error ? error.message : 'Could not send your question.');
    } finally {
      setIsSendingQuestion(false);
    }
  };

  const filteredMaterials = materials.filter((m) => {
    const matchesType = activeLearningTab === 'NOTES' ? m.type !== 'VIDEO_LECTURE' : m.type === 'VIDEO_LECTURE';
    const matchesSubj = selectedSubject === 'ALL' || m.subjectName.includes(selectedSubject);
    const matchesClass = !m.classLevel || !student.classLevel || m.classLevel === student.classLevel;
    return matchesType && matchesSubj && matchesClass;
  });
  const filteredSharedFiles = sharedFiles
    .filter((file) => {
      const extension = file.originalFileName.split('.').pop()?.toLowerCase();
      const isVideo = file.mimeType.toLowerCase().startsWith('video/') ||
        ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi'].includes(extension || '');
      return activeLearningTab === 'VIDEOS' ? isVideo : !isVideo;
    })
    .sort((left, right) => new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime());
  const foldersById = new Map(sharedFolders.map((folder) => [folder.id, folder]));
  const filesByFolder = new Map<string | null, SharedFile[]>();
  for (const file of filteredSharedFiles) {
    const folderId = file.folderId && foldersById.has(file.folderId) ? file.folderId : null;
    filesByFolder.set(folderId, [...(filesByFolder.get(folderId) || []), file]);
  }
  const sharedFileGroups = Array.from(filesByFolder, ([folderId, folderFiles]) => {
    const folderPath: string[] = [];
    const seenFolders = new Set<string>();
    let folder = folderId ? foldersById.get(folderId) : undefined;
    while (folder && !seenFolders.has(folder.id)) {
      seenFolders.add(folder.id);
      folderPath.unshift(folder.name);
      folder = folder.parentFolderId ? foldersById.get(folder.parentFolderId) : undefined;
    }
    return {
      id: folderId || 'unfiled',
      title: folderPath.join(' / ') || 'Shared resources',
      files: folderFiles,
    };
  }).sort((left, right) => left.title.localeCompare(right.title));

  const openSharedFile = async (file: SharedFile) => {
    setSharedFilesError('');
    const fileTab = window.open('about:blank', '_blank');
    try {
      const url = await getSharedFileDownloadUrl(file.id);
      if (fileTab) fileTab.location.href = url;
      else window.location.assign(url);
    } catch (error) {
      fileTab?.close();
      setSharedFilesError(error instanceof Error ? error.message : 'Could not open this file.');
    }
  };

  const handleAssignmentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAssignmentForSubmission) return;

    submitAssignment(
      selectedAssignmentForSubmission.id,
      student.id,
      student.fullName,
      submissionUrl || 'https://example.org/submissions/solution-set.pdf',
      submissionRemarks || 'Completed all exercises with derivations.'
    );

    setSubmissionSuccess(`Successfully submitted solutions for ${selectedAssignmentForSubmission.title}!`);
    setSelectedAssignmentForSubmission(null);
    setSubmissionUrl('');
    setSubmissionRemarks('');
    setTimeout(() => setSubmissionSuccess(null), 4000);
  };

  return (
    <div className="space-y-6">
      {/* Student Hero Banner */}
      {(activeTab === 'overview' || !activeTab) && (
      <div className="p-6 rounded-2xl bg-slate-900 text-white relative overflow-hidden shadow-lg border border-slate-800">
        <div className="relative z-10 max-w-2xl space-y-2">
          <div className="flex items-center gap-2 text-xs text-blue-400 font-semibold tracking-wide">
            <Flame className="w-4 h-4 text-amber-400 fill-amber-400" />
            <span className="font-mono tabular-nums">{student.studyStreakDays} Days Study Streak</span>
            <span aria-hidden="true">·</span>
            <span>{student.batchName}</span>
          </div>

          <h1 className="text-2xl font-bold tracking-tight">
            Welcome back, {student.fullName.split(' ')[0]}!
          </h1>
          <p className="text-xs text-slate-300 leading-relaxed">
            {displayClassLevel && <><span className="font-semibold text-white">{displayClassLevel}</span> · </>}
            Enrolled in <span className="font-semibold text-white">{student.courseName}</span> at {student.branchName}. Your lecture schedules, video classes, and interactive assessments are below.
          </p>

          <div className="pt-3 flex flex-wrap items-center gap-3">
            {exam && (
              <button
                onClick={() => onLaunchExam(exam.id)}
                className="px-4 py-2 text-xs font-semibold text-slate-900 bg-white hover:bg-slate-100 rounded-lg shadow-xs transition-colors flex items-center gap-1.5"
              >
                <Award className="w-3.5 h-3.5 text-blue-600" />
                <span>{latestAttempt ? 'Retake Assessment' : 'Launch Online Test'}</span>
              </button>
            )}

            <button
              onClick={onOpenAiTutor}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-600/80 hover:bg-blue-600 rounded-lg transition-colors flex items-center gap-1.5 backdrop-blur-xs"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              <span>Open AI Learning Mentor</span>
            </button>
          </div>
        </div>

        <div className="absolute right-0 bottom-0 w-80 h-80 bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />
      </div>
      )}

      {submissionSuccess && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-xl text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{submissionSuccess}</span>
        </div>
      )}

      {/* Progress & Academic Metrics (shown on Overview) */}
      {(activeTab === 'overview' || !activeTab) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>Overall Attendance</span>
              <CalendarCheck className="w-4 h-4 text-emerald-500" />
            </div>
            <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white tabular-nums">
              {student.attendanceRate}%
            </div>
            <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
              Meets national eligibility standards
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>Diagnostic Test Score</span>
              <TrendingUp className="w-4 h-4 text-blue-500" />
            </div>
            <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white tabular-nums">
              {latestAttempt ? `${latestAttempt.percentage}%` : `${student.overallScorePercent}%`}
            </div>
            <div className="text-[11px] text-blue-600 dark:text-blue-400">
              {latestAttempt ? `Scored ${latestAttempt.score} / ${latestAttempt.totalMarks}` : 'Based on grand tests'}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>Study Resources</span>
              <BookOpen className="w-4 h-4 text-purple-500" />
            </div>
            <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white tabular-nums">
              {materials.length} Items
            </div>
            <div className="text-[11px] text-slate-500">
              Notes, cheat sheets, and VODs
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>Course Fee Ledger</span>
              <span className="font-mono text-xs text-emerald-600 font-bold">Active</span>
            </div>
            <div className="text-2xl font-bold font-mono text-slate-900 dark:text-white tabular-nums">
              ₹{(student.paidFee / 1000).toFixed(0)}k Paid
            </div>
            <div className="text-[11px] text-slate-500">
              Pending Balance: ₹{(student.pendingFee / 1000).toFixed(0)}k
            </div>
          </div>
        </div>
      )}

      {/* TAB: LIVE & SCHEDULE */}
      {(activeTab === 'overview' || activeTab === 'live') && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Live Classes &amp; Timetable</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Join scheduled lessons directly through Google Meet.
            </p>
          </div>

          {(() => {
            const today = new Date().toLocaleDateString('en-CA');
            const now = new Date();
            const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
            const studentClasses = [...timetable]
              .filter((slot) => slot.batchId === student.batchId)
              .sort((a, b) =>
                `${a.dayOfWeek}T${a.startTime}`.localeCompare(`${b.dayOfWeek}T${b.startTime}`),
              );

            if (studentClasses.length === 0) {
              return (
                <div className="p-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                  No live classes have been scheduled for your batch yet.
                </div>
              );
            }

            return (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {studentClasses.map((slot) => {
                  const isToday = slot.dayOfWeek === today;
                  const isPast = slot.dayOfWeek < today ||
                    (isToday && slot.endTime <= currentTime);
                  const isLive = isToday &&
                    slot.startTime <= currentTime &&
                    currentTime < slot.endTime;
                  const meetUrl = slot.liveClassUrl || slot.room;
                  const validMeetUrl = /^https:\/\/meet\.google\.com\//i.test(meetUrl);
                  const status = isLive ? 'Live Now' : isPast ? 'Completed' : 'Upcoming';

                  return (
                    <div
                      key={slot.id}
                      className={`p-4 rounded-xl border space-y-3 ${
                        isLive
                          ? 'border-emerald-300 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-sm text-slate-900 dark:text-white">
                          {slot.subjectName}
                        </span>
                        <span className={`text-[10px] font-bold uppercase ${
                          isLive ? 'text-emerald-600' : isPast ? 'text-slate-400' : 'text-blue-600'
                        }`}>
                          {status}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500">
                        {slot.dayOfWeek} · {slot.startTime}–{slot.endTime}
                      </div>
                      <div className="text-xs text-slate-500">
                        Teacher: {slot.teacherName}
                      </div>
                      {validMeetUrl && !isPast ? (
                        <a
                          href={meetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`w-full inline-flex justify-center items-center rounded-lg py-2.5 text-xs font-semibold text-white ${
                            isLive ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-blue-600 hover:bg-blue-700'
                          }`}
                        >
                          {isLive ? 'Join Google Meet' : 'Open Meet Link'}
                        </a>
                      ) : (
                        <p className="text-[11px] text-slate-400">
                          {isPast ? 'This class has ended.' : 'Meet link is not available.'}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>
      )}
      {/* TAB: EXAMS / ONLINE TESTS */}
      {(activeTab === 'overview' || activeTab === 'exams') && (
        <div className="space-y-4">
          {exam ? (
            <div className="p-5 rounded-xl bg-blue-50/60 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50 flex flex-col md:flex-row items-center justify-between gap-4">
              <div className="space-y-1 text-center md:text-left">
                <div className="flex items-center justify-center md:justify-start gap-2 text-xs font-bold text-blue-600 dark:text-blue-400">
                  <span>{exam.type.replace(/_/g, ' ')}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {exam.questions.some((question) => question.negativeMarks > 0)
                      ? 'Timed Assessment with Negative Marking'
                      : 'Timed Assessment'}
                  </span>
                </div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">{exam.title}</h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Duration: {exam.durationMinutes} mins · Total Marks: {exam.totalMarks} · Auto-evaluated instantly on submission
                </p>
              </div>

              <div className="flex items-center gap-3">
                {latestAttempt && (
                  <div className="text-right text-xs">
                    <div className="font-mono font-bold text-emerald-600 tabular-nums">
                      Score: {latestAttempt.score} / {latestAttempt.totalMarks} ({latestAttempt.accuracy}% accuracy)
                    </div>
                    <div className="text-[11px] text-slate-500">Cohort Rank #{latestAttempt.rank}</div>
                  </div>
                )}

                <button
                  onClick={() => onLaunchExam(exam.id)}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs transition-colors whitespace-nowrap"
                >
                  {latestAttempt ? 'Retake Assessment' : 'Take Online Test'}
                </button>
              </div>
            </div>
          ) : (
            <div className="p-5 rounded-xl border border-dashed border-slate-200 bg-white text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
              No assessments are assigned to your batch yet. Your teacher’s assessment will appear here.
            </div>
          )}

          {activeTab === 'exams' && (
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Previous Assessment Performance</h3>
              {studentExamAttempts.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
                  No exam attempts recorded yet. Click &quot;Take Online Test&quot; above to start.
                </div>
              ) : (
                <div className="space-y-3">
                  {studentExamAttempts.map((attempt) => (
                    <div
                      key={attempt.id}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white text-sm">{attempt.examTitle}</div>
                        <div className="text-slate-500 text-[11px]">
                          Submitted: {new Date(attempt.submittedAt).toLocaleString()} · Rank #{attempt.rank}
                        </div>
                      </div>

                      <div className="flex items-center gap-4">
                        <div className="text-right">
                          <div className="font-mono font-bold text-slate-900 dark:text-white">
                            {attempt.score} / {attempt.totalMarks} Marks
                          </div>
                          <div className="text-emerald-600 font-semibold">{attempt.percentage}% ({attempt.accuracy}% accuracy)</div>
                        </div>

                        <button
                          onClick={() => onLaunchExam(attempt.examId)}
                          className="px-3 py-1.5 text-xs font-semibold text-blue-600 border border-blue-200 dark:border-blue-800 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-950/40"
                        >
                          Retake
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB: ASSIGNMENTS & TASKS */}
      {(activeTab === 'overview' || activeTab === 'assignments') && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Assigned Homework &amp; Tasks</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Turn in solution files and review teacher marks and feedback
              </p>
            </div>
          </div>

          {assignments.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
              No homework assignments currently pending.
            </div>
          ) : (
            <div className="space-y-3">
              {assignments.map((asn) => {
                const mySubmission = submissions.find((s) => s.assignmentId === asn.id && s.studentId === student.id);
                return (
                  <div
                    key={asn.id}
                    className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 space-y-2 text-xs"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white text-sm">{asn.title}</div>
                        <div className="text-slate-500 text-[11px] mt-0.5">
                          Subject: {asn.subjectName} · Assigned by: {asn.assignedByTeacherName} · Due: {new Date(asn.dueDate).toLocaleDateString()}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {mySubmission ? (
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-emerald-600 flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{mySubmission.status === 'EVALUATED' ? `Graded: ${mySubmission.obtainedMarks}/${asn.maxMarks}` : 'Turned In'}</span>
                            </span>
                          </div>
                        ) : (
                          <button
                            onClick={() => setSelectedAssignmentForSubmission(asn)}
                            className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs flex items-center gap-1.5"
                          >
                            <Send className="w-3 h-3" />
                            <span>Turn In Solutions</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="text-slate-600 dark:text-slate-300 leading-relaxed text-[11px]">
                      {asn.description}
                    </p>

                    {mySubmission?.teacherFeedback && (
                      <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200 text-[11px]">
                        <strong>Teacher Feedback: </strong> {mySubmission.teacherFeedback}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB: MY LEARNING & VOD */}
      {(activeTab === 'overview' || activeTab === 'mylearning') && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Curriculum Study Resources</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Notes, formula sheets, recorded lessons, and files shared by your teachers
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-lg text-xs">
                <button
                  onClick={() => setActiveLearningTab('NOTES')}
                  className={`px-3 py-1 font-medium rounded-md transition-colors ${
                    activeLearningTab === 'NOTES' ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Notes &amp; PDFs
                </button>
                <button
                  onClick={() => setActiveLearningTab('VIDEOS')}
                  className={`px-3 py-1 font-medium rounded-md transition-colors ${
                    activeLearningTab === 'VIDEOS' ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Video Lessons
                </button>
              </div>

              <select
                value={selectedSubject}
                onChange={(e) => setSelectedSubject(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300"
              >
                <option value="ALL">All Subjects</option>
                <option value="Physics">Physics</option>
                <option value="Chemistry">Chemistry</option>
                <option value="Biology">Biology</option>
              </select>
            </div>
          </div>

          {sharedFilesError && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
              Could not load shared files: {sharedFilesError}
            </p>
          )}
          {sharedFilesLoading && (
            <p role="status" className="text-center text-xs text-slate-500">Loading shared files…</p>
          )}
          {filteredMaterials.length === 0 &&
          filteredSharedFiles.length === 0 &&
          !sharedFilesLoading &&
          !sharedFilesError ? (
            <div className="p-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
              No study materials uploaded under this filter yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredMaterials.map((mat) => (
                <div
                  key={mat.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 space-y-2 text-xs flex flex-col justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-blue-600 dark:text-blue-400">{mat.subjectName}</span>
                      <span className="text-[10px] text-slate-400 font-mono">
                        {mat.durationMinutes ? `${mat.durationMinutes} Mins` : `${((mat.fileSizeBytes || 0) / 1000000).toFixed(1)} MB`}
                      </span>
                    </div>
                    <h4 className="font-bold text-slate-900 dark:text-white leading-snug">{mat.title}</h4>
                    <p className="text-slate-500 text-[11px] line-clamp-2 leading-relaxed">{mat.description}</p>
                  </div>

                  <div className="pt-2 border-t border-slate-200/60 dark:border-slate-700/60 flex items-center justify-between">
                    <span className="text-[10px] text-slate-400">By {mat.uploaderTeacherName}</span>
                    <button
                      onClick={() => setActiveReadingMaterial(mat)}
                      className="px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-700 hover:bg-slate-100 rounded-lg border border-slate-200 dark:border-slate-600 transition-colors flex items-center gap-1.5"
                    >
                      <Eye className="w-3 h-3" />
                      <span>View Resource</span>
                    </button>
                  </div>
                </div>
              ))}
              {sharedFileGroups.map((group) => (
                <section key={group.id} className="space-y-2 md:col-span-2">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                    <FolderOpen className="h-4 w-4 text-amber-500" />
                    {group.title}
                  </h3>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {group.files.map((file) => {
                      const extension = file.originalFileName.split('.').pop()?.toLowerCase();
                      const isVideo = file.mimeType.toLowerCase().startsWith('video/') ||
                        ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi'].includes(extension || '');
                      const ResourceIcon = isVideo ? Video : FileText;
                      return (
                        <div
                          key={`shared-${file.id}`}
                          className="flex flex-col justify-between space-y-2 rounded-xl border border-slate-200 bg-slate-50/50 p-4 text-xs dark:border-slate-800 dark:bg-slate-800/40"
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="flex items-center gap-1.5 font-semibold text-blue-600 dark:text-blue-400">
                                <ResourceIcon className="h-4 w-4" />
                                {isVideo ? 'Video lesson' : 'Shared file'}
                              </span>
                              <span className="shrink-0 text-[10px] text-slate-400">
                                {(file.fileSizeBytes / 1024 / 1024).toFixed(1)} MB
                              </span>
                            </div>
                            <h4 className="break-words font-bold leading-snug text-slate-900 dark:text-white">
                              {file.originalFileName}
                            </h4>
                          </div>
                          <div className="flex items-center justify-between border-t border-slate-200/60 pt-2 dark:border-slate-700/60">
                            <span className="text-[10px] text-slate-400">
                              {new Date(file.updatedAt).toLocaleDateString()}
                            </span>
                            <button
                              type="button"
                              onClick={() => void openSharedFile(file)}
                              className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-200 dark:hover:bg-slate-600"
                            >
                              <Download className="h-3 w-3" />
                              Open file
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: FEE RECORDS */}
      {activeTab === 'qna' && (
        <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Ask your teacher</h2>
              <p className="mt-1 text-xs text-slate-500">Choose a teacher and subject. Replies will appear under your question.</p>
            </div>
            <button
              type="button"
              onClick={() => void refreshStudentTeacherQuestions().catch((error: unknown) =>
                setQuestionSendError(error instanceof Error ? error.message : 'Could not refresh questions.'),
              )}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Refresh
            </button>
          </div>

          <form onSubmit={(event) => void handleAskTeacher(event)} className="space-y-3 rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                Teacher
                <select
                  required
                  value={selectedQuestionTeacherId}
                  onChange={(event) => {
                    setSelectedQuestionTeacherId(event.target.value);
                    setSelectedQuestionSubject('');
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  <option value="">Select a teacher</option>
                  {questionTeachers.map((teacher) => (
                    <option key={teacher.userId} value={teacher.userId}>{teacher.name}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                Subject
                <select
                  required
                  value={selectedQuestionSubject}
                  onChange={(event) => setSelectedQuestionSubject(event.target.value)}
                  disabled={!selectedQuestionTeacher}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  <option value="">Select a subject</option>
                  {selectedQuestionTeacher?.subjects.map((subject) => (
                    <option key={subject} value={subject}>{subject}</option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
              Your question
              <textarea
                required
                minLength={3}
                maxLength={5000}
                rows={4}
                value={questionDraft}
                onChange={(event) => setQuestionDraft(event.target.value)}
                placeholder="Describe what you need help understanding"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </label>
            {questionSendError && <p role="alert" className="text-xs text-red-600">{questionSendError}</p>}
            {questionSentMessage && <p role="status" className="text-xs text-emerald-700 dark:text-emerald-400">{questionSentMessage}</p>}
            {questionTeachers.length === 0 && (
              <p className="text-xs text-amber-700 dark:text-amber-300">No teacher profiles with subjects are available yet.</p>
            )}
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isSendingQuestion || questionTeachers.length === 0}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {isSendingQuestion ? 'Sending…' : 'Send question'}
              </button>
            </div>
          </form>

          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Your questions</h3>
            {studentTeacherQuestions.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800">
                Questions you send will appear here.
              </div>
            ) : studentTeacherQuestions.map((question) => (
              <article key={question.id} className="space-y-3 rounded-xl border border-slate-200 p-4 text-xs dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    {question.subjectName} <span className="font-normal text-slate-500">· To {question.teacherName}</span>
                  </div>
                  <time className="text-[11px] text-slate-500">{new Date(question.createdAt).toLocaleString()}</time>
                </div>
                <p className="whitespace-pre-wrap leading-relaxed text-slate-700 dark:text-slate-300">{question.questionText}</p>
                <div className="rounded-lg border-l-2 border-blue-500 bg-blue-50/70 p-3 dark:bg-blue-950/20">
                  <div className="mb-1 font-semibold text-blue-800 dark:text-blue-300">
                    {question.answerText ? `Answer from ${question.teacherName}` : 'Waiting for teacher response'}
                  </div>
                  {question.answerText
                    ? <p className="whitespace-pre-wrap leading-relaxed text-slate-700 dark:text-slate-200">{question.answerText}</p>
                    : <p className="text-slate-500">Your teacher’s reply will show here.</p>}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {activeTab === 'fees' && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-emerald-600" />
                <span>My Course Fee Ledger &amp; Invoices</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tuition schedule, payment records, and signed GST receipts
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsFeeStatementOpen(true)}
              className="shrink-0 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-blue-600 hover:bg-blue-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              Generate Fee PDF
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 space-y-1">
              <div className="text-xs text-slate-500">Total Program Fee</div>
              <div className="text-xl font-bold font-mono text-slate-900 dark:text-white tabular-nums">
                ₹{student.totalFee.toLocaleString()}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 space-y-1">
              <div className="text-xs text-slate-500">Paid Amount</div>
              <div className="text-xl font-bold font-mono text-emerald-600 tabular-nums">
                ₹{student.paidFee.toLocaleString()}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 space-y-1">
              <div className="text-xs text-slate-500">Pending Balance</div>
              <div className="text-xl font-bold font-mono text-amber-600 tabular-nums">
                ₹{student.pendingFee.toLocaleString()}
              </div>
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-700">
            <h3 className="font-semibold text-slate-700 dark:text-slate-300">Mission Career Fee Breakdown</h3>
            {feeBreakdown.map((item, index) => (
              <div key={`${item.label}-${index}`} className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>{item.label}</span>
                <span className="font-mono">₹{item.amount.toLocaleString()}</span>
              </div>
            ))}
          </div>

          <div className="space-y-2 pt-2">
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">Transaction History</h3>
            {feePayments.filter((p) => p.studentId === student.id).length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
                No fee transactions logged for this account yet.
              </div>
            ) : (
              feePayments.filter((p) => p.studentId === student.id).map((p) => (
                <div key={p.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 flex justify-between items-center text-xs">
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white font-mono">₹{p.amount.toLocaleString()}</div>
                    <div className="text-slate-500 text-[11px]">Receipt #{p.receiptNumber} · Date: {p.paymentDate}</div>
                  </div>
                  <span className="font-semibold text-emerald-600 font-mono">{p.paymentMethod}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Turn In Assignment Modal */}
      {selectedAssignmentForSubmission && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Turn In Solutions — {selectedAssignmentForSubmission.title}
                </h3>
                <p className="text-[11px] text-slate-500">Max Marks: {selectedAssignmentForSubmission.maxMarks}</p>
              </div>
              <button onClick={() => setSelectedAssignmentForSubmission(null)} className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAssignmentSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-500 font-medium mb-1">Solution Document / File Link *</label>
                <input
                  type="text"
                  required
                  placeholder="https://example.org/submissions/my-solution.pdf"
                  value={submissionUrl}
                  onChange={(e) => setSubmissionUrl(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-mono focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-slate-500 font-medium mb-1">Student Comments for Faculty</label>
                <textarea
                  rows={3}
                  placeholder="Mention any questions you found tricky or specific steps you'd like feedback on..."
                  value={submissionRemarks}
                  onChange={(e) => setSubmissionRemarks(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setSelectedAssignmentForSubmission(null)}
                  className="px-3 py-1.5 text-slate-500"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs"
                >
                  Submit Solutions
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Study Material Reader Modal */}
      {activeReadingMaterial && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">{activeReadingMaterial.title}</h3>
                <p className="text-[11px] text-slate-500">
                  {activeReadingMaterial.subjectName} · {activeReadingMaterial.chapterName} · By {activeReadingMaterial.uploaderTeacherName}
                </p>
              </div>
              <button onClick={() => setActiveReadingMaterial(null)} className="p-1 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              <p>{activeReadingMaterial.description}</p>
              {activeReadingMaterial.fileUrl && (
                <a
                  href={activeReadingMaterial.fileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex p-3 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Open or download this resource
                </a>
              )}
              {isFeeStatementOpen && (
                <FeeStatementModal
                  student={student}
                  course={studentCourse}
                  payments={feePayments.filter((payment) => payment.studentId === student.id)}
                  onClose={() => setIsFeeStatementOpen(false)}
                />
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                onClick={() => setActiveReadingMaterial(null)}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg"
              >
                Close Viewer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
