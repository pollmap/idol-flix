import {
  ACTIVE_GROUP_IDS,
  type FancamItem,
  type GalleryPhotoCategory,
  type GlossaryCategory,
  type GroupId,
  type GroupMeta,
  type PhotoShotScope,
  type PhotoType,
  type ProgramTag,
  type VideoCategory,
} from '../types/idol';

export const ORDERED_GALLERY_CATEGORIES: readonly GalleryPhotoCategory[] = [
  'official_concept',
  'editorial_press',
  'stage_fancam',
  'behind_daily',
  'album_goods',
];

export const GALLERY_CATEGORY_LABELS: Record<GalleryPhotoCategory, string> = {
  official_concept: '공식 컨셉',
  editorial_press: '화보 · 포토콜',
  stage_fancam: '무대 · 직캠 스틸',
  behind_daily: '비하인드 · 일상',
  album_goods: '앨범 · 응원봉',
};

export const ORDERED_REAL_PHOTO_TYPES: readonly Exclude<PhotoType, 'video_still'>[] = [
  'official_concept',
  'editorial_magazine',
  'event_press',
  'stage_photo',
  'album_goods',
];

export const PHOTO_TYPE_LABELS: Record<PhotoType, string> = {
  official_concept: '공식 컨셉',
  editorial_magazine: '화보 · 매거진',
  event_press: '행사 · 포토콜',
  stage_photo: '무대 실사',
  album_goods: '앨범 · 응원봉',
  video_still: '영상 스틸',
};

export const SHOT_SCOPE_LABELS: Record<PhotoShotScope, string> = {
  solo: '단독 컷',
  unit: '유닛',
  group: '단체',
};

export const ORDERED_GROUP_IDS: readonly GroupId[] = ACTIVE_GROUP_IDS;
export const FLAGSHIP_GROUP_IDS: ReadonlySet<GroupId> = new Set<GroupId>(['kiiikiii', 'illit']);

export const ORDERED_VIDEO_CATEGORIES: readonly VideoCategory[] = [
  'self_variety',
  'mv_concept',
  'stage_perf',
  'live_vocal',
  'guest_variety',
  'behind_live',
  'meme_viral',
  'shorts_challenge',
];

export const ORDERED_GLOSSARY_CATEGORIES: readonly GlossaryCategory[] = [
  'fandom_term',
  'legend_meme',
  'member_quote',
  'nickname_chemi',
  'platform_culture',
];

export interface GroupFallbackInfo {
  groupId: GroupId;
  agencyLabel: string;
  shortTitle: string;
  titleKo: string;
  titleEn: string;
  debutDate: string;
  yearsLabel: string;
  accentColor: string;
  fandomName: string;
  lightstickName: string;
}

export const GROUP_FALLBACK_META: Record<GroupId, GroupFallbackInfo> = {
  kiiikiii: {
    groupId: 'kiiikiii',
    agencyLabel: 'STARSHIP',
    shortTitle: '키키',
    titleKo: '키키 (KiiiKiii)',
    titleEn: 'KiiiKiii',
    debutDate: '2025-03-24',
    yearsLabel: '2025–2026',
    accentColor: '#F28B9E',
    fandomName: '티키 (TiiiKiii)',
    lightstickName: 'KiiiKiii 공식 응원봉',
  },
  illit: {
    groupId: 'illit',
    agencyLabel: 'BELIFT LAB',
    shortTitle: '아일릿',
    titleKo: '아일릿 (ILLIT)',
    titleEn: 'ILLIT',
    debutDate: '2024-03-25',
    yearsLabel: '2024–2026',
    accentColor: '#93C5FD',
    fandomName: '글릿 (GLLIT)',
    lightstickName: 'ILLIT 공식 응원봉',
  },
  ive: {
    groupId: 'ive',
    agencyLabel: 'STARSHIP',
    shortTitle: '아이브',
    titleKo: '아이브 (IVE)',
    titleEn: 'IVE',
    debutDate: '2021-12-01',
    yearsLabel: '2021–2026',
    accentColor: '#E5C76B',
    fandomName: '다이브 (DIVE)',
    lightstickName: '다이브봉',
  },
  izone: {
    groupId: 'izone',
    agencyLabel: 'OFF THE RECORD · SWING',
    shortTitle: '아이즈원',
    titleKo: '아이즈원 (IZ*ONE)',
    titleEn: 'IZ*ONE',
    debutDate: '2018-10-29',
    yearsLabel: '2018–2021',
    accentColor: '#F4A2C0',
    fandomName: '위즈원 (WIZ*ONE)',
    lightstickName: '위즈원봉',
  },
};

