/**
 * Add Faculty / Teacher Modal
 * Onboard faculty members with specialization and qualifications
 */

import React, { useState } from 'react';
import { X, Users } from 'lucide-react';
import { useHighStudy } from '../../context/HighStudyContext';

interface AddTeacherModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AddTeacherModal: React.FC<AddTeacherModalProps> = ({ isOpen, onClose }) => {
  const { addTeacher, branches, subjects } = useHighStudy();

  const [formData, setFormData] = useState({
    fullName: '',
    employeeCode: `HST-${Math.floor(200 + Math.random() * 800)}`,
    email: '',
    phone: '',
    loginId: '',
    password: '',
    specialization: 'Rotational Dynamics & Thermodynamics',
    qualification: 'M.Sc. Physics (IIT Delhi)',
    experienceYears: 8,
  });
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState<{ loginId: string; password: string } | null>(null);

  if (!isOpen) return null;

  const handleClose = () => {
    setCreatedCredentials(null);
    setErrorMessage('');
    setFormData((previous) => ({ ...previous, loginId: '', password: '' }));
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.fullName.trim()) return;

    setErrorMessage('');
    setIsSubmitting(true);
    try {
      await addTeacher({
        employeeCode: formData.employeeCode,
        fullName: formData.fullName.trim(),
        email: formData.email.trim(),
        phone: formData.phone.trim(),
        loginId: formData.loginId.trim(),
        password: formData.password,
        specialization: formData.specialization,
        qualification: formData.qualification,
        experienceYears: Number(formData.experienceYears) || 5,
        assignedBranchIds: branches.map((b) => b.id),
        assignedSubjectIds: subjects.length > 0 ? [subjects[0].id] : [],
        assignedSubjects: [formData.specialization],
        assignedBatches: [],
      });
      setCreatedCredentials({ loginId: formData.loginId.trim(), password: formData.password });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not register this teacher.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-indigo-100 dark:bg-indigo-900/60 text-indigo-600 dark:text-indigo-300 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Register Faculty Member</h3>
              <p className="text-[11px] text-slate-500">Add teaching staff with academic credentials and specialization</p>
            </div>
          </div>
          <button onClick={handleClose} className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-500 font-medium mb-1">Teacher Full Name *</label>
              <input
                type="text"
                required
                placeholder="e.g. Dr. K. V. Raman"
                value={formData.fullName}
                onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block text-slate-500 font-medium mb-1">Employee Code</label>
              <input
                type="text"
                value={formData.employeeCode}
                onChange={(e) => setFormData({ ...formData, employeeCode: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-mono focus:outline-hidden"
              />
            </div>
          </div>

          <div>
            <div>
              <label className="block text-slate-500 font-medium mb-1">Contact Email *</label>
              <input
                type="email"
                required
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-500 font-medium mb-1">Phone Contact</label>
            <input
              type="text"
              placeholder="+91 98110 12000"
              value={formData.phone}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-500 font-medium mb-1">Teacher Login ID *</label>
              <input
                type="text"
                required
                minLength={3}
                maxLength={64}
                pattern="[A-Za-z0-9._-]+"
                autoComplete="off"
                value={formData.loginId}
                onChange={(e) => setFormData({ ...formData, loginId: e.target.value })}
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
                value={formData.password}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-500 font-medium mb-1">Subject Specialization</label>
              <input
                type="text"
                placeholder="e.g. Organic Chemistry & Mechanisms"
                value={formData.specialization}
                onChange={(e) => setFormData({ ...formData, specialization: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block text-slate-500 font-medium mb-1">Qualifications &amp; Degrees</label>
              <input
                type="text"
                placeholder="e.g. Ph.D. Chemistry, IIT Bombay"
                value={formData.qualification}
                onChange={(e) => setFormData({ ...formData, qualification: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-500 font-medium mb-1">Teaching Experience (Years)</label>
            <input
              type="number"
              min="0"
              max="50"
              value={formData.experienceYears}
              onChange={(e) => setFormData({ ...formData, experienceYears: parseInt(e.target.value) || 5 })}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-mono tabular-nums focus:outline-hidden"
            />
          </div>

          {createdCredentials && (
            <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
              <p className="font-semibold">Teacher account created. Share these credentials securely:</p>
              <p className="mt-1">Login ID: <span className="font-mono">{createdCredentials.loginId}</span></p>
              <p>Password: <span className="font-mono">{createdCredentials.password}</span></p>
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
              className="px-4 py-2 font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-xs disabled:opacity-60"
            >
              {isSubmitting ? 'Saving...' : createdCredentials ? 'Account Created' : 'Register Faculty'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
