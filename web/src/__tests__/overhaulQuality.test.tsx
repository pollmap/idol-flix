import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  GroupBundle,
  GroupId,
  GroupMeta,
  HubIndex,
  HubVideoUnit,
  IdolVideo,
  RelationshipCatalog,
  VideoCategory,
} from '../types/idol';
import {
  ANCHOR_GROUP_IDS,
  AGENCY_META,
  FLAGSHIP_GROUP_IDS,
  GROUP_FALLBACK_META,
  ORDERED_AGENCY_IDS,
  ORDERED_GROUP_IDS,
  ORDERED_VIDEO_CATEGORIES,
  VIDEO_CATEGORY_META,
} from '../lib/formatters';
import { clearIdolCache, setGroupBundleForTest, setTier1ForTest } from '../lib/idolDataLoader';
import { computeTop10Ranking } from '../lib/top10Engine';
import { NetflixHeader } from '../components/NetflixHeader';
import { IdolFlixLogo } from '../components/BrandAssets';
import { AgencyHubStrip } from '../components/AgencyHubStrip';
import { Top10Rail } from '../components/Top10Rail';
import { VideoCard } from '../components/VideoCard';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, '../..');
const SRC_DIR = path.resolve(WEB_DIR, 'src');
const PUBLIC_DIR = path.resolve(WEB_DIR, 'public');

const BANNED_STRINGS = [
  '온톨로지',
  '지식 그래프',
  '노드',
  '엣지',
  'X축',
  '내 기록',
  '시청 기록',
  '봤어요',
  '시청 완료',
  '완료',
  '찜한 화',
  '안 본 화',
  '취향 추천',
  '1 / 5단계',
  '촬영지 지도',
  '미확보',
  '(예시)',
  '발표자 해석',
  '반론에 답한다',
  '5대 광역시',
  'TODO',
  // M3 UX & copy rules (zero meta-text / zero prescriptive lecturing)
  '읽는 법',
  '어디에 뭐가 있나요',
  '전용관 안내',
  '여기서 시작하세요',
  '입덕 맛보기',
  '처음 왔다면',
  '무작정 영상을',
  '정주행',
  '어느 그룹관으로 들어가 볼까요',
  '먼저 익히기',
  '누르면 해당 그룹',
  '관계도의 이름이나',
  '원할 때만 다른',
  '4단계 상세 로드맵',
  '4코스 맛보기',
  '입덕 1번 곡',
  '강조 = 이 영상 주역',
  '입문해보세요',
  '이걸 통해서',
  '시작해 보세요',
  '확인해 보세요',
  '추천받아 보세요',
  '감상해 보세요',
  '눌러보세요',
  '입문',
  '입덕',
  '권장',
];

const BANNED_PURPLE_HEXES = [
  '#A855F7',
  '#A78BFA',
  '#D8B4FE',
  '#B9A4F5',
  '#A882F5',
  '#C084FC',
  '#8B5CF6',
  '#1E1B24',
  '#22191E',
] as const;

