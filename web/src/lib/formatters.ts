import { createElement } from 'react';
import type {
  AgencyId,
  AgencyMeta,
  GenerationId,
  GlossaryCategory,
  GroupId,
  GroupMeta,
  RelationshipCatalog,
  RelationshipType,
  VideoAvailability,
  VideoCategory,
} from '../types/idol';

export const ORDERED_AGENCY_IDS: readonly AgencyId[] = [
  'starship',
  'hybe',
  'sm',
  'jyp',
  'yg_premier',
];

export const ORDERED_GROUP_IDS: readonly GroupId[] = [
  'kiiikiii',
  'ive',
  'monsta_x',
  'illit',
  'seventeen',
  'bts',
  'txt',
  'enhypen',
  'newjeans',
  'boynextdoor',
  'tws',
  'shinee',
  'red_velvet',
  'nct_dream',
  'aespa',
  'riize',
  'hearts2hearts',
  'twice',
  'stray_kids',
  'itzy',
  'nmixx',
  'blackpink',
  'babymonster',
  'izone',
  'stayc',
  'idle',
  'zb1',
];

export const ANCHOR_GROUP_IDS: ReadonlySet<GroupId> = new Set<GroupId>([
  'kiiikiii',
  'ive',
  'illit',
  'seventeen',
  'shinee',
  'izone',
  'stayc',
]);

export const FLAGSHIP_GROUP_IDS: ReadonlySet<GroupId> = new Set<GroupId>([
  'kiiikiii',
  'illit',
]);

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

export const ORDERED_GENERATION_IDS: readonly GenerationId[] = [
  '5th',
  '4th',
  '3rd',
  '2nd',
];

export const GENERATION_META: Record<
  GenerationId,
  { id: GenerationId; labelKo: string; shortKo: string; yearsKo: string; color: string }
> = {
  '5th': {
    id: '5th',
    labelKo: '5세대 루키 · 신드롬',
    shortKo: '5세대',
    yearsKo: '2023–2026',
    color: '#EC4899',
  },
  '4th': {
    id: '4th',
    labelKo: '4세대 글로벌 · 콘셉트',
    shortKo: '4세대',
    yearsKo: '2018–2022',
    color: '#38BDF8',
  },
  '3rd': {
    id: '3rd',
    labelKo: '3세대 전성기 · 메가 IP',
    shortKo: '3세대',
    yearsKo: '2013–2017',
    color: '#F5C518',
  },
  '2nd': {
    id: '2nd',
    labelKo: '2세대 레전드 원형',
    shortKo: '2세대',
    yearsKo: '2008–2012',
    color: '#2DD4BF',
  },
};

export const GROUP_AGENCY_BY_ID: Record<GroupId, AgencyId> = {
  kiiikiii: 'starship',
  ive: 'starship',
  monsta_x: 'starship',
  illit: 'hybe',
  seventeen: 'hybe',
  bts: 'hybe',
  txt: 'hybe',
  enhypen: 'hybe',
  newjeans: 'hybe',
  boynextdoor: 'hybe',
  tws: 'hybe',
  shinee: 'sm',
  red_velvet: 'sm',
  nct_dream: 'sm',
  aespa: 'sm',
  riize: 'sm',
  hearts2hearts: 'sm',
  twice: 'jyp',
  stray_kids: 'jyp',
  itzy: 'jyp',
  nmixx: 'jyp',
  blackpink: 'yg_premier',
  babymonster: 'yg_premier',
  izone: 'yg_premier',
  stayc: 'yg_premier',
  idle: 'yg_premier',
  zb1: 'yg_premier',
};