export const VIDEO_CATEGORY_META: Record<
  VideoCategory,
  { id: VideoCategory; labelKo: string; shortKo: string }
> = {
  self_variety: {
    id: 'self_variety',
    labelKo: '자체 예능',
    shortKo: '자체 예능',
  },
  mv_concept: {
    id: 'mv_concept',
    labelKo: 'MV · 티저',
    shortKo: 'MV · 티저',
  },
  stage_perf: {
    id: 'stage_perf',
    labelKo: '무대 · 퍼포먼스',
    shortKo: '무대 · 퍼포',
  },
  live_vocal: {
    id: 'live_vocal',
    labelKo: '라이브 · 보컬',
    shortKo: '라이브 보컬',
  },
  guest_variety: {
    id: 'guest_variety',
    labelKo: '예능 · 출연',
    shortKo: '예능 출연',
  },
  behind_live: {
    id: 'behind_live',
    labelKo: '비하인드 · 브이로그',
    shortKo: '비하인드',
  },
  meme_viral: {
    id: 'meme_viral',
    labelKo: '화제 모먼트',
    shortKo: '화제 모먼트',
  },
  shorts_challenge: {
    id: 'shorts_challenge',
    labelKo: '쇼츠 · 챌린지',
    shortKo: '쇼츠',
  },
};

export const GLOSSARY_CATEGORY_META: Record<
  GlossaryCategory,
  { id: GlossaryCategory; labelKo: string; shortKo: string }
> = {
  fandom_term: {
    id: 'fandom_term',
    labelKo: '팬덤 · 응원봉 · 세계관',
    shortKo: '팬덤 · 응원봉',
  },
  legend_meme: {
    id: 'legend_meme',
    labelKo: '화제 밈',
    shortKo: '화제 밈',
  },
  member_quote: {
    id: 'member_quote',
    labelKo: '멤버 어록',
    shortKo: '멤버 어록',
  },
  nickname_chemi: {
    id: 'nickname_chemi',
    labelKo: '별명 · 조합',
    shortKo: '별명 · 조합',
  },
  platform_culture: {
    id: 'platform_culture',
    labelKo: '소통 채널',
    shortKo: '소통 채널',
  },
};

/**
 * Deterministic ordered program_tag classifier matching SPEC.md §4.1.
 * Checks sub-show titles (e.g. 리무진서비스) BEFORE broad channel defaults (KBS Kpop -> 뮤직뱅크).
 */
export function classifyProgramTag(input: {
  title?: string | null;
  channelName?: string | null;
  isShort?: boolean;
  category?: VideoCategory | string | null;
  existingTag?: string | null;
}): ProgramTag {
  const existing = (input.existingTag ?? '').trim();
  const validTags = new Set<ProgramTag>([
    '리무진서비스',
    '딩고',
    '잇츠라이브',
    'STUDIO CHOOM',
    '자체 예능',
    '인기가요',
    '뮤직뱅크',
    '쇼! 음악중심',
    '엠카운트다운',
    '쇼츠',
    '예능 · 비하인드',
    '공식 채널',
  ]);
  if (existing && validTags.has(existing as ProgramTag)) {
    return existing as ProgramTag;
  }

  const title = (input.title ?? '').trim();
  const channel = (input.channelName ?? '').trim();

  if (/리무진서비스|leemujin/i.test(title)) {
    return '리무진서비스';
  }
  if (/킬링보이스|killing\s*voice|딩고|dingo/i.test(title) || /dingo/i.test(channel)) {
    return '딩고';
  }
  if (/it'?s\s*live|잇츠라이브/i.test(title) || /it'?s\s*live/i.test(channel)) {
    return '잇츠라이브';
  }
  if (/studio\s*choom|스튜디오\s*춤/i.test(title) || /studio\s*choom/i.test(channel)) {
    return 'STUDIO CHOOM';
  }
  if (
    /키키팡팡|kikipangpang|super\s*illit|슈퍼\s*아일릿|i'?ll\s*like\s*it|night\s*of\s*illit|1,2,3\s*ive|ive\s*on|ive\s*log|ive\s*off|enozi|에노지|아이즈원\s*츄|iz\*?one\s*chu|iz\*?one\s*arcade/i.test(
      title
    )
  ) {
    return '자체 예능';
  }
  if (/인기가요|inkigayo/i.test(title) || /sbs\s*kpop/i.test(channel)) {
    return '인기가요';
  }
  if (/뮤직뱅크|music\s*bank/i.test(title) || /kbs\s*kpop/i.test(channel)) {
    return '뮤직뱅크';
  }
  if (/음악중심|music\s*core|예능연구소/i.test(title) || /mbckpop/i.test(channel)) {
    return '쇼! 음악중심';
  }
  if (
    /엠카운트다운|m\s*countdown|mpd|입덕직캠/i.test(title) ||
    /^m2$/i.test(channel) ||
    /mnet\s*k-?pop/i.test(channel)
  ) {
    return '엠카운트다운';
  }
  if (input.isShort || input.category === 'shorts_challenge') {
    return '쇼츠';
  }
  if (
    input.category === 'guest_variety' ||
    input.category === 'behind_live' ||
    input.category === 'meme_viral'
  ) {
    return '예능 · 비하인드';
  }
  if (input.category === 'self_variety') {
    return '자체 예능';
  }
  return '공식 채널';
}

