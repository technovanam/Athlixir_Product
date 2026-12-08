import {
  Home, Radio, TrendingUp, MessageCircle, Users, Bell, Settings, User as UserIcon,
} from 'lucide-react';

export interface NavItem {
  name: string;
  href: string;
  icon: typeof Home;
  disabled?: boolean;
  isActive?: (pathname: string, tab: string | null) => boolean;
}

const isSleeveRecord = (p: string) => p === '/sleeve' || /^\/sleeve\/(?!progress|assistant|coach)[^/]+/.test(p);

/** Bottom tab bar (phone) — the 4 main destinations + Profile. */
export const PRIMARY_NAV: NavItem[] = [
  { name: 'Home', href: '/dashboard', icon: Home },
  { name: 'Record', href: '/sleeve', icon: Radio, isActive: (p) => isSleeveRecord(p) },
  { name: 'Progress', href: '/sleeve/progress', icon: TrendingUp, isActive: (p) => p.startsWith('/sleeve/progress') },
  { name: 'Ask AI', href: '/sleeve/assistant', icon: MessageCircle, isActive: (p) => p.startsWith('/sleeve/assistant') },
];

export const PROFILE_NAV: NavItem = { name: 'Profile', href: '/identity', icon: UserIcon };

export const BOTTOM_TAB_NAV: NavItem[] = [...PRIMARY_NAV, PROFILE_NAV];

/** Drawer (phone menu). */
export const TRAINING_NAV: NavItem[] = [
  ...PRIMARY_NAV,
  { name: 'Coach', href: '/sleeve/coach', icon: Users, isActive: (p) => p.startsWith('/sleeve/coach') },
];

/** Kept for compatibility; no extra lab pages right now. */
export const LAB_NAV: NavItem[] = [];

export const SYSTEM_NAV: NavItem[] = [
  { name: 'Notifications', href: '/notifications', icon: Bell },
  { name: 'Settings', href: '/settings', icon: Settings },
];

/** Page titles for the phone header. */
export const PAGE_TITLES: Record<string, string> = {
  '/dashboard': 'Home',
  '/sleeve': 'Sleeve',
  '/sleeve/progress': 'Progress',
  '/sleeve/assistant': 'Ask AI',
  '/sleeve/coach': 'Coach',
  '/notifications': 'Notifications',
  '/settings': 'Settings',
  '/identity': 'Profile',
};