export const AGENCY_META: Record<AgencyId, AgencyMeta> = {
  starship: {
    agency_id: 'starship',
    title_ko: 'STARSHIP 유니버스',
    short_title: 'STARSHIP',
    accent_color: '#F43F5E',
    group_ids: ['kiiikiii', 'ive', 'monsta_x'],
    meaning_ko: '아이브의 나르시시즘 서사부터 키키의 젠지 감성, 몬스타엑스의 강렬한 퍼포먼스까지 이어지는 스타쉽 계보입니다.',
    core_dna: '선명한 콘셉트 장악력과 예능형 자체 콘텐츠 호흡이 강점입니다.',
    signature_traits: ['5세대 키키 대표', '4세대 퀸 아이브', '자체 예능 장인', '직관적 킬링파트'],
  },
  hybe: {
    agency_id: 'hybe',
    title_ko: 'HYBE 레이블즈 유니버스',
    short_title: 'HYBE',
    accent_color: '#F5C518',
    group_ids: ['illit', 'seventeen', 'bts', 'txt', 'enhypen', 'newjeans', 'boynextdoor', 'tws'],
    meaning_ko: '방탄소년단·세븐틴에서 아일릿·투어스·보이넥스트도어까지 3~5세대를 관통하는 멀티 레이블 유니버스입니다.',
    core_dna: '고잉 세븐틴·달려라 방탄으로 정립된 자컨 문법과 글로벌 퍼포먼스 스케일이 공존합니다.',
    signature_traits: ['자컨 세계관 원형', '멀티 레이블 시너지', '5세대 아일릿 대표', '초대형 스타디움 라이브'],
  },
  sm: {
    agency_id: 'sm',
    title_ko: 'SM 엔터테인먼트 유니버스',
    short_title: 'SM',
    accent_color: '#F472B6',
    group_ids: ['shinee', 'red_velvet', 'nct_dream', 'aespa', 'riize', 'hearts2hearts'],
    meaning_ko: '샤이니 2세대 보컬·퍼포먼스 원형부터 레드벨벳·NCT DREAM·에스파·라이즈·하츠투하츠로 이어지는 SMP·네오 계보입니다.',
    core_dna: '탄탄한 라이브 아카펠라·화음과 독창적인 세계관 아트워크가 세대를 넘어 계승됩니다.',
    signature_traits: ['2세대 레전드 샤이니', '라이브 보컬 명가', 'SMP·쇠맛 세계관', '5세대 하츠투하츠'],
  },
  jyp: {
    agency_id: 'jyp',
    title_ko: 'JYP 엔터테인먼트 유니버스',
    short_title: 'JYP',
    accent_color: '#38BDF8',
    group_ids: ['twice', 'stray_kids', 'itzy', 'nmixx'],
    meaning_ko: '트와이스·스트레이 키즈·있지·엔믹스까지 팀워크와 무대 에너지·라이브 실력이 빛나는 JYP 대표 라인업입니다.',
    core_dna: '완벽한 퍼포먼스 칼군무와 믹스팝·자체 프로듀싱, 멤버 간 가족 같은 케미가 돋보입니다.',
    signature_traits: ['글로벌 투어 강자', '칼군무 퍼포먼스', '무반주 앵콜 라이브', '유쾌한 팀워크'],
  },
  yg_premier: {
    agency_id: 'yg_premier',
    title_ko: 'YG & 대표 레이블 유니버스',
    short_title: 'YG & 대표 레이블',
    accent_color: '#94A3B8',
    group_ids: ['blackpink', 'babymonster', 'izone', 'stayc', 'idle', 'zb1'],
    meaning_ko: '블랙핑크·베이비몬스터의 YG 라이브 아우라와 아이즈원·스테이씨·(여자)아이들·제로베이스원을 묶은 프리미엄 레이블 축입니다.',
    core_dna: '무대 장악력과 독보적 음색, 프로젝트·레이블 대표 서사가 한데 모입니다.',
    signature_traits: ['아이즈원 12인 계보', '스테이씨 하이업 정석', 'YG 핸드마이크 라이브', '5세대 ZB1·베몬'],
  },
};

export interface GroupFallbackInfo {
  groupId: GroupId;
  agencyId: AgencyId;
  generation: GenerationId;
  isAnchor: boolean;
  shortTitle: string;
  titleKo: string;
  titleEn: string;
  debutYear: string;
  yearsLabel: string;
  accentColor: string;
  fandomName: string;
}

