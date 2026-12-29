import { ACTIVE_GROUP_IDS, type GroupId, type GroupRoomTab } from '../types/idol';

export type AppRoute =
  | { kind: 'hub' }
  | { kind: 'group'; groupId: GroupId; tab: GroupRoomTab }
  | { kind: 'member'; groupId: GroupId; memberId: string };

export const VALID_GROUP_IDS: readonly GroupId[] = ACTIVE_GROUP_IDS;
const VALID_GROUP_SET = new Set<string>(VALID_GROUP_IDS);

export const VALID_GROUP_TABS: readonly GroupRoomTab[] = [
  'feed',
  'eras',
  'stages',
  'fancams',
  'photos',
  'members',
  'archive',
];
const VALID_TAB_SET = new Set<string>(VALID_GROUP_TABS);

const LEGACY_TAB_MAP: Record<string, GroupRoomTab> = {
  home: 'feed',
  course: 'eras',
  network: 'members',
  glossary: 'archive',
  recommend: 'feed',
};

const GROUP_MEMBER_IDS: Record<GroupId, ReadonlySet<string>> = {
  kiiikiii: new Set(['jiyu', 'leesol', 'sui', 'haum', 'kya']),
  illit: new Set(['yunah', 'minju', 'moka', 'wonhee', 'iroha']),
  ive: new Set(['yujin', 'gaeul', 'rei', 'wonyoung', 'liz', 'leeseo']),
  izone: new Set([
    'izone_eunbi',
    'izone_sakura',
    'izone_hyewon',
    'izone_yena',
    'izone_chaeyeon',
    'izone_chaewon',
    'izone_minju',
    'izone_nako',
    'izone_hitomi',
    'izone_yuri',
    'izone_yujin',
    'izone_wonyoung',
  ]),
};

function normalizeTab(raw?: string): GroupRoomTab {
  if (!raw) return 'feed';
  const lower = raw.toLowerCase();
  if (VALID_TAB_SET.has(lower)) return lower as GroupRoomTab;
  if (lower in LEGACY_TAB_MAP) return LEGACY_TAB_MAP[lower];
  return 'feed';
}

export function isValidMemberForGroup(groupId: GroupId, memberId: string): boolean {
  return GROUP_MEMBER_IDS[groupId]?.has(memberId.toLowerCase()) ?? false;
}

export function parseHashRoute(hash: string): AppRoute {
  const cleaned = (hash || '').replace(/^#\/?/, '').trim();
  if (!cleaned) {
    return { kind: 'hub' };
  }

  const parts = cleaned
    .split('/')
    .filter(Boolean)
    .map((p) => {
      try {
        return decodeURIComponent(p);
      } catch {
        return p;
      }
    });

  if (parts.length === 0 || parts[0] === 'atlas') {
    return { kind: 'hub' };
  }

  let groupCandidate: string | undefined;
  let rest: string[] = [];

  if (parts[0] === 'group') {
    groupCandidate = parts[1]?.toLowerCase();
    rest = parts.slice(2);
  } else if (VALID_GROUP_SET.has(parts[0].toLowerCase())) {
    groupCandidate = parts[0].toLowerCase();
    rest = parts.slice(1);
  }

  if (!groupCandidate || !VALID_GROUP_SET.has(groupCandidate)) {
    return { kind: 'hub' };
  }

  const groupId = groupCandidate as GroupId;

  if (rest[0]?.toLowerCase() === 'member' && rest[1]) {
    const memberId = rest[1].toLowerCase();
    if (isValidMemberForGroup(groupId, memberId)) {
      return { kind: 'member', groupId, memberId };
    }
    return { kind: 'group', groupId, tab: 'members' };
  }

  return {
    kind: 'group',
    groupId,
    tab: normalizeTab(rest[0]),
  };
}

export function buildHashForRoute(route: AppRoute): string {
  if (route.kind === 'hub') {
    return '#/';
  }
  if (route.kind === 'member') {
    return `#/group/${route.groupId}/member/${route.memberId}`;
  }
  return route.tab === 'feed'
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
