// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  BookOpen,
  Building2,
  CalendarRange,
  Shirt,
  Clock,
  DatabaseBackup,
  FilePlus2,
  FileText,
  Home,
  Info,
  LifeBuoy,
  LogOut,
  Settings as SettingsIcon,
  Tags,
  UserCog,
  Users,
  WashingMachine,
  AlertTriangle,
  ChevronDown,
  Menu,
  X,
} from 'lucide-react';
import type { Permission } from '@costume/shared';
import { api } from '../lib/api.ts';
import { useApp } from '../lib/store.ts';
import { dt, roleLabel } from '../lib/format.ts';
import { t } from '../lib/i18n.ts';
import { cx } from './ui.tsx';
import { LangSwitch } from './LangSwitch.tsx';

/** Trang hỗ trợ HOLO, mở ở tab hoặc cửa sổ mới. */
const SUPPORT_URL = 'https://holoai.vn/ho-tro';

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  perm?: Permission;
}
/** Thanh điều hướng dưới đáy trên điện thoại: các màn chủ cửa hàng hay xem nhất. */
const MOBILE_TABS: NavItem[] = [
  { to: '/', label: 'Tổng quan', icon: <Home size={20} /> },
  { to: '/calendar', label: 'Lịch đồ', icon: <CalendarRange size={20} />, perm: 'rentals.read' },
  { to: '/rentals', label: 'Đơn thuê', icon: <FileText size={20} />, perm: 'rentals.read' },
  { to: '/reports', label: 'Báo cáo', icon: <BarChart3 size={20} />, perm: 'reports.view' },
];

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: 'Cho thuê',
    items: [
      { to: '/rentals/new', label: 'Tạo đơn thuê', icon: <FilePlus2 size={18} />, perm: 'rentals.create' },
      { to: '/', label: 'Tổng quan', icon: <Home size={18} /> },
      { to: '/calendar', label: 'Lịch đồ', icon: <CalendarRange size={18} />, perm: 'rentals.read' },
      { to: '/rentals', label: 'Đơn thuê', icon: <FileText size={18} />, perm: 'rentals.read' },
      { to: '/customers', label: 'Khách hàng & công nợ', icon: <Users size={18} />, perm: 'customers.read' },
      { to: '/shifts', label: 'Ca làm việc', icon: <Clock size={18} /> },
    ],
  },
  {
    group: 'Kho đồ',
    items: [
      { to: '/assets', label: 'Hiện vật', icon: <Shirt size={18} />, perm: 'assets.read' },
      { to: '/asset-types', label: 'Mẫu & bảng giá', icon: <Tags size={18} />, perm: 'assets.read' },
      { to: '/care', label: 'Giặt / sửa', icon: <WashingMachine size={18} />, perm: 'care.read' },
    ],
  },
  {
    group: 'Quản trị',
    items: [
      { to: '/reports', label: 'Báo cáo', icon: <BarChart3 size={18} />, perm: 'reports.view' },
      { to: '/branches', label: 'Chi nhánh', icon: <Building2 size={18} />, perm: 'settings.manage' },
      { to: '/users', label: 'Người dùng', icon: <UserCog size={18} />, perm: 'users.manage' },
      { to: '/settings', label: 'Cài đặt', icon: <SettingsIcon size={18} /> },
      { to: '/backup', label: 'Sao lưu & khôi phục', icon: <DatabaseBackup size={18} />, perm: 'backup.create' },
      { to: '/guide', label: 'Hướng dẫn', icon: <BookOpen size={18} /> },
      { to: '/about', label: 'Giới thiệu', icon: <Info size={18} /> },
    ],
  },
];