export const GROUP_FALLBACK_META: Record<GroupId, GroupFallbackInfo> = {
  kiiikiii: {
    groupId: 'kiiikiii',
    agencyId: 'starship',
    generation: '5th',
    isAnchor: true,
    shortTitle: '키키',
    titleKo: '키키 (KiiiKiii)',
    titleEn: 'KiiiKiii',
    debutYear: '2025',
    yearsLabel: '2025–2026',
    accentColor: '#FF4D8D',
    fandomName: '티키 (TiiiKiii)',
  },
  ive: {
    groupId: 'ive',
    agencyId: 'starship',
    generation: '4th',
    isAnchor: true,
    shortTitle: '아이브',
    titleKo: '아이브 (IVE)',
    titleEn: 'IVE',
    debutYear: '2021',
    yearsLabel: '2021–2026',
    accentColor: '#E11D48',
    fandomName: '다이브 (DIVE)',
  },
  monsta_x: {
    groupId: 'monsta_x',
    agencyId: 'starship',
    generation: '3rd',
    isAnchor: false,
    shortTitle: '몬스타엑스',
    titleKo: '몬스타엑스 (MONSTA X)',
    titleEn: 'MONSTA X',
    debutYear: '2015',
    yearsLabel: '2015–2026',
    accentColor: '#EF4444',
    fandomName: '몬베베 (MONBEBE)',
  },
  illit: {
    groupId: 'illit',
    agencyId: 'hybe',
    generation: '5th',
    isAnchor: true,
    shortTitle: '아일릿',
    titleKo: '아일릿 (ILLIT)',
    titleEn: 'ILLIT',
    debutYear: '2024',
    yearsLabel: '2024–2026',
    accentColor: '#F472B6',
    fandomName: '글릿 (GLLIT)',
  },
  seventeen: {
    groupId: 'seventeen',
    agencyId: 'hybe',
    generation: '3rd',
    isAnchor: true,
    shortTitle: '세븐틴',
    titleKo: '세븐틴 (SEVENTEEN)',
    titleEn: 'SEVENTEEN',
    debutYear: '2015',
    yearsLabel: '2015–2026',
    accentColor: '#93C5FD',
    fandomName: '캐럿 (CARAT)',
  },
  bts: {
    groupId: 'bts',
    agencyId: 'hybe',
    generation: '3rd',
    isAnchor: false,
    shortTitle: '방탄소년단',
    titleKo: '방탄소년단 (BTS)',
    titleEn: 'BTS',
    debutYear: '2013',
    yearsLabel: '2013–2026',
    accentColor: '#E5C76B',
    fandomName: '아미 (ARMY)',
  },
  txt: {
    groupId: 'txt',
    agencyId: 'hybe',
    generation: '4th',
    isAnchor: false,
    shortTitle: 'TXT',
    titleKo: '투모로우바이투게더 (TXT)',
    titleEn: 'TOMORROW X TOGETHER',
    debutYear: '2019',
    yearsLabel: '2019–2026',
    accentColor: '#38BDF8',
    fandomName: '모아 (MOA)',
  },
  enhypen: {
    groupId: 'enhypen',
    agencyId: 'hybe',
    generation: '4th',
    isAnchor: false,
    shortTitle: '엔하이픈',
    titleKo: '엔하이픈 (ENHYPEN)',
    titleEn: 'ENHYPEN',
    debutYear: '2020',
    yearsLabel: '2020–2026',
    accentColor: '#FB7185',
    fandomName: '엔진 (ENGENE)',
  },
  newjeans: {
    groupId: 'newjeans',
    agencyId: 'hybe',
    generation: '4th',
    isAnchor: false,
    shortTitle: '뉴진스',
    titleKo: '뉴진스 (NewJeans)',
    titleEn: 'NewJeans',
    debutYear: '2022',
    yearsLabel: '2022–2026',
    accentColor: '#60A5FA',
    fandomName: '버니즈 (Bunnies)',
  },
  boynextdoor: {
    groupId: 'boynextdoor',
    agencyId: 'hybe',
    generation: '5th',
    isAnchor: false,
    shortTitle: '보이넥스트도어',
    titleKo: '보이넥스트도어 (BOYNEXTDOOR)',
    titleEn: 'BOYNEXTDOOR',
    debutYear: '2023',
    yearsLabel: '2023–2026',
    accentColor: '#34D399',
    fandomName: '원도어 (ONEDOOR)',
  },
  tws: {
    groupId: 'tws',
    agencyId: 'hybe',
    generation: '5th',
    isAnchor: false,
    shortTitle: '투어스',
    titleKo: '투어스 (TWS)',
    titleEn: 'TWS',
    debutYear: '2024',
    yearsLabel: '2024–2026',
    accentColor: '#22D3EE',
    fandomName: '42 (사이)',
  },
  shinee: {
    groupId: 'shinee',
    agencyId: 'sm',
    generation: '2nd',
    isAnchor: true,
    shortTitle: '샤이니',
    titleKo: '샤이니 (SHINee)',
    titleEn: 'SHINee',
    debutYear: '2008',
    yearsLabel: '2008–2026',
    accentColor: '#2DD4BF',
    fandomName: '샤이니월드 (SHINee WORLD)',
  },
  red_velvet: {
    groupId: 'red_velvet',
    agencyId: 'sm',
    generation: '3rd',
    isAnchor: false,
    shortTitle: '레드벨벳',
    titleKo: '레드벨벳 (Red Velvet)',
    titleEn: 'Red Velvet',
    debutYear: '2014',
    yearsLabel: '2014–2026',
    accentColor: '#FB923C',
    fandomName: '레베럽 (ReVeluv)',
  },
  nct_dream: {
    groupId: 'nct_dream',
    agencyId: 'sm',
    generation: '3rd',
    isAnchor: false,
    shortTitle: 'NCT DREAM',
    titleKo: '엔시티 드림 (NCT DREAM)',
    titleEn: 'NCT DREAM',
    debutYear: '2016',
    yearsLabel: '2016–2026',
    accentColor: '#84CC16',
    fandomName: '시즈니 (NCTzen)',
  },
  aespa: {
    groupId: 'aespa',
    agencyId: 'sm',
    generation: '4th',
    isAnchor: false,
    shortTitle: '에스파',
    titleKo: '에스파 (aespa)',
    titleEn: 'aespa',
    debutYear: '2020',
    yearsLabel: '2020–2026',
    accentColor: '#818CF8',
    fandomName: '마이 (MY)',
  },
  riize: {
    groupId: 'riize',
    agencyId: 'sm',
    generation: '5th',
    isAnchor: false,
    shortTitle: '라이즈',
    titleKo: '라이즈 (RIIZE)',
    titleEn: 'RIIZE',
    debutYear: '2023',
    yearsLabel: '2023–2026',
    accentColor: '#F59E0B',
    fandomName: '브리즈 (BRIIZE)',
  },
  hearts2hearts: {
    groupId: 'hearts2hearts',
    agencyId: 'sm',
    generation: '5th',
    isAnchor: false,
    shortTitle: '하츠투하츠',
    titleKo: '하츠투하츠 (Hearts2Hearts)',
    titleEn: 'Hearts2Hearts',
    debutYear: '2025',
    yearsLabel: '2025–2026',
    accentColor: '#F472B6',
    fandomName: '하츄 (S2U)',
  },
  twice: {
    groupId: 'twice',
    agencyId: 'jyp',
    generation: '3rd',
    isAnchor: false,
    shortTitle: '트와이스',
    titleKo: '트와이스 (TWICE)',
    titleEn: 'TWICE',
    debutYear: '2015',
    yearsLabel: '2015–2026',
    accentColor: '#FB7185',
    fandomName: '원스 (ONCE)',
  },
  stray_kids: {
    groupId: 'stray_kids',
    agencyId: 'jyp',
    generation: '4th',
    isAnchor: false,
    shortTitle: '스트레이 키즈',
    titleKo: '스트레이 키즈 (Stray Kids)',
    titleEn: 'Stray Kids',
    debutYear: '2018',
    yearsLabel: '2018–2026',
    accentColor: '#E50914',
    fandomName: '스테이 (STAY)',
  },
  itzy: {
    groupId: 'itzy',
    agencyId: 'jyp',
    generation: '4th',
    isAnchor: false,
    shortTitle: '있지',
    titleKo: '있지 (ITZY)',
    titleEn: 'ITZY',
    debutYear: '2019',
    yearsLabel: '2019–2026',
    accentColor: '#F43F5E',
    fandomName: '믿지 (MIDZY)',
  },
  nmixx: {
    groupId: 'nmixx',
    agencyId: 'jyp',
    generation: '4th',
    isAnchor: false,
    shortTitle: '엔믹스',
    titleKo: '엔믹스 (NMIXX)',
    titleEn: 'NMIXX',
    debutYear: '2022',
    yearsLabel: '2022–2026',
    accentColor: '#06B6D4',
    fandomName: '엔써 (NSWER)',
  },
  blackpink: {
    groupId: 'blackpink',
    agencyId: 'yg_premier',
    generation: '3rd',
    isAnchor: false,
    shortTitle: '블랙핑크',
    titleKo: '블랙핑크 (BLACKPINK)',
    titleEn: 'BLACKPINK',
    debutYear: '2016',
    yearsLabel: '2016–2026',
    accentColor: '#EC4899',
    fandomName: '블링크 (BLINK)',
  },
  babymonster: {
    groupId: 'babymonster',
    agencyId: 'yg_premier',
    generation: '5th',
    isAnchor: false,
    shortTitle: '베이비몬스터',
    titleKo: '베이비몬스터 (BABYMONSTER)',
    titleEn: 'BABYMONSTER',
    debutYear: '2024',
    yearsLabel: '2024–2026',
    accentColor: '#DC2626',
    fandomName: '몬스티즈 (MONSTIEZ)',
  },
  izone: {
    groupId: 'izone',
    agencyId: 'yg_premier',
    generation: '4th',
    isAnchor: true,
    shortTitle: '아이즈원',
    titleKo: '아이즈원 (IZ*ONE)',
    titleEn: 'IZ*ONE',
    debutYear: '2018',
    yearsLabel: '2018–2021',
    accentColor: '#F472B6',
    fandomName: '위즈원 (WIZ*ONE)',
  },
  stayc: {
    groupId: 'stayc',
    agencyId: 'yg_premier',
    generation: '4th',
    isAnchor: true,
    shortTitle: '스테이씨',
    titleKo: '스테이씨 (STAYC)',
    titleEn: 'STAYC',
    debutYear: '2020',
    yearsLabel: '2020–2026',
    accentColor: '#34D399',
    fandomName: '스윗 (SWITH)',
  },
  idle: {
    groupId: 'idle',
    agencyId: 'yg_premier',
    generation: '4th',
    isAnchor: false,
    shortTitle: '여자아이들',
    titleKo: '(여자)아이들 ((G)I-DLE)',
    titleEn: '(G)I-DLE',
    debutYear: '2018',
    yearsLabel: '2018–2026',
    accentColor: '#F43F5E',
    fandomName: '네버랜드 (NEVERLAND)',
  },
  zb1: {
    groupId: 'zb1',
    agencyId: 'yg_premier',
    generation: '5th',
    isAnchor: false,
    shortTitle: '제로베이스원',
    titleKo: '제로베이스원 (ZEROBASEONE)',
    titleEn: 'ZEROBASEONE',
    debutYear: '2023',
    yearsLabel: '2023–2026',
    accentColor: '#3B82F6',
    fandomName: '제로즈 (ZEROSE)',
  },
};

