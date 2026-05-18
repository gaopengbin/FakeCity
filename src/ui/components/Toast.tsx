import React, { createContext, useContext, useState, useCallback, useRef, useEffect } from 'react';
import { X, CheckCircle, AlertCircle, Info, AlertTriangle } from 'lucide-react';

// Toast types
type ToastType = 'success' | 'error' | 'info' | 'warning';

interface Toast {
  id: string;
  message: string;
  type: ToastType;
  duration?: number;
}

// Dialog types
interface DialogOptions {
  title?: string;
  message: string;
  type?: 'alert' | 'confirm';
  confirmText?: string;
  cancelText?: string;
}

interface DialogState extends DialogOptions {
  resolve: (value: boolean) => void;
}

// Context
interface ToastContextType {
  toast: (message: string, type?: ToastType, duration?: number) => void;
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
  warning: (message: string) => void;
  alert: (message: string, title?: string) => Promise<boolean>;
  confirm: (message: string, title?: string) => Promise<boolean>;
}

const ToastContext = createContext<ToastContextType | null>(null);

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}

// Toast item component
function ToastItem({ toast, onClose }: { toast: Toast; onClose: () => void }) {
  useEffect(() => {
    if (toast.duration !== 0) {
      const timer = setTimeout(onClose, toast.duration || 3000);
      return () => clearTimeout(timer);
    }
  }, [toast, onClose]);

  const icons = {
    success: <CheckCircle className="w-4 h-4 text-green-400" />,
    error: <AlertCircle className="w-4 h-4 text-red-400" />,
    info: <Info className="w-4 h-4 text-blue-400" />,
    warning: <AlertTriangle className="w-4 h-4 text-yellow-400" />,
  };

  const bgColors = {
    success: 'bg-green-900/90 border-green-700',
    error: 'bg-red-900/90 border-red-700',
    info: 'bg-blue-900/90 border-blue-700',
    warning: 'bg-yellow-900/90 border-yellow-700',
  };

  return (
    <div 
      className={`flex items-center gap-3 px-4 py-3 rounded-lg shadow-lg border backdrop-blur ${bgColors[toast.type]} animate-slide-in`}
    >
      {icons[toast.type]}
      <span className="text-sm text-white flex-1">{toast.message}</span>
      <button onClick={onClose} className="text-zinc-400 hover:text-white">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

// Dialog component
function Dialog({ dialog, onClose }: { dialog: DialogState; onClose: (result: boolean) => void }) {
  const handleConfirm = () => onClose(true);
  const handleCancel = () => onClose(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleCancel();
      if (e.key === 'Enter') handleConfirm();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50">
      <div className="bg-zinc-800 rounded-lg shadow-xl w-[400px] border border-zinc-600 animate-scale-in">
        {dialog.title && (
          <div className="px-4 py-3 border-b border-zinc-700">
            <h3 className="text-sm font-semibold text-white">{dialog.title}</h3>
          </div>
        )}
        <div className="px-4 py-4">
          <p className="text-sm text-zinc-300 whitespace-pre-wrap">{dialog.message}</p>
        </div>
        <div className="px-4 py-3 border-t border-zinc-700 flex justify-end gap-2">
          {dialog.type === 'confirm' && (
            <button
              onClick={handleCancel}
              className="px-4 py-1.5 text-sm text-zinc-300 hover:text-white hover:bg-zinc-700 rounded"
            >
              {dialog.cancelText || '取消'}
            </button>
          )}
          <button
            onClick={handleConfirm}
            className="px-4 py-1.5 text-sm bg-blue-600 hover:bg-blue-500 text-white rounded"
            autoFocus
          >
            {dialog.confirmText || '确定'}
          </button>
        </div>
      </div>
    </div>
  );
}

// Provider component
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const idRef = useRef(0);

  const removeToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const toast = useCallback((message: string, type: ToastType = 'info', duration = 3000) => {
    const id = `toast-${++idRef.current}`;
    setToasts(prev => [...prev, { id, message, type, duration }]);
  }, []);

  const success = useCallback((message: string) => toast(message, 'success'), [toast]);
  const error = useCallback((message: string) => toast(message, 'error', 5000), [toast]);
  const info = useCallback((message: string) => toast(message, 'info'), [toast]);
  const warning = useCallback((message: string) => toast(message, 'warning', 4000), [toast]);

  const showDialog = useCallback((options: DialogOptions): Promise<boolean> => {
    return new Promise(resolve => {
      setDialog({ ...options, resolve });
    });
  }, []);

  const alert = useCallback((message: string, title?: string) => {
    return showDialog({ message, title, type: 'alert' });
  }, [showDialog]);

  const confirm = useCallback((message: string, title?: string) => {
    return showDialog({ message, title, type: 'confirm' });
  }, [showDialog]);

  const handleDialogClose = useCallback((result: boolean) => {
    if (dialog) {
      dialog.resolve(result);
      setDialog(null);
    }
  }, [dialog]);

  const ctx: ToastContextType = { toast, success, error, info, warning, alert, confirm };

  return (
    <ToastContext.Provider value={ctx}>
      {children}
      
      {/* Toast container */}
      <div className="fixed top-4 right-4 z-[100] flex flex-col gap-2 pointer-events-none">
        {toasts.map(t => (
          <div key={t.id} className="pointer-events-auto">
            <ToastItem toast={t} onClose={() => removeToast(t.id)} />
          </div>
        ))}
      </div>

      {/* Dialog */}
      {dialog && <Dialog dialog={dialog} onClose={handleDialogClose} />}
    </ToastContext.Provider>
  );
}

// CSS animations (add to global styles or use tailwind plugin)
const style = document.createElement('style');
style.textContent = `
  @keyframes slide-in {
    from { transform: translateX(100%); opacity: 0; }
    to { transform: translateX(0); opacity: 1; }
  }
  @keyframes scale-in {
    from { transform: scale(0.95); opacity: 0; }
    to { transform: scale(1); opacity: 1; }
  }
  .animate-slide-in { animation: slide-in 0.2s ease-out; }
  .animate-scale-in { animation: scale-in 0.15s ease-out; }
`;
document.head.appendChild(style);