export function resolveGroupTitle(groupId: GroupId, groups?: readonly GroupMeta[]): string {
  const found = groups?.find((g) => g.group_id === groupId);
  if (found) return found.title_ko;
  return GROUP_FALLBACK_META[groupId]?.titleKo ?? groupId;
}

export function resolveGroupShortTitle(groupId: GroupId, groups?: readonly GroupMeta[]): string {
  const found = groups?.find((g) => g.group_id === groupId);
  if (found) return found.short_title;
  return GROUP_FALLBACK_META[groupId]?.shortTitle ?? groupId;
}

export function resolveMemberLabel(
  groupId: GroupId,
  memberRef: string,
  groups?: readonly GroupMeta[]
): string {
  const trimmed = memberRef.trim();
  if (!trimmed) return '';
  const group = groups?.find((g) => g.group_id === groupId);
  if (!group) return trimmed;
  const lower = trimmed.toLowerCase();
  const matched = group.members.find(
    (m) =>
      m.name_ko === trimmed ||
      m.member_id.toLowerCase() === lower ||
      m.name_en.toLowerCase() === lower
  );
  return matched ? matched.name_ko : trimmed;
}

export function resolveMemberLabels(
  groupId: GroupId,
  refs: readonly string[],
  groups?: readonly GroupMeta[]
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const ref of refs) {
    const label = resolveMemberLabel(groupId, ref, groups);
    if (label && !seen.has(label)) {
      seen.add(label);
      out.push(label);
    }
  }
  return out;
}

export function formatDurationKo(totalSec: number): string {
  if (!totalSec || totalSec <= 0) return '';
  if (totalSec < 60) return `${Math.round(totalSec)}초`;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.round(totalSec % 60);
  if (mins < 60) {
    return secs > 0 && mins < 10 ? `${mins}분 ${secs}초` : `${mins}분`;
  }
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}시간 ${rem}분` : `${hrs}시간`;
}

export function formatDurationClock(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec <= 0) return '';
  const total = Math.floor(totalSec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatTimestampTag(sec: number): string {
  return formatDurationClock(sec) || '0:00';
}

export function formatDateDot(dateStr?: string | null): string {
  if (!dateStr) return '';
  const clean = dateStr.trim().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    return clean.replace(/-/g, '.');
  }
  if (/^\d{4}-\d{2}$/.test(clean)) {
    return clean.replace(/-/g, '.');
  }
  return clean;
}

export function formatKstTimestamp(
  raw?: string | null,
  preferredKst?: string | null
): string {
  const kstTrim = (preferredKst ?? '').trim();
  if (kstTrim) {
    return /KST$/i.test(kstTrim) ? kstTrim : `${kstTrim} KST`;
  }
  const value = (raw ?? '').trim();
  if (!value) return '';
  if (/KST$/i.test(value)) return value;

  const parsedMs = Date.parse(value);
  if (Number.isFinite(parsedMs)) {
    const kstDate = new Date(parsedMs + 9 * 60 * 60 * 1000);
    const yyyy = kstDate.getUTCFullYear();
    const mm = String(kstDate.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(kstDate.getUTCDate()).padStart(2, '0');
    const hh = String(kstDate.getUTCHours()).padStart(2, '0');
    const min = String(kstDate.getUTCMinutes()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd} ${hh}:${min} KST`;
  }
  return value;
}

export function formatViewCountKo(count?: number | null): string {
  if (typeof count !== 'number' || !Number.isFinite(count) || count <= 0) {
    return '';
  }
  if (count >= 100_000_000) {
    return `${(count / 100_000_000).toFixed(1).replace(/\.0$/, '')}억회`;
  }
  if (count >= 100_000) {
    return `${Math.round(count / 10_000).toLocaleString()}만회`;
  }
  if (count >= 10_000) {
    return `${(count / 10_000).toFixed(1).replace(/\.0$/, '')}만회`;
  }
  return `${count.toLocaleString()}회`;
}