export const VIDEO_CATEGORY_META: Record<
  VideoCategory,
  { id: VideoCategory; labelKo: string; shortKo: string; color: string; softBg: string; descriptionKo: string }
> = {
  self_variety: {
    id: 'self_variety',
    labelKo: '자체 콘텐츠 · 자컨',
    shortKo: '자체 자컨',
    color: '#46D369',
    softBg: 'rgba(70, 211, 105, 0.16)',
    descriptionKo: '고잉 세븐틴, 1,2,3 IVE, 달방 등 멤버 관계성이 폭발하는 자체 예능 시리즈',
  },
  mv_concept: {
    id: 'mv_concept',
    labelKo: 'MV · 트레일러 · 세계관',
    shortKo: 'MV·세계관',
    color: '#E50914',
    softBg: 'rgba(229, 9, 20, 0.16)',
    descriptionKo: '타이틀곡 뮤직비디오와 컴백 트레일러·콘셉트 필름',
  },
  stage_perf: {
    id: 'stage_perf',
    labelKo: '레전드 무대 · 직캠 · 퍼포먼스',
    shortKo: '무대·퍼포',
    color: '#F5C518',
    softBg: 'rgba(245, 197, 24, 0.16)',
    descriptionKo: '스튜디오 춤, 연말 시상식, 안무 연습실과 대표 퍼포먼스 영상',
  },
  live_vocal: {
    id: 'live_vocal',
    labelKo: '라이브 보컬 · 킬링보이스 · 앵콜',
    shortKo: '라이브 보컬',
    color: '#38BDF8',
    softBg: 'rgba(56, 189, 248, 0.16)',
    descriptionKo: '킬링보이스, 잇츠라이브, 리무진서비스, 음방 1위 앵콜 라이브',
  },
  guest_variety: {
    id: 'guest_variety',
    labelKo: '예능 · 웹예능 출격',
    shortKo: '웹예능 출격',
    color: '#FB923C',
    softBg: 'rgba(251, 146, 60, 0.16)',
    descriptionKo: '출장 십오야, 핑계고, 차쥐뿔, 놀라운 토요일 등 외부 예능 명장면',
  },
  behind_live: {
    id: 'behind_live',
    labelKo: '라이브 · 비하인드 · 브이로그',
    shortKo: '비하인드',
    color: '#94A3B8',
    softBg: 'rgba(148, 163, 184, 0.16)',
    descriptionKo: '녹음실 비하인드, 연습 과정, 다큐멘터리와 일상 브이로그',
  },
  meme_viral: {
    id: 'meme_viral',
    labelKo: '팬덤 밈 · 레전드 모먼트',
    shortKo: '레전드 밈',
    color: '#F472B6',
    softBg: 'rgba(244, 114, 182, 0.16)',
    descriptionKo: '커뮤니티와 SNS를 휩쓴 팬덤 밈·어록·웃음 모먼트',
  },
  shorts_challenge: {
    id: 'shorts_challenge',
    labelKo: '쇼츠 · 챌린지',
    shortKo: '쇼츠·챌린지',
    color: '#2DD4BF',
    softBg: 'rgba(45, 212, 191, 0.16)',
    descriptionKo: '숏폼 댄스 챌린지, 타 그룹 합동 챌린지와 1분 미만 킬링 클립',
  },
};

