import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { firebaseConfig, type FirestoreErrorInfo } from '../firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('ErrorBoundary caught error:', error, info);
  }

  private parseFirestoreError(message: string): FirestoreErrorInfo | null {
    try {
      const parsed = JSON.parse(message) as FirestoreErrorInfo;
      if (parsed && typeof parsed.error === 'string' && 'operationType' in parsed) {
        return parsed;
      }
    } catch {
      // Not a JSON FirestoreErrorInfo payload
    }
    return null;
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const rawMessage = this.state.error?.message || 'Une erreur inattendue est survenue.';
    const firestoreInfo = this.parseFirestoreError(rawMessage);
    const effectiveMsg = firestoreInfo?.error || rawMessage;
    const isQuotaError = effectiveMsg.toLowerCase().includes('quota exceeded');
    const isPermissionError =
      effectiveMsg.toLowerCase().includes('permission') ||
      effectiveMsg.toLowerCase().includes('insufficient');
    const isFirebaseRelated =
      Boolean(firestoreInfo) ||
      isQuotaError ||
      isPermissionError ||
      /firebase|firestore/i.test(effectiveMsg);

    const upgradeUrl = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;

    return (
      <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white border border-red-200 rounded-xl shadow-sm p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-red-50 text-red-600 shrink-0">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div className="space-y-1 min-w-0">
              <h1 className="text-lg font-semibold text-slate-900">
                {isQuotaError
                  ? 'Quota Firebase dépassé'
                  : isPermissionError
                    ? 'Accès Firebase refusé'
                    : isFirebaseRelated
                      ? 'Erreur de synchronisation Firebase'
                      : 'Une erreur est survenue'}
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                {isQuotaError
                  ? 'Le quota gratuit quotidien Firestore a été atteint pour ce projet. Vous pouvez passer au plan Blaze dans la console Firebase pour continuer la synchronisation.'
                  : isPermissionError
                    ? "Vos droits d'accès ou la vérification de votre adresse e-mail ne permettent pas cette opération Firestore."
                    : effectiveMsg}
              </p>
            </div>
          </div>

          {firestoreInfo && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs font-mono text-slate-600 break-all space-y-1">
              <div>Opération : {firestoreInfo.operationType}</div>
              {firestoreInfo.path && <div>Chemin : {firestoreInfo.path}</div>}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2">
            {isQuotaError && (
              <a
                href={upgradeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg"
              >
                Ouvrir la console Firebase
              </a>
            )}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Recharger l’application
            </button>
          </div>
        </div>
      </div>
    );
  }
}
