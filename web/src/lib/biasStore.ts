import { useCallback, useEffect, useState } from 'react';
import type { GroupBundle, GroupId, GroupMeta } from '../types/idol';
import { GROUP_FALLBACK_META, ORDERED_GROUP_IDS } from './formatters';
import { isValidMemberForGroup, VALID_GROUP_IDS } from './router';
import {
  resolveActiveConceptSet,
  resolveConceptMemberPortraitPath,
} from './visualResolver';

export const BIAS_STORAGE_KEY = 'idolflix_pinned_biases_v1';
const BIAS_CHANGE_EVENT = 'idolflix:bias-change';

export interface PinnedBiasRecord {
  groupId: GroupId;
  memberId: string;
  pinnedAt: string;
}

export interface ResolvedPinnedBias {
  groupId: GroupId;
  memberId: string;
  pinnedAt: string;
  nameKo: string;
  nameEn: string;
  groupShortTitle: string;
  portraitPath: string;
  positionKo: string;
}

const VALID_GROUP_SET = new Set<string>(VALID_GROUP_IDS);

function isValidBiasRecord(item: unknown): item is PinnedBiasRecord {
  if (!item || typeof item !== 'object') return false;
  const rec = item as Partial<PinnedBiasRecord>;
  if (typeof rec.groupId !== 'string' || !VALID_GROUP_SET.has(rec.groupId)) {
    return false;
  }
  if (typeof rec.memberId !== 'string') return false;
  return isValidMemberForGroup(rec.groupId as GroupId, rec.memberId);
}

