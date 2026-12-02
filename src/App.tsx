import { useEffect, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { AdminView } from './components/AdminView';
import { CrewShareView } from './components/CrewShareView';
import { PassengerMapView } from './components/PassengerMapView';
import { useRadaSocket } from './hooks/useRadaSocket';

type AppTab = 'passenger' | 'crew' | 'admin';

const MAPS_API_KEY =
  (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '';

export function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('passenger');
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  const {
    routes,
    nganyas,
    reports,
    loading,
    error,
    sendCrewMessage,
    refreshState,
  } = useRadaSocket();

  useEffect(() => {
    const onQuotaExceeded = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () =>
      window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  return (
    <APIProvider
      apiKey={MAPS_API_KEY}
      libraries={['marker']}
      region="KE"
      language="en"
    >
      <div className="min-h-screen bg-slate-50 text-slate-900">
        {quotaExceeded && (
          <div className="sticky top-0 z-50 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-xs text-amber-900 shadow-sm md:text-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-amber-950 underline hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}

        {/* Strict 3-Zone Top Bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-8 border-b border-slate-200 bg-white px-4 sm:px-6">
          <button
            type="button"
            onClick={() => setActiveTab('passenger')}
            className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Rada
          </button>

          <nav
            aria-label="Primary workspace navigation"
            className="flex items-center gap-6 text-sm font-medium text-slate-600"
          >
            <button
              type="button"
              onClick={() => setActiveTab('passenger')}
              className={`border-b-2 py-5 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'passenger'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Live Map
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('crew')}
              className={`border-b-2 py-5 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'crew'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Crew Share
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('admin')}
              className={`border-b-2 py-5 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'admin'
                  ? 'border-slate-900 text-slate-900'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Admin
            </button>
          </nav>

          <div className="shrink-0">
            {activeTab === 'crew' ? (
              <button
                type="button"
                onClick={() => setActiveTab('passenger')}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                View Live Map
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('crew')}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                Share GPS
              </button>
            )}
          </div>
        </header>

        {error && (
          <div className="border-b border-rose-200 bg-rose-50 px-4 py-2 text-center text-xs font-medium text-rose-800">
            {error}
          </div>
        )}

        {activeTab === 'passenger' && (
          <PassengerMapView
            routes={routes}
            nganyas={nganyas}
            loading={loading}
            onReportSubmitted={refreshState}
          />
        )}

        {activeTab === 'crew' && (
          <CrewShareView
            routes={routes}
            nganyas={nganyas}
            sendCrewMessage={sendCrewMessage}
            onRegistered={refreshState}
          />
        )}

        {activeTab === 'admin' && (
          <AdminView
            routes={routes}
            nganyas={nganyas}
            reports={reports}
            onRefresh={refreshState}
          />
        )}
      </div>
    </APIProvider>
  );
}

export default App;
