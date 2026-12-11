/**
 * HighStudy Production State Store & Real API Context
 * Fetches and persists all records directly to Cloud SQL PostgreSQL via backend REST APIs.
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import {
  AuthProfile,
  Branch,
  Course,
  Subject,
  Chapter,
  Batch,
  StudentProfile,
  TeacherProfile,
  ParentProfile,
  AttendanceRecord,
  StudyMaterial,
  Assignment,
  AssignmentSubmission,
  Examination,
  ExamAttempt,
  FeePaymentRecord,
  FeeComponent,
  Announcement,
  ActivityLog,
  User,
  UserRole,
  QuestionTeacherOption,
  StudentTeacherQuestion,
} from '@highstudy/shared-types';

interface WebTimetableSlot {
  id: string;
  batchId: string;
  batchName?: string;
  dayOfWeek: string;
  startTime: string;
  endTime: string;
  subjectName: string;
  teacherName: string;
  room: string;
  isLiveClass?: boolean;
  liveClassUrl?: string;
}

interface HighStudyContextType {
  // State Entities
  branches: Branch[];
  courses: Course[];
  subjects: Subject[];
  chapters: Chapter[];
  batches: Batch[];
  students: StudentProfile[];
  teachers: TeacherProfile[];
  parents: ParentProfile[];
  attendance: AttendanceRecord[];
  materials: StudyMaterial[];
  assignments: Assignment[];
  submissions: AssignmentSubmission[];
  exams: Examination[];
  examAttempts: ExamAttempt[];
  feePayments: FeePaymentRecord[];
  announcements: Announcement[];
  activityLogs: ActivityLog[];
  timetable: WebTimetableSlot[];
  questionTeachers: QuestionTeacherOption[];
  studentTeacherQuestions: StudentTeacherQuestion[];
  currentUser: User;
  currentRole: UserRole;
  isLoading: boolean;

  // Actions
  refreshData: () => Promise<void>;
  addBranch: (branch: any) => Promise<void>;
  ensureDefaultBranch: () => Promise<Branch>;
  deleteBranch: (id: string) => Promise<void>;
  addCourse: (course: any) => Promise<void>;
  updateCourse: (id: string, course: any) => Promise<void>;
  deleteCourse: (id: string) => Promise<void>;
  addBatch: (batch: any) => Promise<void>;
  updateBatch: (batch: Batch) => Promise<void>;
  deleteBatch: (id: string) => Promise<void>;
  admitStudent: (student: any) => Promise<void>;
  deleteStudent: (id: string) => Promise<void>;
  deleteTeacher: (id: string) => Promise<void>;
  shareStudentFeeStatement: (id: string) => Promise<void>;
  updateStudentFee: (id: string, totalFee: number, feeBreakdown: FeeComponent[]) => Promise<void>;
  writeOffStudentBalance: (id: string, reason: string) => Promise<void>;
  addTeacher: (teacher: any) => Promise<void>;
  markBatchAttendance: (batchId: string, batchName: string, records: Array<{ studentId: string; studentName: string; roll: string; status: 'PRESENT' | 'ABSENT' | 'LATE' }>, teacherName: string) => Promise<void>;
  addStudyMaterial: (material: any) => Promise<void>;
  deleteStudyMaterial: (id: string) => Promise<void>;
  addAssignment: (assignment: any) => Promise<void>;
  submitAssignment: (assignmentId: string, studentId: string, studentName: string, attachmentUrl: string, remarks?: string) => Promise<void>;
  evaluateSubmission: (submissionId: string, obtainedMarks: number, teacherFeedback: string) => Promise<void>;
  createExam: (exam: any) => Promise<void>;
  createLiveClass: (input: {
    batchId: string;
    dayOfWeek: string;
    startTime: string;
    endTime: string;
    subjectName: string;
    teacherName?: string;
    meetUrl: string;
  }) => Promise<WebTimetableSlot>;
  refreshStudentTeacherQuestions: () => Promise<void>;
  askTeacherQuestion: (input: { teacherUserId: string; subjectName: string; questionText: string }) => Promise<void>;
  answerStudentQuestion: (questionId: string, answerText: string) => Promise<void>;
  recordExamAttempt: (attempt: { examId: string; studentId: string; studentName: string; answers: Record<string, string> }) => Promise<void>;
  processFeePayment: (payment: {
    studentId: string;
    amount: number;
    paymentMethod: FeePaymentRecord['paymentMethod'];
    feeType?: FeePaymentRecord['feeType'];
  }) => Promise<FeePaymentRecord>;
  publishAnnouncement: (announcement: any) => Promise<void>;
  clearAllData: () => Promise<void>;
  loadSampleData: () => Promise<void>;
}

const HighStudyContext = createContext<HighStudyContextType | undefined>(undefined);

const isValidFeeBreakdown = (value: unknown): value is FeeComponent[] =>
  Array.isArray(value) && value.every((component) =>
    typeof component === 'object' &&
    component !== null &&
    typeof component.label === 'string' &&
    component.label.trim().length > 0 &&
    typeof component.amount === 'number' &&
    Number.isInteger(component.amount) &&
    component.amount >= 0,
  );

interface LocalData {
  branches: Branch[];
  courses: Course[];
  subjects: Subject[];
  chapters: Chapter[];
  batches: Batch[];
  students: StudentProfile[];
  teachers: TeacherProfile[];
  parents: ParentProfile[];
  attendance: AttendanceRecord[];
  materials: StudyMaterial[];
  assignments: Assignment[];
  submissions: AssignmentSubmission[];
  exams: Examination[];
  examAttempts: ExamAttempt[];
  feePayments: FeePaymentRecord[];
  announcements: Announcement[];
  activityLogs: ActivityLog[];
  timetable: WebTimetableSlot[];
  users: User[];
}

interface CredentialAccountInput {
  id: string;
  loginId: string;
  password: string;
  role: 'STUDENT' | 'TEACHER' | 'PARENT' | 'BRANCH_ADMIN' | 'INSTITUTE_ADMIN';
  branchId?: string;
  branchName?: string;
  name: string;
  email: string;
  phone: string;
  profiles: AuthProfile[];
}

const LOCAL_DATA_KEY = 'highstudy.local-data.v1';

const emptyLocalData = (): LocalData => ({
  branches: [],
  courses: [],
  subjects: [],
  chapters: [],
  batches: [],
  students: [],
  teachers: [],
  parents: [],
  attendance: [],
  materials: [],
  assignments: [],
  submissions: [],
  exams: [],
  examAttempts: [],
  feePayments: [],
  announcements: [],
  activityLogs: [],
  timetable: [],
  users: [],
});

const mergeAuthProfiles = (data: LocalData, profiles: AuthProfile[]): LocalData =>
  profiles.reduce((merged, accountProfile) => {
    if (accountProfile.role === 'STUDENT') {
      return {
        ...merged,
        students: [
          accountProfile.profile,
          ...merged.students.filter((student) => student.id !== accountProfile.profile.id),
        ],
      };
    }
    if (accountProfile.role === 'TEACHER') {
      return {
        ...merged,
        teachers: [
          accountProfile.profile,
          ...merged.teachers.filter((teacher) => teacher.id !== accountProfile.profile.id),
        ],
      };
    }
    return {
      ...merged,
      parents: [
        accountProfile.profile,
        ...merged.parents.filter((parent) => parent.id !== accountProfile.profile.id),
      ],
    };
  }, data);

const readLocalData = (): LocalData => {
  if (typeof window === 'undefined') return emptyLocalData();

  const serialized = window.localStorage.getItem(LOCAL_DATA_KEY);
  if (!serialized) return emptyLocalData();

  const saved = JSON.parse(serialized) as Partial<LocalData>;
  const empty = emptyLocalData();

  return {
    branches: Array.isArray(saved.branches) ? saved.branches : empty.branches,
    courses: Array.isArray(saved.courses) ? saved.courses : empty.courses,
    subjects: Array.isArray(saved.subjects) ? saved.subjects : empty.subjects,
    chapters: Array.isArray(saved.chapters) ? saved.chapters : empty.chapters,
    batches: Array.isArray(saved.batches) ? saved.batches : empty.batches,
    students: Array.isArray(saved.students) ? saved.students : empty.students,
    teachers: Array.isArray(saved.teachers) ? saved.teachers : empty.teachers,
    parents: Array.isArray(saved.parents) ? saved.parents : empty.parents,
    attendance: Array.isArray(saved.attendance) ? saved.attendance : empty.attendance,
    materials: Array.isArray(saved.materials) ? saved.materials : empty.materials,
    assignments: Array.isArray(saved.assignments) ? saved.assignments : empty.assignments,
    submissions: Array.isArray(saved.submissions) ? saved.submissions : empty.submissions,
    exams: Array.isArray(saved.exams) ? saved.exams : empty.exams,
    examAttempts: Array.isArray(saved.examAttempts) ? saved.examAttempts : empty.examAttempts,
    feePayments: Array.isArray(saved.feePayments) ? saved.feePayments : empty.feePayments,
    announcements: Array.isArray(saved.announcements) ? saved.announcements : empty.announcements,
    activityLogs: Array.isArray(saved.activityLogs) ? saved.activityLogs : empty.activityLogs,
    timetable: Array.isArray(saved.timetable) ? saved.timetable : empty.timetable,
    users: Array.isArray(saved.users) ? saved.users : empty.users,
  };
};

const isStudyMaterialRecord = (value: unknown): value is StudyMaterial => {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.id === 'string' &&
    typeof record.title === 'string' &&
    typeof record.description === 'string' &&
    typeof record.subjectId === 'string' &&
    typeof record.subjectName === 'string' &&
    typeof record.chapterId === 'string' &&
    typeof record.chapterName === 'string' &&
    Array.isArray(record.batchIds) &&
    typeof record.type === 'string' &&
    typeof record.fileUrl === 'string' &&
    typeof record.uploaderTeacherName === 'string' &&
    typeof record.uploadedAt === 'string' &&
    typeof record.downloadCount === 'number';
};

const getResponseError = (payload: unknown, fallback: string): string => {
  return typeof payload === 'object' && payload !== null && 'error' in payload &&
    typeof payload.error === 'string'
    ? payload.error
    : fallback;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const normalizeExamination = (value: unknown): Examination => {
  if (!isRecord(value)) throw new Error('The server returned invalid examination data.');
  const stringField = (field: string): string => {
    const fieldValue = value[field];
    if (typeof fieldValue !== 'string') {
      throw new Error(`The server returned an examination without ${field}.`);
    }
    return fieldValue;
  };
  const numberField = (field: string): number => {
    const fieldValue = value[field];
    if (typeof fieldValue !== 'number' || !Number.isFinite(fieldValue)) {
      throw new Error(`The server returned an examination with invalid ${field}.`);
    }
    return fieldValue;
  };
  const questions = value.questions;
  if (!Array.isArray(questions)) {
    throw new Error('The server returned an examination without questions.');
  }
  const normalizedQuestions = questions.map((question): Examination['questions'][number] => {
    if (!isRecord(question) || !Array.isArray(question.options)) {
      throw new Error('The server returned invalid examination questions.');
    }
    const options = question.options.map((option) => {
      if (!isRecord(option) || typeof option.id !== 'string' ||
          typeof option.optionText !== 'string' || typeof option.isCorrect !== 'boolean') {
        throw new Error('The server returned an invalid answer option.');
      }
      return { id: option.id, optionText: option.optionText, isCorrect: option.isCorrect };
    });
    const difficulty = question.difficulty;
    if (difficulty !== 'EASY' && difficulty !== 'MEDIUM' && difficulty !== 'HARD') {
      throw new Error('The server returned an invalid question difficulty.');
    }
    return {
      id: typeof question.id === 'string' ? question.id : '',
      subjectId: typeof question.subjectId === 'string' ? question.subjectId : '',
      subjectName: typeof question.subjectName === 'string' ? question.subjectName : '',
      questionText: typeof question.questionText === 'string' ? question.questionText : '',
      options,
      explanation: typeof question.explanation === 'string' ? question.explanation : '',
      difficulty,
      marks: typeof question.marks === 'number' ? question.marks : 0,
      negativeMarks: typeof question.negativeMarks === 'number' ? question.negativeMarks : 0,
    };
  });
  const status = value.status;
  if (status !== 'SCHEDULED' && status !== 'LIVE' && status !== 'COMPLETED') {
    throw new Error('The server returned an invalid examination status.');
  }
  const type = value.type;
  if (type !== 'MOCK_TEST' && type !== 'UNIT_TEST' && type !== 'TERM_EXAM' && type !== 'PRACTICE') {
    throw new Error('The server returned an invalid examination type.');
  }
  const batchNames = value.batchNames;
  if (!Array.isArray(batchNames) || !batchNames.every((name) => typeof name === 'string')) {
    throw new Error('The server returned invalid examination batch assignments.');
  }
  return {
    id: stringField('id'),
    title: stringField('title'),
    courseId: typeof value.courseId === 'string' ? value.courseId : '',
    courseName: stringField('courseName'),
    batchIds: Array.isArray(value.batchIds) && value.batchIds.every((id) => typeof id === 'string')
      ? value.batchIds
      : [],
    batchNames,
    totalQuestions: numberField('totalQuestions'),
    totalMarks: numberField('totalMarks'),
    passingMarks: numberField('passingMarks'),
    durationMinutes: numberField('durationMinutes'),
    startsAt: stringField('startsAt'),
    endsAt: stringField('endsAt'),
    status,
    type,
    questions: normalizedQuestions,
  };
};

const fetchExaminations = async (): Promise<Examination[]> => {
  const response = await fetch('/api/exams');
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(getResponseError(payload, `Could not load examinations (HTTP ${response.status}).`));
  }
  if (!Array.isArray(payload)) {
    throw new Error('The server returned invalid examination data.');
  }
  return payload.map(normalizeExamination);
};

const isWebTimetableSlot = (value: unknown): value is WebTimetableSlot =>
  typeof value === 'object' &&
  value !== null &&
  'id' in value && typeof value.id === 'string' &&
  'batchId' in value && typeof value.batchId === 'string' &&
  'dayOfWeek' in value && typeof value.dayOfWeek === 'string' &&
  'startTime' in value && typeof value.startTime === 'string' &&
  'endTime' in value && typeof value.endTime === 'string' &&
  'subjectName' in value && typeof value.subjectName === 'string' &&
  'teacherName' in value && typeof value.teacherName === 'string' &&
  'room' in value && typeof value.room === 'string';

const normalizeWebTimetableSlot = (value: unknown): WebTimetableSlot => {
  if (!isWebTimetableSlot(value)) {
    throw new Error('The server returned invalid timetable data.');
  }

  const meetUrl = value.room;
  const isGoogleMeet = /^https:\/\/meet\.google\.com\//i.test(meetUrl);

  return {
    ...value,
    isLiveClass: isGoogleMeet,
    liveClassUrl: isGoogleMeet ? meetUrl : undefined,
  };
};

const fetchTimetable = async (): Promise<WebTimetableSlot[]> => {
  const response = await fetch('/api/timetable');
  const payload: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      getResponseError(payload, `Could not load timetable (HTTP ${response.status}).`),
    );
  }

  if (!Array.isArray(payload)) {
    throw new Error('The server returned invalid timetable data.');
  }

  return payload.map(normalizeWebTimetableSlot);
};

const isQuestionTeacherOption = (value: unknown): value is QuestionTeacherOption =>
  typeof value === 'object' && value !== null &&
  'userId' in value && typeof value.userId === 'string' &&
  'name' in value && typeof value.name === 'string' &&
  'subjects' in value && Array.isArray(value.subjects) &&
  value.subjects.every((subject) => typeof subject === 'string');

const isStudentTeacherQuestion = (value: unknown): value is StudentTeacherQuestion =>
  typeof value === 'object' && value !== null &&
  'id' in value && typeof value.id === 'string' &&
  'studentUserId' in value && typeof value.studentUserId === 'string' &&
  'studentName' in value && typeof value.studentName === 'string' &&
  'teacherUserId' in value && typeof value.teacherUserId === 'string' &&
  'teacherName' in value && typeof value.teacherName === 'string' &&
  'subjectName' in value && typeof value.subjectName === 'string' &&
  'questionText' in value && typeof value.questionText === 'string' &&
  'createdAt' in value && typeof value.createdAt === 'string' &&
  (!('answerText' in value) || typeof value.answerText === 'string') &&
  (!('answeredAt' in value) || typeof value.answeredAt === 'string');

const fetchQuestionTeachers = async (): Promise<QuestionTeacherOption[]> => {
  const response = await fetch('/api/qa/teachers');
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(getResponseError(payload, `Could not load teachers (HTTP ${response.status}).`));
  }
  if (!Array.isArray(payload) || !payload.every(isQuestionTeacherOption)) {
    throw new Error('The server returned invalid teacher choices.');
  }
  return payload;
};

const fetchStudentTeacherQuestions = async (): Promise<StudentTeacherQuestion[]> => {
  const response = await fetch('/api/qa/questions');
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(getResponseError(payload, `Could not load questions (HTTP ${response.status}).`));
  }
  if (!Array.isArray(payload) || !payload.every(isStudentTeacherQuestion)) {
    throw new Error('The server returned invalid question data.');
  }
  return payload;
};

const getSharedMaterials = async (): Promise<{ materials: StudyMaterial[]; initialized: boolean }> => {
  const response = await fetch('/api/materials/shared');
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(getResponseError(payload, `Could not load shared materials (HTTP ${response.status}).`));
  }
  if (
    typeof payload !== 'object' ||
    payload === null ||
    !('initialized' in payload) ||
    typeof payload.initialized !== 'boolean' ||
    !('materials' in payload) ||
    !Array.isArray(payload.materials) ||
    !payload.materials.every(isStudyMaterialRecord)
  ) {
    throw new Error('The server returned invalid shared material data.');
  }
  return { materials: payload.materials, initialized: payload.initialized };
};

const saveSharedMaterials = async (materials: StudyMaterial[]): Promise<StudyMaterial[]> => {
  const response = await fetch('/api/materials/shared', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(materials),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(getResponseError(payload, `Could not save shared materials (HTTP ${response.status}).`));
  }
  if (!Array.isArray(payload) || !payload.every(isStudyMaterialRecord)) {
    throw new Error('The server returned invalid saved material data.');
  }
  return payload;
};

const removeSharedMaterial = async (id: string): Promise<void> => {
  const response = await fetch(`/api/materials/shared/${encodeURIComponent(id)}`, { method: 'DELETE' });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(getResponseError(payload, `Could not delete shared material (HTTP ${response.status}).`));
  }
};

const createCredentialAccounts = async (accounts: CredentialAccountInput[]): Promise<void> => {
  const response = await fetch('/api/admin/accounts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(accounts),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(getResponseError(payload, `Could not create login accounts (HTTP ${response.status}).`));
  }
};

const deleteStudentAccount = async (studentId: string): Promise<void> => {
  const response = await fetch(`/api/admin/students/${encodeURIComponent(studentId)}`, {
    method: 'DELETE',
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(getResponseError(payload, `Could not delete student account (HTTP ${response.status}).`));
  }
};

const deleteTeacherAccount = async (teacherId: string): Promise<void> => {
  const response = await fetch(`/api/admin/teachers/${encodeURIComponent(teacherId)}`, {
    method: 'DELETE',
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(getResponseError(payload, `Could not delete teacher account (HTTP ${response.status}).`));
  }
};

const shareStudentFeeStatementWithParent = async (studentId: string): Promise<string> => {
  const response = await fetch(`/api/admin/students/${encodeURIComponent(studentId)}/fee-statement/share`, {
    method: 'PATCH',
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(getResponseError(payload, `Could not share the fee statement (HTTP ${response.status}).`));
  }
  if (typeof payload !== 'object' || payload === null || !('sharedAt' in payload) || typeof payload.sharedAt !== 'string') {
    throw new Error('The server returned an invalid fee-statement sharing status.');
  }
  return payload.sharedAt;
};

const saveStudentFee = async (
  studentId: string,
  totalFee: number,
  feeBreakdown: FeeComponent[],
): Promise<void> => {
  const response = await fetch(`/api/admin/students/${encodeURIComponent(studentId)}/fees`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ totalFee, feeBreakdown }),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(getResponseError(payload, `Could not save student fee (HTTP ${response.status}).`));
  }
};

const writeOffStudentFeeBalance = async (
  studentId: string,
  reason: string,
): Promise<void> => {
  const response = await fetch(
    `/api/admin/students/${encodeURIComponent(studentId)}/fees/write-off`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    },
  );
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(getResponseError(payload, `Could not adjust student balance (HTTP ${response.status}).`));
  }
};

const saveCourseFeeSettings = async (
  courseId: string,
  feeBreakdown: FeeComponent[],
  courseName: string,
  classLevel?: Course['classLevel'],
): Promise<void> => {
  const response = await fetch(`/api/admin/courses/${encodeURIComponent(courseId)}/fees`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ feeBreakdown, courseName, classLevel }),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(getResponseError(payload, `Could not update course fees (HTTP ${response.status}).`));
  }
};

export const HighStudyProvider: React.FC<{
  children: React.ReactNode;
  user: User;
  initialProfiles?: AuthProfile[];
}> = ({ children, user, initialProfiles = [] }) => {
  const [data, setData] = useState<LocalData>(() => mergeAuthProfiles(readLocalData(), initialProfiles));
  const dataRef = useRef(data);
  const currentRole = user.role;
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [questionTeachers, setQuestionTeachers] = useState<QuestionTeacherOption[]>([]);
  const [studentTeacherQuestions, setStudentTeacherQuestions] = useState<StudentTeacherQuestion[]>([]);

  const persistData = (next: LocalData) => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LOCAL_DATA_KEY, JSON.stringify(next));
    }
    dataRef.current = next;
    setData(next);
  };

  const updateCollection = <K extends keyof LocalData,>(
    key: K,
    update: (records: LocalData[K]) => LocalData[K],
  ) => {
    const current = dataRef.current;
    const next: LocalData = {
      ...current,
      [key]: update(current[key]),
    };
    persistData(next);
  };

  const createId = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;

  const refreshData = useCallback(async () => {
    setIsLoading(true);
    try {
      const stored = mergeAuthProfiles(readLocalData(), initialProfiles);
      let materials = stored.materials;
      let exams = stored.exams;
      let timetable = stored.timetable;

      try {
        timetable = await fetchTimetable();
      } catch (error) {
        console.error(
          "Failed to load the server timetable; retaining the browser's saved copy:",
          error,
        );
      }

      try {
        const shared = await getSharedMaterials();
        materials = !shared.initialized && stored.materials.length > 0
          ? await saveSharedMaterials(stored.materials)
          : shared.materials;
      } catch (error) {
        console.error("Failed to sync shared study materials; using this browser's saved copy:", error);
      }
      try {
        const sharedExams = await fetchExaminations();
        const sharedExamIds = new Set(sharedExams.map((exam) => exam.id));
        exams = [...sharedExams, ...stored.exams.filter((exam) => !sharedExamIds.has(exam.id))];
      } catch (error) {
        console.error("Failed to sync examinations; using this browser's saved copy:", error);
      }
      persistData({ ...stored, materials, exams, timetable });
    } finally {
      setIsLoading(false);
    }
  }, [initialProfiles]);

  const refreshSharedMaterials = useCallback(async () => {
    const shared = await getSharedMaterials();
    const currentMaterials = dataRef.current.materials;
    const materials = !shared.initialized && currentMaterials.length > 0
      ? await saveSharedMaterials(currentMaterials)
      : shared.materials;
    const latestData = dataRef.current;
    if (JSON.stringify(latestData.materials) !== JSON.stringify(materials)) {
      persistData({ ...latestData, materials });
    }
  }, []);

  const refreshStudentTeacherQuestions = useCallback(async () => {
    setStudentTeacherQuestions(await fetchStudentTeacherQuestions());
  }, []);

  const askTeacherQuestion = async (input: {
    teacherUserId: string;
    subjectName: string;
    questionText: string;
  }) => {
    const response = await fetch('/api/qa/questions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(getResponseError(payload, `Could not send question (HTTP ${response.status}).`));
    }
    if (!isStudentTeacherQuestion(payload)) {
      throw new Error('The server returned an invalid saved question.');
    }
    setStudentTeacherQuestions((questions) => [payload, ...questions.filter((question) => question.id !== payload.id)]);
  };

  const answerStudentQuestion = async (questionId: string, answerText: string) => {
    const response = await fetch(`/api/qa/questions/${encodeURIComponent(questionId)}/answer`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answerText }),
    });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(getResponseError(payload, `Could not send answer (HTTP ${response.status}).`));
    }
    if (!isStudentTeacherQuestion(payload)) {
      throw new Error('The server returned an invalid answered question.');
    }
    setStudentTeacherQuestions((questions) =>
      questions.map((question) => question.id === payload.id ? payload : question),
    );
  };

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  useEffect(() => {
    if (currentRole !== 'STUDENT' && currentRole !== 'TEACHER') {
      setQuestionTeachers([]);
      setStudentTeacherQuestions([]);
      return;
    }
    const refresh = () => {
      void refreshStudentTeacherQuestions().catch((error: unknown) => {
        console.error('Failed to refresh student-teacher questions:', error);
      });
    };
    refresh();
    if (currentRole === 'STUDENT') {
      void fetchQuestionTeachers()
        .then(setQuestionTeachers)
        .catch((error: unknown) => console.error('Failed to load available teachers:', error));
    }
    const intervalId = window.setInterval(refresh, 10000);
    return () => window.clearInterval(intervalId);
  }, [currentRole, refreshStudentTeacherQuestions]);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      void refreshSharedMaterials().catch((error: unknown) => {
        console.error('Failed to refresh shared study materials:', error);
      });
    }, 5000);
    return () => window.clearInterval(intervalId);
  }, [refreshSharedMaterials]);

  const saveUser = (user: User) => {
    updateCollection('users', (users) => [user, ...users.filter((item) => item.id !== user.id)]);
  };

  const addBranch = async (branchData: any) => {
    const branchId = createId('branch');
    const branchAdminName: string = branchData.branchAdminName || 'Assigned Branch Director';
    const branch: Branch = {
      id: branchId,
      name: branchData.name,
      code: branchData.code,
      city: branchData.city,
      address: branchData.address,
      phone: branchData.phone,
      email: branchData.email,
      branchAdminName,
      totalStudents: 0,
      totalTeachers: 0,
      totalBatches: 0,
      activeRevenue: 0,
      isActive: branchData.isActive ?? true,
      createdAt: new Date().toISOString(),
    };
    const branchAdminUserId = createId('user');
    await createCredentialAccounts([{
      id: branchAdminUserId,
      loginId: branchData.adminLoginId,
      password: branchData.adminPassword,
      role: 'BRANCH_ADMIN',
      branchId: branch.id,
      branchName: branch.name,
      name: branchAdminName,
      email: branch.email,
      phone: branch.phone,
      profiles: [],
    }]);
    saveUser({
      id: branchAdminUserId,
      loginId: branchData.adminLoginId,
      name: branchAdminName,
      email: branch.email,
      phone: branch.phone,
      role: 'BRANCH_ADMIN',
      branchId: branch.id,
      branchName: branch.name,
      isActive: true,
      createdAt: branch.createdAt,
      updatedAt: branch.createdAt,
    });
    updateCollection('branches', (branches) => [branch, ...branches]);
  };

  const ensureDefaultBranch = async (): Promise<Branch> => {
    const existing = dataRef.current.branches[0];
    if (existing) return existing;

    const branch: Branch = {
      id: createId('branch'),
      name: 'Main Campus',
      code: 'MC-MAIN',
      city: 'Main Campus',
      address: '',
      phone: '',
      email: '',
      totalStudents: 0,
      totalTeachers: 0,
      totalBatches: 0,
      activeRevenue: 0,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    updateCollection('branches', (branches) => branches.length > 0 ? branches : [branch]);
    return dataRef.current.branches[0] || branch;
  };

  const deleteBranch = async (id: string) => {
    updateCollection('branches', (branches) => branches.filter((branch) => branch.id !== id));
  };

  const addCourse = async (courseData: any) => {
    const additionalFees: FeeComponent[] = courseData.additionalFees ?? [];
    const feeBreakdown = [{ label: 'Tuition', amount: Number(courseData.totalFee) }, ...additionalFees];
    const totalFee = feeBreakdown.reduce((total, item) => total + item.amount, 0);
    if (!isValidFeeBreakdown(feeBreakdown) || totalFee > 200000) {
      throw new Error('Course fees must total between ₹0 and ₹2,00,000.');
    }
    const course: Course = {
      id: createId('course'),
      name: courseData.name,
      code: courseData.code,
      category: courseData.category,
      classLevel: courseData.classLevel,
      description: courseData.description,
      durationMonths: courseData.durationMonths,
      targetExam: courseData.targetExam,
      totalFee: Number(courseData.totalFee),
      additionalFees,
      isActive: courseData.isActive ?? true,
      subjectCount: 0,
      batchCount: 0,
    };
    updateCollection('courses', (courses) => [course, ...courses]);
  };

  const updateCourse = async (id: string, courseData: any) => {
    const additionalFees: FeeComponent[] = courseData.additionalFees ?? [];
    const feeBreakdown = [{ label: 'Tuition', amount: Number(courseData.totalFee) }, ...additionalFees];
    const totalFee = feeBreakdown.reduce((total, item) => total + item.amount, 0);
    if (!isValidFeeBreakdown(feeBreakdown) || totalFee > 200000) {
      throw new Error('Course fees must total between ₹0 and ₹2,00,000.');
    }
    if (!dataRef.current.courses.some((course) => course.id === id)) {
      throw new Error('Could not update course: course was not found.');
    }
    await saveCourseFeeSettings(id, feeBreakdown, courseData.name, courseData.classLevel);
    const course: Course = {
      ...dataRef.current.courses.find((item) => item.id === id)!,
      ...courseData,
      id,
      totalFee: Number(courseData.totalFee),
      additionalFees,
    };
    updateCollection('courses', (courses) => courses.map((item) => item.id === id ? course : item));
    updateCollection('batches', (batches) => batches.map((batch) => batch.courseId === id
      ? { ...batch, courseName: course.name, classLevel: course.classLevel }
      : batch,
    ));
    updateCollection('students', (students) => students.map((student) => {
      if (student.courseId !== id) return student;
      return {
        ...student,
        courseName: course.name,
        classLevel: course.classLevel,
        feeBreakdown,
        totalFee,
        pendingFee: Math.max(0, totalFee - student.paidFee),
      };
    }));
    updateCollection('parents', (parents) => parents.map((parent) => ({
      ...parent,
      linkedStudents: parent.linkedStudents.map((linkedStudent) => {
        const student = dataRef.current.students.find((item) => item.id === linkedStudent.studentId);
        return student?.courseId === id
          ? { ...linkedStudent, pendingFee: Math.max(0, totalFee - student.paidFee) }
          : linkedStudent;
      }),
    })));
  };

  const deleteCourse = async (id: string) => {
    if (!dataRef.current.courses.some((course) => course.id === id)) {
      throw new Error('Could not delete course: course was not found.');
    }
    updateCollection('courses', (courses) => courses.filter((course) => course.id !== id));
  };

  const addBatch = async (batchData: any) => {
    const batch: Batch = {
      id: createId('batch'),
      name: batchData.name,
      code: batchData.code,
      classLevel: batchData.classLevel,
      branchId: batchData.branchId,
      branchName: batchData.branchName,
      courseId: batchData.courseId,
      courseName: batchData.courseName,
      academicYear: batchData.academicYear,
      startDate: batchData.startDate,
      endDate: batchData.endDate,
      roomNumber: batchData.roomNumber,
      timing: batchData.timing,
      maxCapacity: batchData.maxCapacity,
      enrolledStudentsCount: 0,
      teacherIds: batchData.teacherIds ?? [],
      status: batchData.status ?? 'UPCOMING',
    };
    updateCollection('batches', (batches) => [batch, ...batches]);
  };

  const updateBatch = async (updatedBatch: Batch) => {
    if (!dataRef.current.batches.some((batch) => batch.id === updatedBatch.id)) {
      throw new Error('Could not update batch: batch was not found.');
    }
    updateCollection('batches', (batches) => batches.map((batch) =>
      batch.id === updatedBatch.id ? updatedBatch : batch,
    ));
  };

  const deleteBatch = async (id: string) => {
    if (!dataRef.current.batches.some((batch) => batch.id === id)) {
      throw new Error('Could not delete batch: batch was not found.');
    }
    updateCollection('batches', (batches) => batches.filter((batch) => batch.id !== id));
  };

  const admitStudent = async (studentData: any) => {
    const now = new Date().toISOString();
    const userId = studentData.userId || createId('user');
    const parentUserId = studentData.parentUserId || createId('user');
    const feeBreakdown: FeeComponent[] = studentData.feeBreakdown ?? [
      { label: 'Tuition', amount: Number(studentData.totalFee) || 0 },
    ];
    const totalFee = feeBreakdown.reduce((total, item) => total + item.amount, 0);
    if (!isValidFeeBreakdown(feeBreakdown) || totalFee > 200000) {
      throw new Error('Total course fees must be between ₹0 and ₹2,00,000.');
    }
    const student: StudentProfile = {
      id: createId('student'),
      userId,
      classLevel: studentData.classLevel,
      enrollmentNumber: studentData.enrollmentNumber || createId('enrollment'),
      fullName: studentData.fullName,
      email: studentData.email,
      phone: studentData.phone,
      dateOfBirth: studentData.dateOfBirth,
      gender: studentData.gender ?? 'OTHER',
      avatarUrl: studentData.avatarUrl,
      branchId: studentData.branchId,
      branchName: studentData.branchName,
      courseId: studentData.courseId,
      courseName: studentData.courseName,
      batchId: studentData.batchId,
      batchName: studentData.batchName,
      rollNumber: studentData.rollNumber,
      admissionDate: studentData.admissionDate || now.slice(0, 10),
      parentUserId,
      parentName: studentData.parentName,
      parentPhone: studentData.parentPhone,
      parentEmail: studentData.parentEmail,
      parentRelation: studentData.parentRelation,
      attendanceRate: 100,
      studyStreakDays: 0,
      overallScorePercent: 0,
      totalFee,
      feeBreakdown,
      paidFee: 0,
      pendingFee: totalFee,
      status: 'ACTIVE',
    };
    const parent: ParentProfile = {
      id: createId('parent'),
      userId: parentUserId,
      fullName: studentData.parentName,
      email: studentData.parentEmail,
      phone: studentData.parentPhone,
      occupation: '',
      address: '',
      linkedStudents: [{
        studentId: student.id,
        enrollmentNumber: student.enrollmentNumber,
        studentName: student.fullName,
        batchName: student.batchName,
        branchName: student.branchName,
        attendancePercent: student.attendanceRate,
        pendingFee: student.pendingFee,
      }],
    };

    await createCredentialAccounts([
      {
        id: userId,
        loginId: studentData.studentLoginId,
        password: studentData.studentPassword,
        role: 'STUDENT',
        name: student.fullName,
        email: student.email,
        phone: student.phone,
        profiles: [{ role: 'STUDENT', profile: student }],
      },
      {
        id: parentUserId,
        loginId: studentData.parentLoginId,
        password: studentData.parentPassword,
        role: 'PARENT',
        name: parent.fullName,
        email: parent.email,
        phone: parent.phone,
        profiles: [
          { role: 'PARENT', profile: parent },
          { role: 'STUDENT', profile: student },
        ],
      },
    ]);

    updateCollection('students', (students) => [student, ...students]);
    saveUser({
      id: userId,
      loginId: studentData.studentLoginId,
      name: student.fullName,
      email: student.email,
      phone: student.phone,
      role: 'STUDENT',
      avatarUrl: student.avatarUrl,
      branchId: student.branchId,
      branchName: student.branchName,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    updateCollection('parents', (parents) => [parent, ...parents]);
    saveUser({
      id: parentUserId,
      loginId: studentData.parentLoginId,
      name: parent.fullName,
      email: parent.email,
      phone: parent.phone,
      role: 'PARENT',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
  };

  const deleteStudent = async (id: string) => {
    await deleteStudentAccount(id);
    updateCollection('students', (students) => students.filter((student) => student.id !== id));
    updateCollection('parents', (parents) => parents.map((parent) => ({
      ...parent,
      linkedStudents: parent.linkedStudents.filter((student) => student.studentId !== id),
    })));
  };

  const shareStudentFeeStatement = async (id: string) => {
    if (!dataRef.current.students.some((student) => student.id === id)) {
      throw new Error('Could not share the fee statement: student was not found.');
    }
    const sharedAt = await shareStudentFeeStatementWithParent(id);
    updateCollection('students', (students) => students.map((student) =>
      student.id === id ? { ...student, feeStatementSharedAt: sharedAt } : student,
    ));
  };

  const updateStudentFee = async (id: string, totalFee: number, feeBreakdown: FeeComponent[]) => {
    const calculatedTotal = feeBreakdown.reduce((total, item) => total + item.amount, 0);
    if (!isValidFeeBreakdown(feeBreakdown) || calculatedTotal !== totalFee || totalFee > 200000) {
      throw new Error('Student fees must total between ₹0 and ₹2,00,000.');
    }
    const currentStudent = dataRef.current.students.find((student) => student.id === id);
    if (!currentStudent) {
      throw new Error('Could not update fees: student was not found.');
    }
    await saveStudentFee(id, totalFee, feeBreakdown);
    const pendingFee = Math.max(0, totalFee - currentStudent.paidFee);
    updateCollection('students', (students) => students.map((student) => student.id === id
      ? {
          ...student,
          totalFee,
          feeBreakdown,
          pendingFee,
        }
      : student,
    ));
    updateCollection('parents', (parents) => parents.map((parent) => ({
      ...parent,
      linkedStudents: parent.linkedStudents.map((student) => student.studentId === id
        ? { ...student, pendingFee }
        : student,
      ),
    })));
  };

  const writeOffStudentBalance = async (id: string, reason: string) => {
    const currentStudent = dataRef.current.students.find((student) => student.id === id);
    if (!currentStudent) {
      throw new Error('Could not adjust balance: student was not found.');
    }
    if (!reason.trim()) {
      throw new Error('A reason is required to adjust the student balance.');
    }
    await writeOffStudentFeeBalance(id, reason.trim());
    const adjustedTotal = currentStudent.paidFee;
    updateCollection('students', (students) => students.map((student) =>
      student.id === id
        ? {
            ...student,
            totalFee: adjustedTotal,
            feeBreakdown: [{
              label: 'Adjusted total after balance waiver',
              amount: adjustedTotal,
            }],
            pendingFee: 0,
          }
        : student,
    ));
    updateCollection('parents', (parents) => parents.map((parent) => ({
      ...parent,
      linkedStudents: parent.linkedStudents.map((student) => student.studentId === id
        ? { ...student, pendingFee: 0 }
        : student,
      ),
    })));
  };

  const addTeacher = async (teacherData: any) => {
    const now = new Date().toISOString();
    const userId = teacherData.userId || createId('user');
    const teacher: TeacherProfile = {
      id: createId('teacher'),
      userId,
      employeeCode: teacherData.employeeCode,
      fullName: teacherData.fullName,
      email: teacherData.email,
      phone: teacherData.phone,
      avatarUrl: teacherData.avatarUrl,
      specialization: teacherData.specialization,
      qualification: teacherData.qualification,
      experienceYears: teacherData.experienceYears,
      assignedBranchIds: teacherData.assignedBranchIds ?? [],
      assignedSubjectIds: teacherData.assignedSubjectIds ?? [],
      assignedSubjects: teacherData.assignedSubjects ?? [],
      assignedBatches: teacherData.assignedBatches ?? [],
      rating: 5,
      joiningDate: now.slice(0, 10),
    };
    await createCredentialAccounts([{
      id: userId,
      loginId: teacherData.loginId,
      password: teacherData.password,
      role: 'TEACHER',
      name: teacher.fullName,
      email: teacher.email,
      phone: teacher.phone,
      profiles: [{ role: 'TEACHER', profile: teacher }],
    }]);
    updateCollection('teachers', (teachers) => [teacher, ...teachers]);
    saveUser({
      id: userId,
      loginId: teacherData.loginId,
      name: teacher.fullName,
      email: teacher.email,
      phone: teacher.phone,
      role: 'TEACHER',
      avatarUrl: teacher.avatarUrl,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
  };

  const deleteTeacher = async (id: string) => {
    const teacher = dataRef.current.teachers.find((item) => item.id === id);
    if (!teacher) throw new Error('Could not delete teacher: teacher was not found.');
    await deleteTeacherAccount(id);
    updateCollection('teachers', (teachers) => teachers.filter((item) => item.id !== id));
    updateCollection('users', (users) => users.filter((user) => user.id !== teacher.userId));
    updateCollection('batches', (batches) => batches.map((batch) => ({
      ...batch,
      teacherIds: batch.teacherIds.filter((teacherId) => teacherId !== id),
    })));
  };

  const markBatchAttendance = async (
    batchId: string,
    batchName: string,
    records: Array<{ studentId: string; studentName: string; roll: string; status: 'PRESENT' | 'ABSENT' | 'LATE' }>,
    teacherName: string,
  ) => {
    const currentData = dataRef.current;
    const date = new Date().toISOString().slice(0, 10);
    const attendanceRecords: AttendanceRecord[] = records.map((record) => ({
      id: createId('attendance'),
      studentId: record.studentId,
      studentName: record.studentName,
      enrollmentNumber: currentData.students.find((student) => student.id === record.studentId)?.enrollmentNumber || record.roll,
      batchId,
      batchName,
      date,
      status: record.status,
      markedByTeacherId: currentData.users.find((user) => user.name === teacherName)?.id || '',
      markedByTeacherName: teacherName,
    }));
    updateCollection('attendance', (attendance) => [...attendanceRecords, ...attendance]);
  };

  const addStudyMaterial = async (materialData: any) => {
    const material: StudyMaterial = {
      id: createId('material'),
      title: materialData.title,
      description: materialData.description,
      classLevel: materialData.classLevel,
      subjectId: materialData.subjectId,
      subjectName: materialData.subjectName,
      chapterId: materialData.chapterId,
      chapterName: materialData.chapterName,
      batchIds: materialData.batchIds ?? [],
      type: materialData.type,
      fileUrl: materialData.fileUrl,
      fileSizeBytes: materialData.fileSizeBytes,
      durationMinutes: materialData.durationMinutes,
      uploaderTeacherName: materialData.uploaderTeacherName,
      uploadedAt: new Date().toISOString(),
      downloadCount: 0,
    };
    const [savedMaterial] = await saveSharedMaterials([material]);
    updateCollection('materials', (materials) => [
      savedMaterial,
      ...materials.filter((existingMaterial) => existingMaterial.id !== savedMaterial.id),
    ]);
  };

  const deleteStudyMaterial = async (id: string) => {
    await removeSharedMaterial(id);
    updateCollection('materials', (materials) => materials.filter((material) => material.id !== id));
  };

  const addAssignment = async (assignmentData: any) => {
    const assignment: Assignment = {
      id: createId('assignment'),
      title: assignmentData.title,
      description: assignmentData.description,
      subjectId: assignmentData.subjectId,
      subjectName: assignmentData.subjectName,
      batchId: assignmentData.batchId,
      batchName: assignmentData.batchName,
      assignedByTeacherName: assignmentData.assignedByTeacherName,
      dueDate: assignmentData.dueDate,
      maxMarks: assignmentData.maxMarks,
      attachmentUrl: assignmentData.attachmentUrl,
      createdAt: new Date().toISOString(),
      submissionsCount: 0,
      totalStudents: dataRef.current.students.filter((student) => student.batchId === assignmentData.batchId).length,
    };
    updateCollection('assignments', (assignments) => [assignment, ...assignments]);
  };

  const submitAssignment = async (
    assignmentId: string,
    studentId: string,
    studentName: string,
    attachmentUrl: string,
    remarks?: string,
  ) => {
    const submission: AssignmentSubmission = {
      id: createId('submission'),
      assignmentId,
      studentId,
      studentName,
      submittedAt: new Date().toISOString(),
      attachmentUrl,
      remarks,
      status: 'PENDING',
    };
    updateCollection('submissions', (submissions) => [submission, ...submissions]);
    updateCollection('assignments', (assignments) => assignments.map((assignment) =>
      assignment.id === assignmentId
        ? { ...assignment, submissionsCount: assignment.submissionsCount + 1 }
        : assignment,
    ));
  };

  const evaluateSubmission = async (submissionId: string, obtainedMarks: number, teacherFeedback: string) => {
    const evaluatedAt = new Date().toISOString();
    updateCollection('submissions', (submissions) => submissions.map((submission) =>
      submission.id === submissionId
        ? { ...submission, obtainedMarks, teacherFeedback, evaluatedAt, status: 'EVALUATED' }
        : submission,
    ));
  };

  const createExam = async (examData: any) => {
    const response = await fetch('/api/exams', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(examData),
    });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(getResponseError(payload, `Could not publish assessment (HTTP ${response.status}).`));
    }
    if (!isRecord(payload) || typeof payload.id !== 'string') {
      throw new Error('The server returned invalid saved examination data.');
    }
    const exam = normalizeExamination({
      ...examData,
      ...payload,
      questions: examData.questions,
    });
    updateCollection('exams', (exams) => [exam, ...exams]);
  };

  const createLiveClass = async (input: {
    batchId: string;
    dayOfWeek: string;
    startTime: string;
    endTime: string;
    subjectName: string;
    teacherName?: string;
    meetUrl: string;
  }): Promise<WebTimetableSlot> => {
    const response = await fetch('/api/timetable', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...input,
        liveClassUrl: input.meetUrl,
      }),
    });

    const payload: unknown = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(
        getResponseError(payload, `Could not schedule live class (HTTP ${response.status}).`),
      );
    }

    const savedClass = normalizeWebTimetableSlot(payload);

    updateCollection('timetable', (items) => [
      savedClass,
      ...items.filter((item) => item.id !== savedClass.id),
    ]);

    return savedClass;
  };

  const recordExamAttempt = async (attemptData: {
    examId: string;
    studentId: string;
    studentName: string;
    answers: Record<string, string>;
  }) => {
    const exam = dataRef.current.exams.find((item) => item.id === attemptData.examId);
    if (!exam) throw new Error(`Cannot record attempt: exam ${attemptData.examId} was not found.`);

    let score = 0;
    let correctAnswersCount = 0;
    let incorrectAnswersCount = 0;
    const answers = exam.questions.map((question) => {
      const selectedOptionId = attemptData.answers[question.id];
      const isCorrect = question.options.some((option) => option.id === selectedOptionId && option.isCorrect);
      if (selectedOptionId) {
        if (isCorrect) {
          correctAnswersCount += 1;
          score += question.marks;
        } else {
          incorrectAnswersCount += 1;
          score -= question.negativeMarks;
        }
      }
      return {
        questionId: question.id,
        selectedOptionId,
        isCorrect,
        timeSpentSeconds: 0,
      };
    });
    const totalQuestions = exam.questions.length;
    const unattemptedCount = totalQuestions - correctAnswersCount - incorrectAnswersCount;
    const attempt: ExamAttempt = {
      id: createId('attempt'),
      examId: exam.id,
      examTitle: exam.title,
      studentId: attemptData.studentId,
      studentName: attemptData.studentName,
      startedAt: new Date().toISOString(),
      submittedAt: new Date().toISOString(),
      score,
      totalMarks: exam.totalMarks,
      percentage: exam.totalMarks ? (score / exam.totalMarks) * 100 : 0,
      rank: 1,
      totalParticipants: 1,
      accuracy: correctAnswersCount + incorrectAnswersCount
        ? (correctAnswersCount / (correctAnswersCount + incorrectAnswersCount)) * 100
        : 0,
      correctAnswersCount,
      incorrectAnswersCount,
      unattemptedCount,
      answers,
    };
    updateCollection('examAttempts', (attempts) => [attempt, ...attempts]);
  };

  const processFeePayment = async (paymentData: {
    studentId: string;
    amount: number;
    paymentMethod: FeePaymentRecord['paymentMethod'];
    feeType?: FeePaymentRecord['feeType'];
  }): Promise<FeePaymentRecord> => {
    const student = dataRef.current.students.find((item) => item.id === paymentData.studentId);
    if (!student) throw new Error(`Cannot record payment: student ${paymentData.studentId} was not found.`);
    const studentBreakdown = student.feeBreakdown?.length
      ? student.feeBreakdown
      : [{ label: 'Tuition', amount: student.totalFee }];
    let remainingPaid = student.paidFee;
    let remainingPayment = paymentData.amount;
    const paymentBreakdown = studentBreakdown.flatMap((component) => {
      const alreadyPaid = Math.min(remainingPaid, component.amount);
      remainingPaid -= alreadyPaid;
      const componentDue = component.amount - alreadyPaid;
      const amount = Math.min(remainingPayment, componentDue);
      remainingPayment -= amount;
      return amount > 0 ? [{ label: component.label, amount }] : [];
    });
    if (remainingPayment > 0) {
      paymentBreakdown.push({ label: 'Additional payment', amount: remainingPayment });
    }

    const payment: FeePaymentRecord = {
      id: createId('payment'),
      receiptNumber: `LOCAL-${Date.now()}`,
      studentId: student.id,
      studentName: student.fullName,
      enrollmentNumber: student.enrollmentNumber,
      batchName: student.batchName,
      amount: paymentData.amount,
      feeBreakdown: paymentBreakdown,
      paymentMethod: paymentData.paymentMethod,
      transactionReference: createId('transaction'),
      paymentDate: new Date().toISOString().slice(0, 10),
      feeType: paymentData.feeType ?? 'FULL_PAYMENT',
      status: 'SUCCESS',
    };
    updateCollection('feePayments', (payments) => [payment, ...payments]);
    updateCollection('students', (students) => students.map((item) => item.id === student.id
      ? {
          ...item,
          paidFee: item.paidFee + payment.amount,
          pendingFee: Math.max(0, item.pendingFee - payment.amount),
        }
      : item,
    ));
    return payment;
  };

  const publishAnnouncement = async (announcementData: any) => {
    const announcement: Announcement = {
      id: createId('announcement'),
      title: announcementData.title,
      content: announcementData.content,
      senderRole: announcementData.senderRole,
      senderName: announcementData.senderName,
      targetRoles: announcementData.targetRoles,
      branchId: announcementData.branchId,
      branchName: announcementData.branchName,
      priority: announcementData.priority,
      publishedAt: new Date().toISOString(),
    };
    updateCollection('announcements', (announcements) => [announcement, ...announcements]);
  };

  const clearAllData = async () => {
    const current = dataRef.current;
    persistData({
      ...current,
      attendance: [],
      submissions: [],
      examAttempts: [],
      feePayments: [],
      materials: [],
      assignments: [],
      activityLogs: [],
    });
  };

  const loadSampleData = async () => {
    await refreshData();
  };

  return (
    <HighStudyContext.Provider
      value={{
        branches: data.branches,
        courses: data.courses,
        subjects: data.subjects,
        chapters: data.chapters,
        batches: data.batches,
        students: data.students,
        teachers: data.teachers,
        parents: data.parents,
        attendance: data.attendance,
        materials: data.materials,
        assignments: data.assignments,
        submissions: data.submissions,
        exams: data.exams,
        examAttempts: data.examAttempts,
        feePayments: data.feePayments,
        announcements: data.announcements,
        activityLogs: data.activityLogs,
        timetable: data.timetable,
        questionTeachers,
        studentTeacherQuestions,
        currentUser: user,
        currentRole,
        isLoading,
        refreshData,
        addBranch,
        ensureDefaultBranch,
        deleteBranch,
        addCourse,
        updateCourse,
        deleteCourse,
        addBatch,
        updateBatch,
        deleteBatch,
        admitStudent,
        deleteStudent,
        shareStudentFeeStatement,
        updateStudentFee,
        writeOffStudentBalance,
        addTeacher,
        deleteTeacher,
        markBatchAttendance,
        addStudyMaterial,
        deleteStudyMaterial,
        addAssignment,
        submitAssignment,
        evaluateSubmission,
        createExam,
        createLiveClass,
        refreshStudentTeacherQuestions,
        askTeacherQuestion,
        answerStudentQuestion,
        recordExamAttempt,
        processFeePayment,
        publishAnnouncement,
        clearAllData,
        loadSampleData,
      }}
    >
      {children}
    </HighStudyContext.Provider>
  );
};

export const useHighStudy = (): HighStudyContextType => {
  const context = useContext(HighStudyContext);
  if (!context) {
    throw new Error('useHighStudy must be used within a HighStudyProvider');
  }
  return context;
};