function normalizeRecords(raw: unknown[]): PinnedBiasRecord[] {
  const seen = new Set<string>();
  const out: PinnedBiasRecord[] = [];
  for (const item of raw) {
    if (!isValidBiasRecord(item)) continue;
    const gid = item.groupId;
    const mid = item.memberId.toLowerCase();
    const key = `${gid}:${mid}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      groupId: gid,
      memberId: mid,
      pinnedAt: typeof item.pinnedAt === 'string' && item.pinnedAt ? item.pinnedAt : new Date().toISOString(),
    });
  }
  return out;
}

export function readStoredBiases(): PinnedBiasRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(BIAS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return normalizeRecords(parsed);
  } catch {
    return [];
  }
}

function emitBiasChange(biases: PinnedBiasRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent<PinnedBiasRecord[]>(BIAS_CHANGE_EVENT, { detail: biases })
    );
  } catch {
    // Ignore in constrained environments
  }
}

export function writeStoredBiases(biases: PinnedBiasRecord[]): PinnedBiasRecord[] {
  const normalized = normalizeRecords(biases);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(BIAS_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore quota / private-mode storage errors
    }
    emitBiasChange(normalized);
  }
  return normalized;
}

export function isMemberBias(
  biases: readonly PinnedBiasRecord[],
  groupId: GroupId,
  memberId: string
): boolean {
  const mid = memberId.toLowerCase();
  return biases.some((b) => b.groupId === groupId && b.memberId === mid);
}

export function toggleStoredBias(groupId: GroupId, memberId: string): PinnedBiasRecord[] {
  const mid = memberId.toLowerCase();
  if (!VALID_GROUP_SET.has(groupId) || !isValidMemberForGroup(groupId, mid)) {
    return readStoredBiases();
  }
  const current = readStoredBiases();
  const exists = current.some((b) => b.groupId === groupId && b.memberId === mid);
  const next = exists
    ? current.filter((b) => !(b.groupId === groupId && b.memberId === mid))
    : [
        {
          groupId,
          memberId: mid,
          pinnedAt: new Date().toISOString(),
        },
        ...current,
      ];
  return writeStoredBiases(next);
}

export function clearStoredBias(groupId?: GroupId, memberId?: string): PinnedBiasRecord[] {
  if (!groupId) {
    return writeStoredBiases([]);
  }
  const current = readStoredBiases();
  const mid = memberId?.toLowerCase();
  const next = mid
    ? current.filter((b) => !(b.groupId === groupId && b.memberId === mid))
    : current.filter((b) => b.groupId !== groupId);
  return writeStoredBiases(next);
}

const FALLBACK_MEMBER_NAMES: Record<string, Record<string, { ko: string; en: string }>> = {
  kiiikiii: {
    jiyu: { ko: '지유', en: 'JIYU' },
    leesol: { ko: '이솔', en: 'LEESOL' },
    sui: { ko: '수이', en: 'SUI' },
    haum: { ko: '하음', en: 'HAUM' },
    kya: { ko: '키야', en: 'KYA' },
  },
  illit: {
    yunah: { ko: '윤아', en: 'YUNAH' },
    minju: { ko: '민주', en: 'MINJU' },
    moka: { ko: '모카', en: 'MOKA' },
    wonhee: { ko: '원희', en: 'WONHEE' },
    iroha: { ko: '이로하', en: 'IROHA' },
  },
  ive: {
    yujin: { ko: '안유진', en: 'AN YUJIN' },
    gaeul: { ko: '가을', en: 'GAEUL' },
    rei: { ko: '레이', en: 'REI' },
    wonyoung: { ko: '장원영', en: 'JANG WONYOUNG' },
    liz: { ko: '리즈', en: 'LIZ' },
    leeseo: { ko: '이서', en: 'LEESEO' },
  },
  izone: {
    izone_eunbi: { ko: '권은비', en: 'Kwon Eunbi' },
    izone_sakura: { ko: '미야와키 사쿠라', en: 'Miyawaki Sakura' },
    izone_hyewon: { ko: '강혜원', en: 'Kang Hyewon' },
    izone_yena: { ko: '최예나', en: 'Choi Yena' },
    izone_chaeyeon: { ko: '이채연', en: 'Lee Chaeyeon' },
    izone_chaewon: { ko: '김채원', en: 'Kim Chaewon' },
    izone_minju: { ko: '김민주', en: 'Kim Minju' },
    izone_nako: { ko: '야부키 나코', en: 'Yabuki Nako' },
    izone_hitomi: { ko: '혼다 히토미', en: 'Honda Hitomi' },
    izone_yuri: { ko: '조유리', en: 'Jo Yuri' },
    izone_yujin: { ko: '안유진', en: 'An Yujin' },
    izone_wonyoung: { ko: '장원영', en: 'Jang Wonyoung' },
  },
};

export function resolvePinnedBiases(
  biases: readonly PinnedBiasRecord[],
  groups: readonly GroupMeta[],
  loadedGroups?: Partial<Record<GroupId, GroupBundle>>
): ResolvedPinnedBias[] {
  const out: ResolvedPinnedBias[] = [];
  for (const bias of biases) {
    const groupMeta = groups.find((g) => g.group_id === bias.groupId);
    const bundle = loadedGroups?.[bias.groupId];
    const detailMember = bundle?.members.find((m) => m.member_id === bias.memberId);
    const metaMember = groupMeta?.members.find((m) => m.member_id === bias.memberId);
    const fallbackNames = FALLBACK_MEMBER_NAMES[bias.groupId]?.[bias.memberId];

    const nameKo = detailMember?.name_ko ?? metaMember?.name_ko ?? fallbackNames?.ko ?? bias.memberId;
    const nameEn = detailMember?.name_en ?? metaMember?.name_en ?? fallbackNames?.en ?? bias.memberId;
    const defaultConceptSet = resolveActiveConceptSet(bundle?.conceptSets);
    const conceptPortrait = resolveConceptMemberPortraitPath(
      bias.memberId,
      defaultConceptSet
    );
    const portraitPath =
      conceptPortrait ||
      detailMember?.portrait_path ||
      metaMember?.portrait_path ||
      `media/${bias.groupId}/members/${bias.memberId}/avatar.jpg`;
    const positionKo = detailMember?.position_ko ?? metaMember?.position_ko ?? '';
    const groupShortTitle =
      groupMeta?.short_title ?? GROUP_FALLBACK_META[bias.groupId]?.shortTitle ?? bias.groupId;

    out.push({
      groupId: bias.groupId,
      memberId: bias.memberId,
      pinnedAt: bias.pinnedAt,
      nameKo,
      nameEn,
      groupShortTitle,
      portraitPath,
      positionKo,
    });
  }

  return out.sort((a, b) => {
    const pDiff = b.pinnedAt.localeCompare(a.pinnedAt);
    if (pDiff !== 0) return pDiff;
    return (
      ORDERED_GROUP_IDS.indexOf(a.groupId) - ORDERED_GROUP_IDS.indexOf(b.groupId)
    );
  });
}

export function useBiasStore() {
  const [biases, setBiases] = useState<PinnedBiasRecord[]>(() => readStoredBiases());

  useEffect(() => {
    const handleCustom = (e: Event) => {
      const detail = (e as CustomEvent<PinnedBiasRecord[]>).detail;
      if (Array.isArray(detail)) {
        setBiases(normalizeRecords(detail));
      } else {
        setBiases(readStoredBiases());
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === BIAS_STORAGE_KEY) {
        setBiases(readStoredBiases());
      }
    };

    window.addEventListener(BIAS_CHANGE_EVENT, handleCustom);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(BIAS_CHANGE_EVENT, handleCustom);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const isBias = useCallback(
    (groupId: GroupId, memberId: string) => isMemberBias(biases, groupId, memberId),
    [biases]
  );

  const toggleBias = useCallback((groupId: GroupId, memberId: string) => {
    const next = toggleStoredBias(groupId, memberId);
    setBiases(next);
    return next;
  }, []);

  const clearBias = useCallback((groupId?: GroupId, memberId?: string) => {
    const next = clearStoredBias(groupId, memberId);
    setBiases(next);
    return next;
  }, []);

  return {
    biases,
    isBias,
    toggleBias,
    clearBias,
  };
}