export const AVAILABILITY_META: Record<
  VideoAvailability,
  { label: string; color: string; bg: string; border: string }
> = {
  official_full: {
    label: '공식 풀영상',
    color: '#46D369',
    bg: 'rgba(70, 211, 105, 0.14)',
    border: 'rgba(70, 211, 105, 0.34)',
  },
  official_live_archive: {
    label: '라이브 아카이브',
    color: '#38BDF8',
    bg: 'rgba(56, 189, 248, 0.14)',
    border: 'rgba(56, 189, 248, 0.34)',
  },
  official_performance: {
    label: '공식 퍼포먼스',
    color: '#F5C518',
    bg: 'rgba(245, 197, 24, 0.14)',
    border: 'rgba(245, 197, 24, 0.34)',
  },
  official_clip: {
    label: '공식 클립·쇼츠',
    color: '#2DD4BF',
    bg: 'rgba(45, 212, 191, 0.14)',
    border: 'rgba(45, 212, 191, 0.34)',
  },
};

export const GLOSSARY_CATEGORY_META: Record<
  GlossaryCategory,
  { id: GlossaryCategory; labelKo: string; shortKo: string; color: string; softBg: string }
> = {
  fandom_term: {
    id: 'fandom_term',
    labelKo: '팬덤 용어',
    shortKo: '팬덤 용어',
    color: '#60A5FA',
    softBg: 'rgba(96, 165, 250, 0.16)',
  },
  legend_meme: {
    id: 'legend_meme',
    labelKo: '전설의 밈',
    shortKo: '전설의 밈',
    color: '#F472B6',
    softBg: 'rgba(244, 114, 182, 0.16)',
  },
  member_quote: {
    id: 'member_quote',
    labelKo: '멤버 어록',
    shortKo: '멤버 어록',
    color: '#F5C518',
    softBg: 'rgba(245, 197, 24, 0.16)',
  },
  nickname_chemi: {
    id: 'nickname_chemi',
    labelKo: '별명 · 케미',
    shortKo: '별명·케미',
    color: '#46D369',
    softBg: 'rgba(70, 211, 105, 0.16)',
  },
  platform_culture: {
    id: 'platform_culture',
    labelKo: '소통 문화',
    shortKo: '소통 문화',
    color: '#E5C76B',
    softBg: 'rgba(229, 199, 107, 0.16)',
  },
};

