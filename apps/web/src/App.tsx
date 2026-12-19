// SPDX-License-Identifier: GPL-3.0-or-later
import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import type { MeDto } from '@costume/shared';
import { api, ApiError, setCsrf, setUnauthorizedHandler } from './lib/api.ts';
import { useApp } from './lib/store.ts';
import { GlobalDialogs } from './components/dialogs.tsx';
import { Layout } from './components/Layout.tsx';
import { Loading } from './components/ui.tsx';
import { Toasts } from './components/Toasts.tsx';
import { OnboardingProvider } from './onboarding/index.ts';
import { t } from './lib/i18n.ts';
import { LoginPage } from './pages/Login.tsx';
import { SetupPage } from './pages/Setup.tsx';

const Dashboard = lazy(() => import('./pages/Dashboard.tsx'));
const Calendar = lazy(() => import('./pages/Calendar.tsx'));
const Rentals = lazy(() => import('./pages/Rentals.tsx'));
const RentalNew = lazy(() => import('./pages/RentalNew.tsx'));
const RentalDetail = lazy(() => import('./pages/RentalDetail.tsx'));
const Assets = lazy(() => import('./pages/Assets.tsx'));
const AssetTypes = lazy(() => import('./pages/AssetTypes.tsx'));
const Care = lazy(() => import('./pages/Care.tsx'));
const Branches = lazy(() => import('./pages/Branches.tsx'));
const Shifts = lazy(() => import('./pages/Shifts.tsx'));
const Customers = lazy(() => import('./pages/Customers.tsx'));
const Reports = lazy(() => import('./pages/Reports.tsx'));
const Users = lazy(() => import('./pages/Users.tsx'));
const Settings = lazy(() => import('./pages/Settings.tsx'));
const Backup = lazy(() => import('./pages/Backup.tsx'));
const About = lazy(() => import('./pages/About.tsx'));
const Guide = lazy(() => import('./onboarding/components.tsx'));
const PrintRental = lazy(() => import('./print/PrintRental.tsx'));
const PrintShift = lazy(() => import('./print/PrintShift.tsx'));
const PrintDebt = lazy(() => import('./print/PrintDebt.tsx'));
const PrintLabels = lazy(() => import('./print/PrintLabels.tsx'));

type Boot = 'loading' | 'setup' | 'login' | 'ready' | 'offline';

export function App() {
  const [boot, setBoot] = useState<Boot>('loading');
  const setMe = useApp((s) => s.setMe);
  const setMode = useApp((s) => s.setMode);
  const me = useApp((s) => s.me);
  const nav = useNavigate();
  const loc = useLocation();

  const load = async () => {
    try {
      const st = await api.get<{ setup: boolean; mode?: 'desktop' | 'server' }>('/setup/status');
      setMode(st.mode ?? 'desktop');
      if (!st.setup) return setBoot('setup');
      try {
        const m = await api.get<MeDto>('/auth/me');
        setCsrf(m.csrfToken);
        setMe(m);
        setBoot('ready');
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) setBoot('login');
        else throw e;
      }
    } catch {
      setBoot('offline');
    }
  };

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setMe(null);
      setBoot('login');
    });
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (boot === 'loading') return <Loading />;
  if (boot === 'offline')
    return (
      <div className="flex h-full items-center justify-center p-8 text-center">
        <div>
          <div className="text-lg font-semibold">{t('Không kết nối được máy chủ HOLO Costume')}</div>
          <div className="mt-2 text-slate-500">{t('Hãy mở lại ứng dụng từ biểu tượng trên màn hình.')}</div>
          <button className="mt-4 rounded bg-brand-600 px-4 py-2 text-white" onClick={() => void load()}>
            {t('Thử lại')}
          </button>
        </div>
      </div>
    );
  if (boot === 'setup') return <SetupPage onDone={() => setBoot('login')} />;
  if (boot === 'login' || !me)
    return (
      <>
        <LoginPage
          onLogin={async () => {
            await load();
            if (loc.pathname === '/login') nav('/');
          }}
        />
        <Toasts />
      </>
    );

  const isPrint = loc.pathname.startsWith('/print/');
  const routes = (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/print/rental/:id" element={<PrintRental />} />
        <Route path="/print/shift/:id" element={<PrintShift />} />
        <Route path="/print/debt/:id" element={<PrintDebt />} />
        <Route path="/print/labels" element={<PrintLabels />} />
        <Route path="/" element={<Dashboard />} />
        <Route path="/calendar" element={<Calendar />} />
        <Route path="/rentals" element={<Rentals />} />
        <Route path="/rentals/new" element={<RentalNew />} />
        <Route path="/rentals/:id" element={<RentalDetail />} />
        <Route path="/assets" element={<Assets />} />
        <Route path="/asset-types" element={<AssetTypes />} />
        <Route path="/care" element={<Care />} />
        <Route path="/branches" element={<Branches />} />
        <Route path="/shifts" element={<Shifts />} />
        <Route path="/customers" element={<Customers />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/users" element={<Users />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/backup" element={<Backup />} />
        <Route path="/about" element={<About />} />
        <Route path="/guide" element={<Guide />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
  if (isPrint) return <OnboardingProvider>{routes}</OnboardingProvider>;
  return (
    <OnboardingProvider>
      <Layout>{routes}</Layout>
      <GlobalDialogs />
      <Toasts />
    </OnboardingProvider>
  );
}