/** Nút thả xuống trên thanh menu ngang (vùng tối). Đóng khi bấm ra ngoài, Esc hoặc đổi trang. */
function TopMenu({ label, active, align = 'left', children }: { label: ReactNode; active?: boolean; align?: 'left' | 'right'; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cx('flex h-9 items-center gap-1 whitespace-nowrap rounded-md px-3 text-sm font-medium', active ? 'bg-slate-800 text-white' : 'text-slate-300 hover:bg-slate-800 hover:text-white')}
      >
        {label}
        <ChevronDown size={14} className={cx('transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div
          role="menu"
          className={cx(
            'theme-unfixed absolute top-full z-50 mt-1 min-w-56 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 text-sm text-slate-800 shadow-lg',
            align === 'right' ? 'right-0' : 'left-0',
          )}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const me = useApp((s) => s.me)!;
  const can = useApp((s) => s.can);
  const nav = useNavigate();
  const loc = useLocation();
  const health = useQuery({ queryKey: ['health'], queryFn: () => api.get('/health/ready'), refetchInterval: 60_000 });
  const shift = useQuery({ queryKey: ['shift-current'], queryFn: () => api.get('/shifts/current'), refetchInterval: 60_000 });
  const pos = false;
  const horizontal = useApp((s) => s.navLayout) === 'horizontal';
  const [drawer, setDrawer] = useState(false);
  useEffect(() => setDrawer(false), [loc.pathname]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'F1') {
        e.preventDefault();
        if (can('rentals.create')) nav('/rentals/new');
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [can, nav]);

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      location.href = '/';
    }
  };

  const navList = (compact: boolean) =>
    NAV.map((g) => {
      const items = g.items.filter((i) => !i.perm || can(i.perm));
      if (!items.length) return null;
      return (
        <div key={g.group} className="mt-3">
          {!compact && <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{t(g.group)}</div>}
          {items.map((i) => (
            <NavLink
              key={i.to}
              to={i.to}
              end={i.to === '/'}
              title={t(i.label)}
              className={({ isActive }) => cx('flex items-center gap-3 rounded-md px-3 py-2 text-sm', isActive ? 'bg-brand-600 text-white' : 'hover:bg-slate-800')}
            >
              {i.icon}
              {!compact && t(i.label)}
            </NavLink>
          ))}
        </div>
      );
    });

  const tabs = MOBILE_TABS.filter((i) => !i.perm || can(i.perm));

  const isActive = (to: string) => (to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(to));
  const shiftBadge = shift.data ? (
    <span className="whitespace-nowrap rounded bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-700">{t('Ca đang mở · {name}', { name: shift.data.cashierName })}</span>
  ) : (
    <button className="whitespace-nowrap rounded bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-800" onClick={() => nav('/shifts')}>
      {t('Chưa mở ca')}
    </button>
  );

  /** Máy tính, bố cục ngang: thanh menu tối trên cùng, mỗi nhóm là một nút thả xuống. */
  const topNav = (
    <div data-tour="nav-main" className="theme-fixed menu-surface no-print hidden h-14 shrink-0 items-center gap-1 bg-slate-900 px-3 text-slate-200 lg:flex">
      <NavLink to="/" className="mr-2 flex items-center gap-2 font-bold text-white">
        <img src="/favicon.svg" alt="" className="h-8 w-8" />
        <span className="hidden xl:inline">HOLO Costume</span>
      </NavLink>
      {can('rentals.create') && (
        <NavLink
          data-tour="nav-new-rental"
          to="/rentals/new"
          className={({ isActive: a }) => cx('flex h-9 items-center gap-2 whitespace-nowrap rounded-md px-3 text-sm font-semibold', a ? 'bg-brand-600 text-white' : 'text-white hover:bg-slate-800')}
        >
          <FilePlus2 size={16} /> {t('Tạo đơn thuê')}
          <span className="text-[10px] font-normal opacity-70">F1</span>
        </NavLink>
      )}
      {NAV.map((g) => {
        const items = g.items.filter((i) => (!i.perm || can(i.perm)) && i.to !== '/rentals/new');
        if (!items.length) return null;
        return (
          <TopMenu key={g.group} label={t(g.group)} active={items.some((i) => isActive(i.to))}>
            {(close) =>
              items.map((i) => (
                <NavLink
                  key={i.to}
                  to={i.to}
                  end={i.to === '/'}
                  role="menuitem"
                  onClick={close}
                  className={({ isActive: a }) => cx('flex items-center gap-3 px-3 py-2', a ? 'bg-brand-50 font-semibold text-brand-700' : 'hover:bg-slate-100')}
                >
                  <span className="text-slate-500">{i.icon}</span>
                  {t(i.label)}
                </NavLink>
              ))
            }
          </TopMenu>
        );
      })}
      <div className="ml-auto flex min-w-0 items-center gap-2">
        <span className="hidden truncate text-sm text-slate-400 xl:inline">{me.store.name}</span>
        {shiftBadge}
        <LangSwitch dark />
        <TopMenu
          align="right"
          label={
            <span className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-700 text-xs font-bold text-white">{me.user.fullName.trim().charAt(0).toUpperCase()}</span>
              <span className="hidden max-w-32 truncate xl:inline">{me.user.fullName}</span>
            </span>
          }
        >
          {() => (
            <>
              <div className="border-b border-slate-100 px-3 py-2">
                <div className="font-semibold">{me.user.fullName}</div>
                <div className="text-xs text-slate-500">{roleLabel(me.user.role)}</div>
                <div className="truncate text-xs text-slate-500">{me.store.name}</div>
              </div>
              <a role="menuitem" href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-slate-100">
                <LifeBuoy size={16} /> {t('Hỗ trợ')}
              </a>
              <button role="menuitem" onClick={logout} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-slate-100">
                <LogOut size={16} /> {t('Đăng xuất')}
              </button>
            </>
          )}
        </TopMenu>
      </div>
    </div>
  );

  return (
    <div className={cx('flex h-full', horizontal && 'lg:flex-col')}>
      {horizontal && topNav}
      {/* Điện thoại: menu trượt từ trái */}
      {drawer && (
        <div className="no-print fixed inset-0 z-40 lg:hidden" onClick={() => setDrawer(false)}>
          <div className="absolute inset-0 bg-black/50" />
          <aside className="theme-fixed menu-surface absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-slate-900 text-slate-200 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex h-14 items-center justify-between px-4 font-bold text-white">
              <span className="flex items-center gap-2">
                <img src="/favicon.svg" alt="" className="h-8 w-8" />HOLO Costume
              </span>
              <button className="rounded p-1 hover:bg-slate-800" onClick={() => setDrawer(false)} aria-label={t('Đóng menu')}>
                <X size={20} />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-2 pb-4">{navList(false)}</nav>
            <div className="border-t border-slate-800 p-3 text-xs">
              <div className="mb-2">
                <div className="font-semibold text-white">{me.user.fullName}</div>
                <div className="text-slate-400">{roleLabel(me.user.role)}</div>
              </div>
              <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 rounded px-2 py-1 text-slate-300 hover:bg-slate-800">
                <LifeBuoy size={16} /> {t('Hỗ trợ')}
              </a>
              <button onClick={logout} className="flex items-center gap-2 rounded px-2 py-1 text-slate-300 hover:bg-slate-800">
                <LogOut size={16} /> {t('Đăng xuất')}
              </button>
            </div>
          </aside>
        </div>
      )}
      <aside className={cx('theme-fixed menu-surface no-print hidden shrink-0 flex-col bg-slate-900 text-slate-200', !horizontal && 'lg:flex', pos ? 'w-16' : 'w-60')}>
        <div className="flex h-14 items-center gap-2 px-4 font-bold text-white">
          <img src="/favicon.svg" alt="" className="h-8 w-8" />
          {!pos && <span>HOLO Costume</span>}
        </div>
        <nav data-tour="nav-main" className="flex-1 overflow-y-auto px-2 pb-4">{navList(pos)}</nav>
        <div className="border-t border-slate-800 p-3 text-xs">
          {!pos && (
            <div className="mb-2">
              <div className="font-semibold text-white">{me.user.fullName}</div>
              <div className="text-slate-400">{roleLabel(me.user.role)}</div>
            </div>
          )}
          <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 rounded px-2 py-1 text-slate-300 hover:bg-slate-800" title={t('Hỗ trợ')}>
            <LifeBuoy size={16} />
            {!pos && t('Hỗ trợ')}
          </a>
          <button onClick={logout} className="flex items-center gap-2 rounded px-2 py-1 text-slate-300 hover:bg-slate-800" title={t('Đăng xuất')}>
            <LogOut size={16} />
            {!pos && t('Đăng xuất')}
          </button>
        </div>
      </aside>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {health.data?.clockWarning && (
          <div className="no-print flex items-center gap-2 bg-amber-500 px-4 py-2 text-sm font-semibold text-white">
            <AlertTriangle size={16} /> {t('Giờ máy tính đang sớm hơn giao dịch gần nhất ({time}). Hãy kiểm tra ngày giờ hệ thống.', { time: dt(health.data.clockWarning.maxTxnTime) })}
          </div>
        )}
        {/* Điện thoại: thanh trên cùng để mở menu */}
        <header className="no-print flex h-12 shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-2 lg:hidden">
          <button data-tour="nav-mobile-menu" className="rounded p-2 text-slate-700 hover:bg-slate-100" onClick={() => setDrawer(true)} aria-label={t('Mở menu')}>
            <Menu size={22} />
          </button>
          <div className="min-w-0 flex-1 truncate font-semibold">{me.store.name}</div>
          {shift.data ? (
            <span className="shrink-0 rounded bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">{t('Đang mở ca')}</span>
          ) : (
            <span className="shrink-0 rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">{t('Chưa mở ca')}</span>
          )}
          <LangSwitch />
        </header>
        {!pos && !horizontal && (
          <header className="no-print hidden h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-6 lg:flex">
            <div className="font-semibold">{me.store.name}</div>
            <div className="flex items-center gap-3 text-sm">
              {shift.data ? (
                <span className="rounded bg-emerald-100 px-2 py-1 font-semibold text-emerald-700">{t('Ca đang mở · {name}', { name: shift.data.cashierName })}</span>
              ) : (
                <button className="rounded bg-amber-100 px-2 py-1 font-semibold text-amber-800" onClick={() => nav('/shifts')}>
                  {t('Chưa mở ca')}
                </button>
              )}
              {can('rentals.create') && (
                <button data-tour="nav-new-rental" className="rounded-md bg-brand-600 px-3 py-1.5 font-semibold text-white hover:bg-brand-700" onClick={() => nav('/rentals/new')}>
                  {t('Tạo đơn thuê')} (F1)
                </button>
              )}
              <LangSwitch />
            </div>
          </header>
        )}
        <main className={cx('min-h-0 flex-1 overflow-y-auto', !pos && 'p-3 lg:p-6')}>
          {children}
          {!pos && <AppVersion />}
        </main>
        {!pos && (
          <nav className="no-print flex shrink-0 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
            {tabs.map((i) => (
              <NavLink
                key={i.to}
                to={i.to}
                end={i.to === '/'}
                className={({ isActive }) => cx('flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px]', isActive ? 'font-semibold text-brand-700' : 'text-slate-500')}
              >
                {i.icon}
                {t(i.label)}
              </NavLink>
            ))}
            <button className="flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] text-slate-500" onClick={() => setDrawer(true)}>
              <Menu size={20} />
              {t('Thêm')}
            </button>
          </nav>
        )}
      </div>
    </div>
  );
}

declare const __APP_VERSION__: string;

/** Tên + số phiên bản ở cuối mỗi trang (không in ra giấy). */
function AppVersion() {
  return (
    <div className="no-print mt-8 pb-1 text-center text-xs text-slate-400">
      HOLO Costume · {t('Phiên bản')} {__APP_VERSION__}
    </div>
  );
}