export const RELATIONSHIP_TYPE_META: Record<
  RelationshipType,
  { labelKo: string; color: string; softBg: string }
> = {
  agency_sibling: {
    labelKo: '소속사 자매·형제',
    color: '#FB923C',
    softBg: 'rgba(251, 146, 60, 0.16)',
  },
  direct_lineage: {
    labelKo: '직계 계보',
    color: '#E50914',
    softBg: 'rgba(229, 9, 20, 0.16)',
  },
  gen_peer: {
    labelKo: '동시대 라이벌·동료',
    color: '#38BDF8',
    softBg: 'rgba(56, 189, 248, 0.16)',
  },
  variety_crossover: {
    labelKo: '예능·챌린지 교차',
    color: '#46D369',
    softBg: 'rgba(70, 211, 105, 0.16)',
  },
  concept_twin: {
    labelKo: '콘셉트·음악 결',
    color: '#38BDF8',
    softBg: 'rgba(56, 189, 248, 0.16)',
  },
  survival_alumni: {
    labelKo: '서바이벌 동문',
    color: '#F472B6',
    softBg: 'rgba(244, 114, 182, 0.16)',
  },
  producer_creative: {
    labelKo: '제작·자컨 문법',
    color: '#F5C518',
    softBg: 'rgba(245, 197, 24, 0.16)',
  },
  challenge_collab: {
    labelKo: '챌린지·합동 무대',
    color: '#2DD4BF',
    softBg: 'rgba(45, 212, 191, 0.16)',
  },
};

const PURPLE_HEX_GOLD = new Set(['A855F7', '8B5CF6', '9333EA', '7C3AED']);
const PURPLE_HEX_SILVER = new Set(['A78BFA', 'B9A4F5', 'A882F5', 'C4B5FD']);
const PURPLE_HEX_WARM = new Set(['B892E8', 'C084FC', 'D8B4FE']);

