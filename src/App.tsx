import React from 'react';
import { AppStateProvider, useAppState } from './context/AppStateContext';
import { DefaultView } from './components/DefaultView';
import { FullscreenView } from './components/FullscreenView';
import { SettingsPage } from './components/SettingsPage';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected application error',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="w-full h-dvh bg-[#0B0F17] text-[#F8FAFC] flex items-center justify-center p-6">
          <div className="max-w-sm w-full bg-[#131923] border border-[#232C3B] rounded-2xl p-5 text-center">
            <h2 className="text-base font-semibold text-[#F8FAFC]">
              Nav+Media recovered from an error
            </h2>
            <p className="mt-2 text-xs text-[#94A3B8] break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="mt-4 px-4 py-2 rounded-full bg-[#38BDF8] text-[#0B0F17] text-xs font-semibold cursor-pointer"
            >
              Reload Dashboard
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const RootShell: React.FC = () => {
  const { activeApp, isSettingsOpen, toastMessage } = useAppState();
  const [quotaExceeded, setQuotaExceeded] = React.useState(false);

  React.useEffect(() => {
    const handleQuotaExceeded = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    };
  }, []);

  return (
    <div className="relative w-full h-dvh bg-[#0B0F17] text-[#F8FAFC] overflow-hidden flex flex-col pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]">
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm shrink-0">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <div className="relative flex-1 min-h-0 w-full">
        {activeApp === 'defaultView' ? <DefaultView /> : <FullscreenView />}
      </div>

      {isSettingsOpen && <SettingsPage />}

      {toastMessage && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-lg bg-[#1E293B] border border-[#334155] text-xs font-medium text-[#F8FAFC] shadow-xl">
          {toastMessage}
        </div>
      )}
    </div>
  );
};

export function App() {
  return (
    <AppErrorBoundary>
      <AppStateProvider>
        <RootShell />
      </AppStateProvider>
    </AppErrorBoundary>
  );
}

export default App;