function walkFiles(dir: string, exts?: readonly string[]): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      out.push(...walkFiles(full, exts));
    } else if (!exts || exts.some((ext) => entry.name.toLowerCase().endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

function emptyCategoryCounts(): Record<VideoCategory, number> {
  return {
    self_variety: 1,
    mv_concept: 1,
    stage_perf: 1,
    live_vocal: 1,
    guest_variety: 1,
    behind_live: 1,
    meme_viral: 1,
    shorts_challenge: 1,
  };
}

function makeMockGroupMeta(gid: GroupId): GroupMeta {
  const fb = GROUP_FALLBACK_META[gid];
  return {
    group_id: gid,
    agency_id: fb.agencyId,
    generation: fb.generation,
    is_anchor: ANCHOR_GROUP_IDS.has(gid),
    debut_date: `${fb.debutYear}-02-24`,
    years_label: fb.yearsLabel,
    title_ko: fb.titleKo,
    short_title: fb.shortTitle,
    title_en: fb.titleEn,
    fandom_name: fb.fandomName,
    lightstick_name: `${fb.shortTitle} 응원봉`,
    accent_color: fb.accentColor,
    logo_path: `brand/${gid}.png`,
    summary_ko: `${fb.titleKo} 입덕 아카이브 소개`,
    members: [
      {
        member_id: `${gid}-m1`,
        name_ko: `${fb.shortTitle} 리더`,
        name_en: 'Leader',
        birth_year: 2004,
        position_ko: '리더 · 보컬',
        emoji: '⭐',
        representative_color: fb.accentColor,
        nicknames: ['리더즈'],
        signature_hook_ko: '팀의 중심을 잡아주는 맏이',
      },
      {
        member_id: `${gid}-m2`,
        name_ko: `${fb.shortTitle} 막내`,
        name_en: 'Maknae',
        birth_year: 2007,
        position_ko: '메인댄서 · 막내',
        emoji: '🐰',
        representative_color: '#F5C518',
        nicknames: ['아기토끼'],
        signature_hook_ko: '입덕을 부르는 반전 매력',
      },
    ],
    platform_ecosystem: [
      {
        platform: 'youtube',
        channel_name: `${fb.titleEn} Official`,
        official_url: `https://www.youtube.com/@${gid}`,
        usage_guide_ko: '공식 MV와 자체 콘텐츠가 업로드됩니다.',
        is_paid_dm: false,
      },
    ],
    video_count: 8,
    era_count: 2,
    glossary_count: 4,
    roadmap_step_count: 4,
    self_variety_series_count: 1,
    category_counts: emptyCategoryCounts(),
  };
}

function makeMockHubUnit(gid: GroupId, idx: number, category: VideoCategory): HubVideoUnit {
  const fb = GROUP_FALLBACK_META[gid];
  const vid = `${gid.replace(/_/g, '').slice(0, 4).padEnd(4, 'k')}${String(idx).padStart(7, '0')}`.slice(0, 11);
  return {
    id: vid,
    video_id: vid,
    group_id: gid,
    agency_id: fb.agencyId,
    generation: fb.generation,
    era_id: `${gid}-era-1`,
    category,
    availability: category === 'shorts_challenge' ? 'official_clip' : 'official_full',
    title_ko: `${fb.shortTitle} ${VIDEO_CATEGORY_META[category].shortKo} 대표작 ${idx}`,
    summary_ko: `${fb.titleKo} 입덕을 위한 필수 추천 영상입니다.`,
    stanning_hook_ko: `${fb.shortTitle} 매력이 한눈에 보이는 대표 클립`,
    channel_name: `${fb.titleEn} Official`,
    published_at: `${fb.debutYear}-04-0${(idx % 8) + 1}`,
    duration_sec: category === 'shorts_challenge' ? 35 : 920,
    featured_members: [`${fb.shortTitle} 리더`, `${fb.shortTitle} 막내`],
    series_title_ko: category === 'self_variety' ? `${fb.shortTitle} 자컨` : null,
    thumbnail_url: `https://i.ytimg.com/vi/${vid}/maxresdefault.jpg`,
    hq_thumbnail_url: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
    is_recommended_entry: true,
  };
}

function installQualityFixture() {
  const groups = ORDERED_GROUP_IDS.map((gid) => makeMockGroupMeta(gid));
  const top10Pool = ORDERED_GROUP_IDS.flatMap((gid, gIdx) => [
    makeMockHubUnit(gid, gIdx * 2 + 1, gIdx % 2 === 0 ? 'self_variety' : 'stage_perf'),
    makeMockHubUnit(gid, gIdx * 2 + 2, 'shorts_challenge'),
  ]);

  const hub: HubIndex = {
    generated_at: '2026-12-29T00:00:00Z',
    categories: ORDERED_VIDEO_CATEGORIES.map((id) => ({
      id,
      label_ko: VIDEO_CATEGORY_META[id].labelKo,
      short_ko: VIDEO_CATEGORY_META[id].shortKo,
      color: VIDEO_CATEGORY_META[id].color,
      description_ko: VIDEO_CATEGORY_META[id].descriptionKo,
    })),
    hero_candidates: [
      makeMockHubUnit('kiiikiii', 901, 'mv_concept'),
      makeMockHubUnit('illit', 902, 'stage_perf'),
    ],
    top10_pool: top10Pool,
    themed_rails: [
      {
        rail_id: 'rail_shorts_challenges',
        title_ko: '유행 챌린지 · 입덕 쇼츠 모음',
        subtitle_ko: '키키·아일릿 5세대 챌린지 모아보기',
        category_filter: 'shorts_challenge',
        items: top10Pool.filter((u) => u.category === 'shorts_challenge').slice(0, 10),
      },
    ],
    random_pool: top10Pool.slice(0, 20),
    atlas_overview: {
      generation_year_matrix: [],
      group_dna_profiles: [],
      contact_sheet: ORDERED_GROUP_IDS.map((gid, i) => makeMockHubUnit(gid, 500 + i, 'mv_concept')),
    },
  };

  const relationships: RelationshipCatalog = {
    generated_at: '2026-12-29T00:00:00Z',
    agencies: ORDERED_AGENCY_IDS.map((id) => AGENCY_META[id]),
    relationships: [],
  };

  setTier1ForTest(groups, hub, relationships);

  const kiiiVideo: IdolVideo = {
    ...makeMockHubUnit('kiiikiii', 1, 'self_variety'),
    channel_id: 'UCkiiikiii001',
    tags: ['키키', '자컨'],
  };
  const kiiiBundle: GroupBundle = {
    group_id: 'kiiikiii',
    meta: groups.find((g) => g.group_id === 'kiiikiii'),
    catalog: {
      group_id: 'kiiikiii',
      videos: [kiiiVideo],
      self_variety_series: [],
    },
    eras: [
      {
        era_id: 'kiiikiii-era-1',
        group_id: 'kiiikiii',
        title_ko: 'UNCUT GEM',
        title_track: 'I DO ME',
        release_date: '2025-03-24',
        era_type: 'debut',
        concept_summary_ko: '키키의 자유분방한 젠지 감성 데뷔 앨범',
        highlight_note_ko: '청량한 보컬과 독창적인 5인 5색 캐릭터',
        key_video_ids: [kiiiVideo.video_id],
      },
    ],
    roadmap: {
      group_id: 'kiiikiii',
      steps: [],
      chemistry_pairs: [],
    },
    glossary: [],
  };
  setGroupBundleForTest('kiiikiii', kiiiBundle);

  return { groups, hub, relationships, loadedGroups: { kiiikiii: kiiiBundle } };
}

afterEach(() => {
  cleanup();
  clearIdolCache();
});

describe('IDOLFLIX Overhaul Quality & Anti-Regression Guards (5 Agencies / 27 Groups)', () => {
  it('contains zero banned dev jargon, zero rescene/리센느, and zero mqdefault.jpg across source & manifest', () => {
    const filesToCheck = [
      ...walkFiles(SRC_DIR, ['.ts', '.tsx']),
      path.join(WEB_DIR, 'index.html'),
      path.join(PUBLIC_DIR, 'manifest.webmanifest'),
    ];

    for (const filePath of filesToCheck) {
      const content = fs.readFileSync(filePath, 'utf-8');
      for (const term of BANNED_STRINGS) {
        expect(content, `Forbidden term '${term}' found in ${filePath}`).not.toContain(term);
      }
      expect(content.toLowerCase(), `Banned group 'rescene' found in ${filePath}`).not.toContain('rescene');
      expect(content, `Banned group '리센느' found in ${filePath}`).not.toContain('리센느');
      expect(content, `Banned mqdefault.jpg URL found in ${filePath}`).not.toMatch(/\/mqdefault\.jpg/);
    }
  });

  it('contains zero purple hex tints and zero emoji member avatar fallbacks in components, formatters, and CSS', () => {
    const styleAndComponentFiles = [
      ...walkFiles(path.join(SRC_DIR, 'components'), ['.ts', '.tsx']),
      path.join(SRC_DIR, 'lib', 'formatters.ts'),
      path.join(SRC_DIR, 'index.css'),
    ];
    for (const filePath of styleAndComponentFiles) {
      const content = fs.readFileSync(filePath, 'utf-8');
      const upper = content.toUpperCase();
      for (const hex of BANNED_PURPLE_HEXES) {
        expect(upper, `Forbidden purple hex '${hex}' found in ${filePath}`).not.toContain(hex);
      }
    }

    const componentFiles = walkFiles(path.join(SRC_DIR, 'components'), ['.ts', '.tsx']);
    for (const filePath of componentFiles) {
      const content = fs.readFileSync(filePath, 'utf-8');
      expect(content, `Emoji member fallback '.emoji' forbidden in ${filePath}`).not.toMatch(
        /\.emoji\b/
      );
    }
  });

  it('contains zero .slice(0, 3) member truncation or 외 N명/+N명 patterns in components', () => {
    const componentFiles = walkFiles(path.join(SRC_DIR, 'components'), ['.ts', '.tsx']);
    expect(componentFiles.length).toBeGreaterThan(10);
    for (const filePath of componentFiles) {
      const content = fs.readFileSync(filePath, 'utf-8');
      expect(content, `.slice(0, 3) forbidden in ${filePath}`).not.toContain('.slice(0, 3)');
      expect(content, `외 N명 truncation forbidden in ${filePath}`).not.toMatch(/외\s*\d+\s*명/);
      expect(content, `+N명 truncation forbidden in ${filePath}`).not.toMatch(/\+\s*\d+\s*명/);
    }
  });

  it('contains zero .svg files in web/public (and web/dist if built) and checks raster PNG brand assets when generated', () => {
    const svgInPublic = walkFiles(PUBLIC_DIR, ['.svg']);
    expect(svgInPublic).toEqual([]);

    const distDir = path.join(WEB_DIR, 'dist');
    if (fs.existsSync(distDir)) {
      expect(walkFiles(distDir, ['.svg'])).toEqual([]);
    }

    // Once M3 brand assets exist, verify all 27 logos + composite lockup + PWA icons exist
    const compositeLogoPath = path.join(PUBLIC_DIR, 'brand', 'idolflix-logo.png');
    if (fs.existsSync(compositeLogoPath)) {
      const requiredAssets = [
        'favicon.ico',
        'og-image.png',
        'manifest.webmanifest',
        'brand/idolflix-logo.png',
        ...ORDERED_GROUP_IDS.map((id) => `brand/${id}.png`),
        'icons/favicon-16.png',
        'icons/favicon-32.png',
        'icons/apple-touch-icon-180.png',
        'icons/icon-192.png',
        'icons/icon-512.png',
      ];
      for (const rel of requiredAssets) {
        const full = path.join(PUBLIC_DIR, rel);
        expect(fs.existsSync(full), `Missing asset: ${full}`).toBe(true);
      }
    }
  });

  it('renders 5 agencies, all 27 groups, flagship/anchor badges, and balanced TOP 10 with daily/all_time toggle', () => {
    const { groups, hub, relationships, loadedGroups } = installQualityFixture();

    const { container: headerContainer } = render(
      <NetflixHeader
        activeTab="home"
        onTabChange={vi.fn()}
        searchQuery=""
        onOpenSearch={vi.fn()}
        onShufflePick={vi.fn()}
        urlMode="https"
        onOpenYouTubeGuide={vi.fn()}
      />
    );
    const logoImg = headerContainer.querySelector('img[alt*="로고"]') as HTMLImageElement | null;
    expect(logoImg?.getAttribute('src')).toContain('brand/idolflix-logo.png');
    const w = Number(logoImg?.getAttribute('width'));
    const h = Number(logoImg?.getAttribute('height'));
    expect(h).toBeGreaterThan(0);
    expect(w / h).toBeCloseTo(840 / 200, 1);

    const { container: scaledLogo } = render(<IdolFlixLogo height={50} />);
    const scaledImg = scaledLogo.querySelector('img') as HTMLImageElement;
    expect(Number(scaledImg.getAttribute('width'))).toBe(210);

    render(
      <AgencyHubStrip
        groups={groups}
        activeGroup="all"
        activeAgency="all"
        relationships={relationships}
        onSelectGroup={vi.fn()}
        onSelectAgency={vi.fn()}
      />
    );
    const hubEl = screen.getByTestId('agency-hub-strip');
    expect(hubEl.querySelectorAll('img').length).toBe(27);
    expect(screen.getByTestId('anchor-badge-kiiikiii').textContent).toContain('★ 최애');
    expect(screen.getByTestId('anchor-badge-illit').textContent).toContain('★ 최애');
    for (const anchorId of ['ive', 'seventeen', 'shinee', 'izone', 'stayc'] as const) {
      expect(screen.getByTestId(`anchor-badge-${anchorId}`).textContent).toContain('★ 대표');
    }
    for (const agencyId of ORDERED_AGENCY_IDS) {
      expect(screen.getByTestId(`agency-pill-${agencyId}`)).toBeTruthy();
    }

    // Verify Top10Engine round-robin balance (max 2 per group in 'all' scope)
    const rankedDaily = computeTop10Ranking({
      hub,
      loadedGroups,
      groups,
      relationships,
      mode: 'daily',
      scope: { kind: 'all' },
      dateSeed: '2026-12-29',
    });
    expect(rankedDaily).toHaveLength(10);
    const countsByGroup = new Map<GroupId, number>();
    for (const entry of rankedDaily) {
      countsByGroup.set(entry.unit.group_id, (countsByGroup.get(entry.unit.group_id) ?? 0) + 1);
    }
    for (const count of countsByGroup.values()) {
      expect(count).toBeLessThanOrEqual(2);
    }

    render(
      <Top10Rail
        title="아이돌플릭스 TOP 10"
        hub={hub}
        relationships={relationships}
        loadedGroups={loadedGroups}
        groups={groups}
        urlMode="https"
        onOpenDetail={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );
    const top10El = screen.getByTestId('top10-rail');
    expect(top10El.querySelectorAll('[data-testid^="top10-item-"]')).toHaveLength(10);
    for (let i = 1; i <= 10; i += 1) {
      expect(screen.getByTestId(`top10-item-${i}`).querySelectorAll('img').length).toBeLessThanOrEqual(1);
    }

    fireEvent.click(screen.getByTestId('top10-mode-all_time'));
    expect(screen.getByTestId('top10-mode-all_time').getAttribute('aria-pressed')).toBe('true');

    // Verify shorts_challenge badge renders cleanly without undefined/null text
    const shortsUnit = top10PoolItemForTest(hub);
    const { container: cardContainer } = render(
      <VideoCard
        item={shortsUnit}
        groups={groups}
        urlMode="https"
        variant="grid"
        onOpenDetail={vi.fn()}
      />
    );
    expect(cardContainer.textContent).toContain('쇼츠 · 챌린지');
    expect(cardContainer.textContent).not.toContain('undefined');
    expect(cardContainer.textContent).not.toContain('null');
    expect(FLAGSHIP_GROUP_IDS.has('kiiikiii')).toBe(true);
    expect(FLAGSHIP_GROUP_IDS.has('illit')).toBe(true);
  });
});

function top10PoolItemForTest(hub: HubIndex): HubVideoUnit {
  return hub.themed_rails[0].items[0];
}
