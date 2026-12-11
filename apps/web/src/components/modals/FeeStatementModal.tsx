import React, { useState } from 'react';
import { Download, MessageCircle, Share2, X } from 'lucide-react';
import type {
  Course,
  FeeComponent,
  FeePaymentRecord,
  StudentProfile,
} from '@highstudy/shared-types';

interface FeeStatementModalProps {
  student: StudentProfile;
  course?: Course;
  payments: FeePaymentRecord[];
  academicSession?: string;
  onClose: () => void;
  onShareToParentDashboard?: () => Promise<void>;
}

export const FeeStatementModal: React.FC<FeeStatementModalProps> = ({
  student,
  course,
  payments,
  academicSession,
  onClose,
  onShareToParentDashboard,
}) => {
  const [isSharing, setIsSharing] = useState(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [sharedToParent, setSharedToParent] = useState(Boolean(student.feeStatementSharedAt));
  const [shareError, setShareError] = useState('');
  const [pdfError, setPdfError] = useState('');
  const courseBreakdown: FeeComponent[] = course
    ? [{ label: 'Tuition', amount: course.totalFee }, ...(course.additionalFees || [])]
    : [];
  const courseFeeTotal = courseBreakdown.reduce((sum, item) => sum + item.amount, 0);
  const feeBreakdown = student.feeBreakdown?.length
    ? student.feeBreakdown
    : courseFeeTotal === student.totalFee
      ? courseBreakdown
      : [{ label: 'Program fee', amount: student.totalFee }];
  const whatsappMessage = [
    `Mission Career fee statement for ${student.fullName}`,
    `Course: ${student.courseName}`,
    `Class / Program: ${student.classLevel || course?.classLevel || student.courseName || 'Not set'}`,
    ...feeBreakdown.map((item) => `${item.label}: ₹${item.amount.toLocaleString()}`),
    `Total: ₹${student.totalFee.toLocaleString()}`,
    `Paid: ₹${student.paidFee.toLocaleString()}`,
    `Balance due: ₹${student.pendingFee.toLocaleString()}`,
  ].join('\n');
  const phoneDigits = student.parentPhone?.replace(/\D/g, '') || '';
  const whatsappPhone = phoneDigits.length === 10
    ? `91${phoneDigits}`
    : phoneDigits.startsWith('0') && phoneDigits.length === 11
      ? `91${phoneDigits.slice(1)}`
      : phoneDigits;

  const downloadOfficialStatement = async () => {
    setIsGeneratingPdf(true);
    setPdfError('');
    try {
      const { createFeeStatementPdf } = await import(
        '../../services/feeStatementPdf'
      );
      await Promise.all([
        document.fonts.load('400 12px "Noto Sans Devanagari"', 'नमस्ते Student'),
        document.fonts.load('700 12px "Noto Sans Devanagari"', 'MISSION CARRIER'),
      ]);
      const templateResponse = await fetch(
        '/mission-carrier-premium-fee-documents.pdf',
      );
      if (!templateResponse.ok) {
        throw new Error('Could not load the Mission Carrier fee statement template.');
      }
      const pdfBytes = await createFeeStatementPdf({
        templateBytes: new Uint8Array(await templateResponse.arrayBuffer()),
        student,
        course,
        payments,
        academicSession,
      });
      const objectUrl = URL.createObjectURL(
        new Blob([Uint8Array.from(pdfBytes)], { type: 'application/pdf' }),
      );
      const link = document.createElement('a');
      link.href = objectUrl;
      const fileId = (student.enrollmentNumber || student.id).replace(
        /[^a-zA-Z0-9._-]+/g,
        '-',
      );
      link.download = `mission-carrier-fee-statement-${fileId}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (error) {
      setPdfError(
        error instanceof Error ? error.message : 'Could not generate the official fee statement.',
      );
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
      <section className="fee-print-document w-full max-w-xl space-y-5 rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl">
        <div className="flex items-start justify-between border-b border-slate-200 pb-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">Mission Career · Fee Statement</p>
            <h2 className="mt-1 text-lg font-bold">Student Tuition &amp; Fee Breakdown</h2>
            <p className="mt-1 text-xs text-slate-500">Generated {new Date().toLocaleDateString()}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close fee statement" className="fee-print-hide rounded-lg p-1 text-slate-500 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <div><span className="text-slate-500">Student</span><p className="mt-0.5 font-semibold">{student.fullName}</p></div>
          <div><span className="text-slate-500">Enrollment ID</span><p className="mt-0.5 font-mono font-semibold">{student.enrollmentNumber}</p></div>
          <div><span className="text-slate-500">Course</span><p className="mt-0.5 font-semibold">{student.courseName}</p></div>
          <div><span className="text-slate-500">Class / Program</span><p className="mt-0.5 font-semibold">{student.classLevel || course?.classLevel || student.courseName || 'Not set'}</p></div>
          <div><span className="text-slate-500">Branch</span><p className="mt-0.5 font-semibold">{student.branchName || '—'}</p></div>
          <div><span className="text-slate-500">Batch</span><p className="mt-0.5 font-semibold">{student.batchName || '—'}</p></div>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200 text-sm">
          <div className="flex justify-between bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-600">
            <span>Fee item</span><span>Amount</span>
          </div>
          {feeBreakdown.map((item, index) => (
            <div key={`${item.label}-${index}`} className="flex justify-between border-t border-slate-100 px-4 py-2.5">
              <span>{item.label}</span><span className="font-mono">₹{item.amount.toLocaleString()}</span>
            </div>
          ))}
          <div className="flex justify-between border-t border-slate-200 bg-slate-50 px-4 py-3 font-bold">
            <span>Total fees</span><span className="font-mono">₹{student.totalFee.toLocaleString()}</span>
          </div>
          <div className="flex justify-between px-4 py-2.5 text-emerald-700">
            <span>Paid</span><span className="font-mono">₹{student.paidFee.toLocaleString()}</span>
          </div>
          <div className="flex justify-between border-t border-slate-100 px-4 py-2.5 font-bold text-amber-700">
            <span>Balance due</span><span className="font-mono">₹{student.pendingFee.toLocaleString()}</span>
          </div>
        </div>

        <p className="text-[10px] text-slate-500">Fee items and amounts are set by the institute administrator. This statement is not a payment receipt.</p>
        {shareError && <p role="alert" className="text-xs text-red-600">{shareError}</p>}
        {pdfError && <p role="alert" className="text-xs text-red-600">{pdfError}</p>}
        {sharedToParent && (
          <p role="status" className="text-xs font-medium text-emerald-700">
            Fee statement shared to the parent dashboard.
          </p>
        )}
        <div className="fee-print-hide flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
          <button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-xs text-slate-600 hover:bg-slate-100">Close</button>
          {onShareToParentDashboard && (
            <button
              type="button"
              disabled={isSharing}
              onClick={() => {
                setIsSharing(true);
                setShareError('');
                void onShareToParentDashboard()
                  .then(() => setSharedToParent(true))
                  .catch((error: unknown) => setShareError(error instanceof Error ? error.message : 'Could not share the fee statement.'))
                  .finally(() => setIsSharing(false));
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
            >
              <Share2 className="h-3.5 w-3.5" />
              {isSharing ? 'Sharing...' : sharedToParent ? 'Shared with Parent' : 'Share to Parent Dashboard'}
            </button>
          )}
          <a
            href={`https://wa.me/${whatsappPhone}?text=${encodeURIComponent(whatsappMessage)}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 px-3 py-2 text-xs font-semibold text-white hover:bg-green-700"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            WhatsApp summary
          </a>
          <button
            type="button"
            disabled={isGeneratingPdf}
            onClick={() => void downloadOfficialStatement()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-wait disabled:opacity-60"
          >
            <Download className="h-3.5 w-3.5" />
            {isGeneratingPdf ? 'Generating PDF...' : 'Download official PDF'}
          </button>
        </div>
      </section>
    </div>
  );
};