export function sanitizeAccentHex(hex: string): string {
  const raw = (hex || '').trim();
  if (!raw) return '#E5C76B';
  const clean = raw.replace(/^#/, '').toUpperCase();
  if (PURPLE_HEX_GOLD.has(clean)) return '#E5C76B';
  if (PURPLE_HEX_SILVER.has(clean)) return '#CBD5E1';
  if (PURPLE_HEX_WARM.has(clean)) return '#E8C56E';
  if (/^[0-9A-F]{6}$/.test(clean)) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (b >= r && r > g && b - g > 45 && r / Math.max(1, b) > 0.55) {
      return '#CBD5E1';
    }
  }
  return raw;
}

export function resolveAgencyMeta(
  agencyId: AgencyId,
  relationships?: RelationshipCatalog | null
): AgencyMeta {
  const base = AGENCY_META[agencyId];
  const fromCatalog = relationships?.agencies?.find((a) => a.agency_id === agencyId);
  if (!fromCatalog) return base;
  const rawAccent = fromCatalog.accent_color;
  const sanitized = sanitizeAccentHex(rawAccent);
  return {
    ...fromCatalog,
    accent_color:
      !rawAccent || sanitized !== rawAccent ? base.accent_color : rawAccent,
  };
}

export function resolveGroupAgencyId(
  groupId: GroupId,
  groups?: readonly GroupMeta[]
): AgencyId {
  const found = groups?.find((g) => g.group_id === groupId);
  if (found?.agency_id) return found.agency_id;
  return GROUP_AGENCY_BY_ID[groupId] ?? GROUP_FALLBACK_META[groupId]?.agencyId ?? 'starship';
}

export function getGroupIdsInAgency(
  agencyId: AgencyId,
  groups?: readonly GroupMeta[],
  relationships?: RelationshipCatalog | null
): GroupId[] {
  const fromRel = relationships?.agencies?.find((a) => a.agency_id === agencyId)?.group_ids;
  if (fromRel && fromRel.length > 0) return [...fromRel];
  const fromGroups = (groups ?? [])
    .filter((g) => resolveGroupAgencyId(g.group_id, groups) === agencyId)
    .map((g) => g.group_id);
  if (fromGroups.length > 0) return fromGroups;
  return [...AGENCY_META[agencyId].group_ids];
}

export function resolveGroupShortTitle(groupId: GroupId, groups?: readonly GroupMeta[]): string {
  const found = groups?.find((g) => g.group_id === groupId);
  if (found) return found.short_title;
  return GROUP_FALLBACK_META[groupId]?.shortTitle ?? groupId;
}

export function sanitizeRelationCopy(text: string): string {
  if (!text) return '';
  return text
    .replace(
      /5\uc138\ub300\s*\uac78\uadf8\ub8f9\s*\uc785\ub355\s*\uc591\ub300\s*\uc0b0\ub9e5/g,
      '5\uc138\ub300 \ub300\ud45c \ub77c\uc774\ubc8c \u00b7 \ub3d9\ub8cc'
    )
    .replace(/\uc785\ub355\s*\uc591\ub300\s*\uc0b0\ub9e5/g, '5\uc138\ub300 \ub300\ud45c \ub77c\uc774\ubc8c \u00b7 \ub3d9\ub8cc')
    .replace(
      /\uc790\uc5f0\uc2a4\ub7fd\uac8c\s*\uacc4\uc2b9\ub418\uc5b4\s*\uc785\ub355\s*\uc7a5\ubcbd\uc744\s*\ub0ae\ucdb0\uc90d\ub2c8\ub2e4/g,
      '\uc790\uc5f0\uc2a4\ub7fd\uac8c \uc774\uc5b4\uc9d1\ub2c8\ub2e4'
    )
    .replace(/\uc785\ub355\s*\uc7a5\ubcbd\uc744\s*\ub0ae\ucdb0\uc90d\ub2c8\ub2e4/g, '\uc790\uc5f0\uc2a4\ub7fd\uac8c \uc774\uc5b4\uc9d1\ub2c8\ub2e4')
    .replace(/\uc785\ub355\s*\uc7a5\ubcbd/g, '\uc9c4\uc785 \uc7a5\ubcbd')
    .replace(/\uc785\ub355\uc758\s*\ubb38\uc744\s*\ud65c\uc9dd\s*\uc5f0/g, '\uc2dc\ub300\ub97c \uc5f0')
    .replace(/\uc785\ub355\s*\ubb38\uc744\s*\uc5ec\ub294/g, '\ub9e4\ub825\uc744 \uc54c\ub9ac\ub294')
    .replace(/\uc785\ub355\uc758/g, '\uc2dc\ub300\uc758')
    .replace(/\uc785\ub355/g, '\ub9e4\ub825')
    .replace(/\uc785\ubb38/g, '\ub300\ud45c')
    .replace(/\uc815\uc8fc\ud589/g, '\uc2dc\ub9ac\uc988')
    .replace(/\ub9db\ubcf4\uae30/g, '\ub300\ud45c')
    .trim();
}

