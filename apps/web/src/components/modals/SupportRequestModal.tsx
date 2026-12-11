import { useState, type FC, type FormEvent } from 'react';
import { HelpCircle, Send, X } from 'lucide-react';

interface SupportRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SupportRequestModal: FC<SupportRequestModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [category, setCategory] = useState('ACCOUNT');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sent, setSent] = useState(false);

  if (!isOpen) return null;

  const submitRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setIsSending(true);
    try {
      const response = await fetch('/api/support/requests', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category, subject, message }),
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const responseError =
          typeof payload === 'object' &&
          payload !== null &&
          'error' in payload &&
          typeof payload.error === 'string'
            ? payload.error
            : `Could not send support request (HTTP ${response.status}).`;
        throw new Error(responseError);
      }
      setSent(true);
      setSubject('');
      setMessage('');
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Could not send the support request.',
      );
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSending) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="support-request-title"
        className="w-full max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
          <h2
            id="support-request-title"
            className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white"
          >
            <HelpCircle className="h-5 w-5 text-blue-600" />
            Help &amp; Support
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={isSending}
            aria-label="Close support form"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {sent ? (
          <div className="space-y-4 text-sm">
            <p className="text-emerald-700 dark:text-emerald-300">
              Your request was sent. The support team will follow up at the
              email linked to your account.
            </p>
            <p className="text-xs text-slate-500">
              You can also contact missioncarrier8@gmail.com.
            </p>
            <button
              type="button"
              onClick={() => {
                setSent(false);
                onClose();
              }}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={submitRequest} className="space-y-4">
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium text-slate-700 dark:text-slate-200">
                Request type
              </span>
              <select
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="ACCOUNT">Account access</option>
                <option value="COURSE">Course or learning</option>
                <option value="PAYMENT">Fees or payments</option>
                <option value="TECHNICAL">Technical issue</option>
                <option value="OTHER">Other</option>
              </select>
            </label>
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium text-slate-700 dark:text-slate-200">
                Subject
              </span>
              <input
                required
                minLength={3}
                maxLength={120}
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </label>
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium text-slate-700 dark:text-slate-200">
                How can we help?
              </span>
              <textarea
                required
                minLength={10}
                maxLength={5000}
                rows={5}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                className="w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </label>
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                Sent to missioncarrier8@gmail.com
              </span>
              <button
                type="submit"
                disabled={isSending}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-wait disabled:opacity-60"
              >
                <Send className="h-4 w-4" />
                {isSending ? 'Sending…' : 'Send request'}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
};
