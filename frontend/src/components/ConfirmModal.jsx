import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { restoreFocusIfConnected, trapFocusInContainer } from '../utils/focusTrap';

/**
 * Accessible confirmation and prompt modal replacing native browser dialogs.
 */
export function ConfirmModal({
  isOpen,
  title = 'Confirm Action',
  message = '',
  mode = 'confirm', // 'confirm' | 'prompt'
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'primary', // 'primary' | 'danger'
  inputLabel = 'Value',
  inputPlaceholder = '',
  inputType = 'text', // 'text' | 'number'
  initialValue = '',
  min,
  required = true,
  onConfirm,
  onCancel,
}) {
  const titleId = useId();
  const descId = useId();
  const inputId = useId();
  const errorId = useId();
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState('');
  const inputRef = useRef(null);
  const confirmBtnRef = useRef(null);
  const previousFocusRef = useRef(null);
  const dialogRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setValue(initialValue ?? '');
      setError('');
    }
  }, [isOpen, initialValue]);

  useEffect(() => {
    if (isOpen) {
      previousFocusRef.current = document.activeElement;
      const timer = setTimeout(() => {
        if (inputRef.current) {
          inputRef.current.focus();
          inputRef.current.select?.();
        } else if (confirmBtnRef.current) {
          confirmBtnRef.current.focus();
        }
      }, 0);
      return () => clearTimeout(timer);
    }
    restoreFocusIfConnected(previousFocusRef);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCancel?.();
      } else if (e.key === 'Tab') {
        trapFocusInContainer(e, dialogRef.current);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (mode === 'prompt') {
      const trimmed = String(value ?? '').trim();
      if (required && !trimmed) {
        setError('Please enter a valid value.');
        return;
      }
      if (inputType === 'number') {
        const parsed = Number(trimmed);
        if (Number.isNaN(parsed) || !Number.isInteger(parsed) || (min !== undefined && parsed < min)) {
          setError(`Please enter a whole number${min !== undefined ? ` (>= ${min})` : ''}.`);
          return;
        }
        onConfirm?.(parsed);
        return;
      }
      onConfirm?.(trimmed);
      return;
    }
    onConfirm?.();
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={message ? descId : undefined}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel?.();
      }}
    >
      <div className="bg-white rounded-lg shadow-2xl max-w-md w-full p-5 sm:p-6 border border-sk-border space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                variant === 'danger' ? 'bg-rose-100 text-rose-700' : 'bg-blue-50 text-sk-navy'
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h3 id={titleId} className="text-base font-bold text-sk-ink truncate">
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close dialog"
            className="p-1.5 text-sk-muted hover:text-sk-ink rounded transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {message && (
          <p id={descId} className="text-xs text-sk-muted leading-relaxed">
            {message}
          </p>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'prompt' && (
            <div>
              <label htmlFor={inputId} className="block text-xs font-bold text-gray-700 mb-1">
                {inputLabel}
              </label>
              <input
                ref={inputRef}
                id={inputId}
                type={inputType}
                min={min}
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  if (error) setError('');
                }}
                placeholder={inputPlaceholder}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? errorId : undefined}
                className={`w-full p-2.5 text-xs border rounded-sm focus:outline-none ${
                  error
                    ? 'border-rose-500 focus:ring-1 focus:ring-rose-500'
                    : 'border-gray-300 focus:border-sk-navy focus:ring-1 focus:ring-sk-navy'
                }`}
              />
              {error && (
                <p id={errorId} className="text-[11px] font-semibold text-rose-700 mt-1">
                  {error}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-gray-100">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 text-xs font-bold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-sm transition cursor-pointer"
            >
              {cancelLabel}
            </button>
            <button
              ref={confirmBtnRef}
              type="submit"
              className={`px-5 py-2 text-xs font-bold text-white rounded-sm shadow-xs transition cursor-pointer ${
                variant === 'danger'
                  ? 'bg-sk-danger hover:bg-red-700'
                  : 'bg-sk-navy hover:bg-sk-navy-dark'
              }`}
            >
              {confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