export function sanitizeArchivalCopy(text: string): string {
  if (!text) return '';
  return text
    .replace(/\uc8fc\uac04\s*\uc815\uc8fc\ud589\s*\ub8e8\ud2f4/g, '\uc8fc\uac04 \uc5d0\ud53c\uc18c\ub4dc')
    .replace(/\uc785\ub355\s*\ubb38\uc744\s*\uc5ec\ub294/g, '\ub9e4\ub825\uc744 \uc54c\ub9ac\ub294')
    .replace(/\uc785\ub355\s*\ubb38\uc744\s*\uc5f4\uc5b4\uc8fc\ub294/g, '\ub9e4\ub825\uc744 \uc54c\ub9ac\ub294')
    .replace(/\uc785\ub355\s*\uc7a5\ubcbd/g, '\uc9c4\uc785 \uc7a5\ubcbd')
    .replace(/\uc785\ub355\uc758\s*\ud575\uc2ec\s*\uad00\ubb38/g, '\ud575\uc2ec \uad00\ubb38')
    .replace(/\uc785\ub355\s*\uad00\ubb38/g, '\ud575\uc2ec \uad00\ubb38')
    .replace(/\uc785\ub355\s*\ud544\uc218/g, '\ub300\ud45c \ud544\uc218')
    .replace(/\uc785\ub355\s*\ucd94\ucc9c/g, '\ub300\ud45c \ucd94\ucc9c')
    .replace(/\uc785\ub355\s*\uc9c1\ud589/g, '\ub9e4\ub825 \uc9c1\ud589')
    .replace(/\uc785\ub355\s*\ud32c\ub364/g, '\ud32c\ub364')
    .replace(/\ub300\ud45c\s*\uc785\ub355/g, '\ub300\ud45c')
    .replace(/\uc785\ub355\s*\ubc08/g, '\ud32c\ub364 \ubc08')
    .replace(/\uc785\ub355\s*\ud3ec\uc778\ud2b8/g, '\ub9e4\ub825 \ud3ec\uc778\ud2b8')
    .replace(/\uc785\ub355\uc758/g, '\ub9e4\ub825\uc758')
    .replace(/\uc785\ub355/g, '\ub9e4\ub825')
    .replace(/\uc785\ubb38/g, '\ub300\ud45c')
    .replace(/\uc815\uc8fc\ud589/g, '\uc2dc\ub9ac\uc988')
    .replace(/\ub9db\ubcf4\uae30/g, '\ub300\ud45c')
    .trim();
}

export function resolveGroupTitle(groupId: GroupId, groups?: readonly GroupMeta[]): string {
  const found = groups?.find((g) => g.group_id === groupId);
  if (found) return found.title_ko;
  return GROUP_FALLBACK_META[groupId]?.titleKo ?? groupId;
}

export function resolveGroupGeneration(
  groupId: GroupId,
  groups?: readonly GroupMeta[]
): GenerationId {
  const found = groups?.find((g) => g.group_id === groupId);
  if (found?.generation) return found.generation;
  return GROUP_FALLBACK_META[groupId]?.generation ?? '4th';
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

export function formatTimestampTag(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function AvailabilityBadge({
  status,
  onMedia = false,
}: {
  status: VideoAvailability;
  onMedia?: boolean;
}) {
  const meta = AVAILABILITY_META[status] ?? AVAILABILITY_META.official_full;
  return createElement(
    'span',
    {
      className: `inline-flex items-center px-2 py-0.5 rounded-[4px] text-[11px] font-bold border whitespace-nowrap ${
        onMedia ? 'bg-[#141414]/90 backdrop-blur-md border-white/15' : ''
      }`,
      style: {
        color: meta.color,
        backgroundColor: onMedia ? 'rgba(20, 20, 20, 0.90)' : meta.bg,
        borderColor: onMedia ? 'rgba(255, 255, 255, 0.16)' : meta.border,
      },
    },
    meta.label
  );
}

export function GenerationBadge({
  generation,
  compact = false,
}: {
  generation: GenerationId;
  compact?: boolean;
}) {
  const meta = GENERATION_META[generation] ?? GENERATION_META['4th'];
  return createElement(
    'span',
    {
      className: `inline-flex items-center gap-1 rounded-[4px] border border-white/12 bg-[#1F1F1F] font-bold whitespace-nowrap tabular-nums ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      }`,
      style: { color: meta.color },
    },
    meta.shortKo
  );
}