/**
 * Strips any legacy lecturing phrases while explicitly preserving M2's official format name.
 */
export function sanitizeEditorialCopy(text?: string | null): string {
  if (!text) return '';
  const TOKEN = '__M2_IPDEOK_FANCAM__';
  return text
    .replace(/\uC785\uB355\uC9C1\uCEA0/g, TOKEN)
    .replace(/\uC785\uB355\s*\uB9DB\uBCF4\uAE30/g, '')
    .replace(/\uC785\uB355\s*\uCF54\uC2A4/g, '')
    .replace(/\uC785\uB355\s*\uAC00\uC774\uB4DC/g, '')
    .replace(/\uC785\uB355\s*\uD3EC\uC778\uD2B8/g, '주요 포인트')
    .replace(/\uC785\uB355\s*1\uBC88\s*\uACE1/g, '대표곡')
    .replace(/\uC785\uB355\s*\uBB38\uC744?\s*\uC5EC\uB294/g, '매력을 보여주는')
    .replace(/\uC785\uB355\uC744\s*/g, '')
    .replace(/\uC785\uB355\uD574\s*/g, '')
    .replace(/\uC785\uB355/g, '팬덤')
    .replace(/\uC785\uBB38/g, '대표')
    .replace(/\uC815\uC8FC\uD589/g, '모아보기')
    .replace(/\uB9DB\uBCF4\uAE30/g, '')
    .replace(/\uAD8C\uC7A5\uD569\uB2C8\uB2E4|\uAD8C\uC7A5/g, '')
    .replace(new RegExp(TOKEN, 'g'), '\uC785\uB355\uC9C1\uCEA0')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Extracts a clean song title from a fancam item without breaking on internal
 * English apostrophes/contractions such as "It's Me", "You're Under Arrest",
 * "I'LL LIKE YOU", or "O' My!".
 */
export function resolveFancamSongTitle(
  fc: Pick<FancamItem, 'song_title' | 'title_ko'>
): string {
  const raw = (fc.song_title ?? '').trim();
  const title = (fc.title_ko ?? '').trim();

  if (title) {
    // Match single-quoted song spans where internal apostrophes followed by letters
    // (e.g., It's, You're, I'll, Don't) or "O' My!" do NOT prematurely terminate the match.
    const quotedMatch = title.match(
      /(?:^|[\s\-\[(])['‘]([^'‘’\n]+(?:['’](?:[a-zA-Z]{1,3}\b|\s*My!?)[^'‘’\n]*)*)['’](?=$|[\s\-\])|｜(])/
    );
    if (quotedMatch && quotedMatch[1]) {
      const extracted = quotedMatch[1]
        .replace(/’/g, "'")
        .replace(/\s{2,}/g, ' ')
        .trim();
      if (extracted) {
        const rawLower = raw.toLowerCase();
        const extLower = extracted.toLowerCase();
        const isTruncatedRaw =
          !raw ||
          raw.length <= 2 ||
          raw.startsWith('[') ||
          extLower.startsWith(`${rawLower}'`) ||
          (rawLower === 'my!' && extLower.includes("o' my"));
        if (isTruncatedRaw) {
          return extracted;
        }
      }
    }
  }

  return raw;
}

export function normalizeSortableDate(dateStr?: string | null): string {
  const clean = (dateStr ?? '').trim().replace(/\./g, '-');
  if (!clean) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(clean)) return clean.slice(0, 10);
  if (/^\d{4}-\d{2}/.test(clean)) return `${clean.slice(0, 7)}-00`;
  if (/^\d{4}/.test(clean)) return `${clean.slice(0, 4)}-00-00`;
  return clean;
}

/**
 * Deterministic date comparison where undated items always sink to the bottom
 * for both newest-first and oldest-first sorting.
 */
export function comparePublishedDate(
  aDate: string | null | undefined,
  bDate: string | null | undefined,
  direction: 'newest' | 'oldest' = 'newest'
): number {
  const aNorm = normalizeSortableDate(aDate);
  const bNorm = normalizeSortableDate(bDate);
  if (!aNorm && !bNorm) return 0;
  if (!aNorm) return 1;
  if (!bNorm) return -1;
  return direction === 'oldest'
    ? aNorm.localeCompare(bNorm)
    : bNorm.localeCompare(aNorm);
}

export function compareViewCountDesc(
  aViews: number | null | undefined,
  bViews: number | null | undefined
): number {
  const av = typeof aViews === 'number' && Number.isFinite(aViews) ? aViews : -1;
  const bv = typeof bViews === 'number' && Number.isFinite(bViews) ? bViews : -1;
  return bv - av;
}
