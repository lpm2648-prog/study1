/**
 * Add Physical Branch Modal
 * Real-world form to onboard new coaching institute branch locations
 */

import React, { useState } from 'react';
import { X, Building2 } from 'lucide-react';
import { useHighStudy } from '../../context/HighStudyContext';

interface AddBranchModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AddBranchModal: React.FC<AddBranchModalProps> = ({ isOpen, onClose }) => {
  const { addBranch } = useHighStudy();

  const [formData, setFormData] = useState({
    name: '',
    code: '',
    city: '',
    address: '',
    phone: '',
    email: '',
    branchAdminName: '',
    adminLoginId: '',
    adminPassword: '',
  });
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState<{ loginId: string; password: string } | null>(null);

  if (!isOpen) return null;

  const handleClose = () => {
    setCreatedCredentials(null);
    setErrorMessage('');
    setFormData((previous) => ({ ...previous, adminLoginId: '', adminPassword: '' }));
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.city.trim()) return;

    setErrorMessage('');
    setIsSubmitting(true);
    try {
      await addBranch({
        name: formData.name.trim(),
        code: formData.code.trim() || `HS-${formData.city.substring(0, 3).toUpperCase()}`,
        city: formData.city.trim(),
        address: formData.address.trim() || `${formData.city} Central Hub`,
        phone: formData.phone.trim() || '+91 11 4920 8000',
        email: formData.email.trim() || `${formData.city.toLowerCase()}@example.org`,
        branchAdminName: formData.branchAdminName.trim() || 'Assigned Branch Director',
        adminLoginId: formData.adminLoginId.trim(),
        adminPassword: formData.adminPassword,
        isActive: true,
      });
      setCreatedCredentials({ loginId: formData.adminLoginId.trim(), password: formData.adminPassword });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not create this branch admin account.');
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
              <Building2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Onboard Physical Campus Branch</h3>
              <p className="text-[11px] text-slate-500">Add a new institute facility under centralized management</p>
            </div>
          </div>
          <button onClick={handleClose} className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-500 dark:text-slate-400 font-medium mb-1">Campus Name *</label>
              <input
                type="text"
                required
                placeholder="e.g. South Ridge Tech Campus"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block text-slate-500 dark:text-slate-400 font-medium mb-1">Branch Code</label>
              <input
                type="text"
                placeholder="e.g. HS-SOUTH"
                value={formData.code}
                onChange={(e) => setFormData({ ...formData, code: e.target.value.toUpperCase() })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-mono uppercase focus:outline-hidden"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-500 dark:text-slate-400 font-medium mb-1">City *</label>
              <input
                type="text"
                required
                placeholder="e.g. Bengaluru"
                value={formData.city}
                onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block text-slate-500 dark:text-slate-400 font-medium mb-1">Branch Admin Name</label>
              <input
                type="text"
                required
                placeholder="e.g. Dr. K. Srinivasan"
                value={formData.branchAdminName}
                onChange={(e) => setFormData({ ...formData, branchAdminName: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-500 dark:text-slate-400 font-medium mb-1">Admin Login ID *</label>
              <input
                type="text"
                required
                minLength={3}
                maxLength={64}
                pattern="[A-Za-z0-9._-]+"
                autoComplete="off"
                value={formData.adminLoginId}
                onChange={(e) => setFormData({ ...formData, adminLoginId: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block text-slate-500 dark:text-slate-400 font-medium mb-1">Initial Password *</label>
              <input
                type="password"
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                value={formData.adminPassword}
                onChange={(e) => setFormData({ ...formData, adminPassword: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-500 dark:text-slate-400 font-medium mb-1">Full Physical Address</label>
            <input
              type="text"
              placeholder="Plot No., Sector / Road, Landmark"
              value={formData.address}
              onChange={(e) => setFormData({ ...formData, address: e.target.value })}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-500 dark:text-slate-400 font-medium mb-1">Desk Phone</label>
              <input
                type="text"
                placeholder="+91 80 4920 1200"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block text-slate-500 dark:text-slate-400 font-medium mb-1">Official Email</label>
              <input
                type="email"
                placeholder="branch@example.org"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
              />
            </div>
          </div>

          {createdCredentials && (
            <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
              <p className="font-semibold">Branch Admin account created. Share these credentials securely:</p>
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
              className="px-4 py-2 font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? 'Creating...' : createdCredentials ? 'Account Created' : 'Create Branch'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
