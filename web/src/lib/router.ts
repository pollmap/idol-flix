import type { GroupId, GroupRoomTab, HubTab } from '../types/idol';
import { ORDERED_GROUP_IDS } from './formatters';

export type AppRoute =
  | { kind: 'hub'; hubTab: HubTab }
  | { kind: 'group'; groupId: GroupId; tab: GroupRoomTab };

const VALID_GROUP_SET = new Set<string>(ORDERED_GROUP_IDS);
const VALID_GROUP_TABS = new Set<GroupRoomTab>([
  'home',
  'network',
  'course',
  'glossary',
  'recommend',
]);

export function parseHashRoute(hash: string): AppRoute {
  const cleaned = (hash || '').replace(/^#\/?/, '').trim();
  if (!cleaned) {
    return { kind: 'hub', hubTab: 'gate' };
  }

  const parts = cleaned.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
  if (parts[0] === 'atlas') {
    return { kind: 'hub', hubTab: 'atlas' };
  }

  if (parts[0] === 'group' && parts[1] && VALID_GROUP_SET.has(parts[1])) {
    const groupId = parts[1] as GroupId;
    const rawTab = (parts[2] ?? 'home') as GroupRoomTab;
    const tab: GroupRoomTab = VALID_GROUP_TABS.has(rawTab) ? rawTab : 'home';
    return { kind: 'group', groupId, tab };
  }

  return { kind: 'hub', hubTab: 'gate' };
}

export function buildHashForRoute(route: AppRoute): string {
  if (route.kind === 'hub') {
    return route.hubTab === 'atlas' ? '#/atlas' : '#/';
  }
  return route.tab === 'home'
    ? `#/group/${route.groupId}`
    : `#/group/${route.groupId}/${route.tab}`;
}

export function pushHashRoute(route: AppRoute): void {
  if (typeof window === 'undefined') return;
  const target = buildHashForRoute(route);
  if (window.location.hash !== target) {
    window.location.hash = target;
  }
}

const PINNED_GROUPS_KEY = 'idolflix_pinned_groups_v1';
const DEFAULT_PINNED_GROUPS: GroupId[] = ['kiiikiii', 'illit'];

export function loadPinnedGroups(): GroupId[] {
  try {
    const raw = window.localStorage.getItem(PINNED_GROUPS_KEY);
    if (!raw) return [...DEFAULT_PINNED_GROUPS];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_PINNED_GROUPS];
    const valid = parsed.filter(
      (id): id is GroupId => typeof id === 'string' && VALID_GROUP_SET.has(id)
    );
    return valid.length > 0 ? Array.from(new Set(valid)) : [...DEFAULT_PINNED_GROUPS];
  } catch {
    return [...DEFAULT_PINNED_GROUPS];
  }
}

export function savePinnedGroups(groupIds: GroupId[]): void {
  try {
    window.localStorage.setItem(PINNED_GROUPS_KEY, JSON.stringify(groupIds));
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}
