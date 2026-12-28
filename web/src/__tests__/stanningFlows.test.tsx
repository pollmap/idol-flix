import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  ArchiveVideoItem,
  GlossaryEntry,
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  HubIndex,
  HubVideoUnit,
  IdolVideo,
  MemberProfile,
  RelationshipCatalog,
  SearchIndexEntry,
  VideoCategory,
} from '../types/idol';
import {
  ANCHOR_GROUP_IDS,
  AGENCY_META,
  GROUP_FALLBACK_META,
  ORDERED_AGENCY_IDS,
  ORDERED_GROUP_IDS,
  ORDERED_VIDEO_CATEGORIES,
  VIDEO_CATEGORY_META,
} from '../lib/formatters';
import {
  clearIdolCache,
  setGlossaryIndexForTest,
  setGroupArchiveForTest,
  setGroupBundleForTest,
  setSearchIndexForTest,
  setTier1ForTest,
} from '../lib/idolDataLoader';
import App from '../App';
import { OnboardingCourseView } from '../components/OnboardingCourseView';
import { TimelineBrowseView } from '../components/TimelineBrowseView';
import { GlossaryBrowseView } from '../components/GlossaryBrowseView';
import { InstantRandomView } from '../components/InstantRandomView';
import { DetailModal, type DetailTarget } from '../components/DetailModal';
import { SearchModal } from '../components/SearchModal';

const SEVENTEEN_NAMES = [
  '에스쿱스',
  '정한',
  '조슈아',
  '준',
  '호시',
  '원우',
  '우지',
  '디에잇',
  '민규',
  '도겸',
  '승관',
  '버논',
  '디노',
];

const KIIIKIII_NAMES = ['지유', '이솔', '수이', '하음', '키야'];
const ILLIT_NAMES = ['윤아', '민주', '모카', '원희', '이로하'];

function buildMemberProfiles(gid: GroupId): MemberProfile[] {
  const names =
    gid === 'seventeen'
      ? SEVENTEEN_NAMES
      : gid === 'kiiikiii'
        ? KIIIKIII_NAMES
        : gid === 'illit'
          ? ILLIT_NAMES
          : [`${GROUP_FALLBACK_META[gid].shortTitle} 멤버1`, `${GROUP_FALLBACK_META[gid].shortTitle} 멤버2`];

  return names.map((name, idx) => ({
    member_id: `${gid}-m-${idx + 1}`,
    name_ko: name,
    name_en: `Member${idx + 1}`,
    birth_year: 2000 + (idx % 7),
    position_ko: idx === 0 ? '리더 · 보컬' : '보컬 · 퍼포먼스',
    emoji: idx === 0 ? '👑' : '✨',
    representative_color: GROUP_FALLBACK_META[gid].accentColor,
    nicknames: [`${name}짱`],
    signature_hook_ko: `${name}만의 매력 포인트`,
  }));
}

function makeVideoId(prefix: string, num: number): string {
  return `${prefix.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).padEnd(4, 'v')}${String(num).padStart(7, '0')}`.slice(
    0,
    11
  );
}

function buildCuratedVideo(
  gid: GroupId,
  idx: number,
  category: VideoCategory,
  overrides: Partial<IdolVideo> = {}
): IdolVideo {
  const fb = GROUP_FALLBACK_META[gid];
  const vid = overrides.video_id ?? makeVideoId(gid, idx);
  const members =
    gid === 'kiiikiii'
      ? [KIIIKIII_NAMES[idx % KIIIKIII_NAMES.length]]
      : gid === 'illit'
        ? [ILLIT_NAMES[idx % ILLIT_NAMES.length]]
        : gid === 'seventeen'
          ? [SEVENTEEN_NAMES[idx % SEVENTEEN_NAMES.length]]
          : [`${fb.shortTitle} 멤버1`];

  return {
    video_id: vid,
    group_id: gid,
    era_id: overrides.era_id ?? `${gid}-era-1`,
    category,
    availability: category === 'shorts_challenge' ? 'official_clip' : 'official_full',
    title_ko: overrides.title_ko ?? `${fb.shortTitle} 큐레이션 영상 #${idx}`,
    channel_id: `UC${gid}official`,
    channel_name: `${fb.titleEn} Official`,
    published_at: overrides.published_at ?? `${fb.debutYear}-05-${String((idx % 20) + 10)}`,
    duration_sec: category === 'shorts_challenge' ? 32 : 780,
    series_id: overrides.series_id ?? null,
    series_title_ko: overrides.series_title_ko ?? null,
    episode_index: overrides.episode_index ?? null,
    featured_members: overrides.featured_members ?? members,
    tags: overrides.tags ?? [fb.shortTitle, VIDEO_CATEGORY_META[category].shortKo],
    summary_ko: overrides.summary_ko ?? `${fb.titleKo} 입덕 추천 영상입니다.`,
    stanning_hook_ko: overrides.stanning_hook_ko ?? `${fb.shortTitle} 핵심 입덕 모먼트`,
    thumbnail_url: `https://i.ytimg.com/vi/${vid}/maxresdefault.jpg`,
    hq_thumbnail_url: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
    is_recommended_entry: true,
  };
}

function buildTestUniverse() {
  const groups: GroupMeta[] = ORDERED_GROUP_IDS.map((gid) => {
    const fb = GROUP_FALLBACK_META[gid];
    const members = buildMemberProfiles(gid);
    return {
      group_id: gid,
      agency_id: fb.agencyId,
      generation: fb.generation,
      is_anchor: ANCHOR_GROUP_IDS.has(gid),
      debut_date: `${fb.debutYear}-03-24`,
      years_label: fb.yearsLabel,
      title_ko: fb.titleKo,
      short_title: fb.shortTitle,
      title_en: fb.titleEn,
      fandom_name: fb.fandomName,
      lightstick_name: `${fb.shortTitle} 응원봉`,
      accent_color: fb.accentColor,
      logo_path: `brand/${gid}.png`,
      summary_ko: `${fb.titleKo} 소개입니다.`,
      members,
      platform_ecosystem: [
        {
          platform: 'youtube',
          channel_name: `${fb.titleEn} Official`,
          official_url: `https://www.youtube.com/@${gid}`,
          usage_guide_ko: '공식 MV, 자체 예능, 비하인드가 공개됩니다.',
          is_paid_dm: false,
        },
        {
          platform: 'bubble',
          channel_name: `${fb.shortTitle} 버블`,
          official_url: 'https://www.dearu.co/',
          usage_guide_ko:
            '유료 1:1 메시지 서비스. 구독 전에는 무료 커뮤니티를 먼저 즐기는 것을 권장.',
          is_paid_dm: true,
        },
      ],
      video_count: 10,
      archive_video_count: gid === 'kiiikiii' ? 125 : 20,
      era_count: 2,
      glossary_count: 5,
      roadmap_step_count: 4,
      self_variety_series_count: 1,
      category_counts: {
        self_variety: 2,
        mv_concept: 2,
        stage_perf: 2,
        live_vocal: 1,
        guest_variety: 1,
        behind_live: 1,
        meme_viral: 1,
        shorts_challenge: 2,
      },
    };
  });

  const searchIndex: SearchIndexEntry[] = [];
  const glossaryIndex: GlossaryEntry[] = [];
  const hubPool: HubVideoUnit[] = [];
  const bundles: Partial<Record<GroupId, GroupBundle>> = {};
  const archives: Partial<Record<GroupId, GroupArchive>> = {};

  for (const g of groups) {
    const gid = g.group_id;
    const v1 = buildCuratedVideo(gid, 1, 'mv_concept', {
      era_id: `${gid}-era-1`,
      title_ko: `${g.short_title} 데뷔 타이틀 MV`,
      featured_members: g.members.slice(0, 2).map((m) => m.name_ko),
    });
    const v2 = buildCuratedVideo(gid, 2, 'self_variety', {
      era_id: `${gid}-era-1`,
      series_id: `${gid}-sv-1`,
      series_title_ko: `${g.short_title} 자체 예능`,
      episode_index: 1,
      title_ko: `${g.short_title} 자컨 1화 대폭소`,
      featured_members: g.members.map((m) => m.name_ko),
    });
    const v3 = buildCuratedVideo(gid, 3, 'shorts_challenge', {
      era_id: `${gid}-era-2`,
      title_ko: `${g.short_title} 킬링 쇼츠 챌린지`,
      featured_members: [g.members[0].name_ko],
    });
    const v4 = buildCuratedVideo(gid, 4, 'meme_viral', {
      era_id: `${gid}-era-2`,
      title_ko: `${g.short_title} 레전드 밈 모먼트`,
      featured_members: [g.members[g.members.length - 1].name_ko],
    });
    const v5 = buildCuratedVideo(gid, 5, 'stage_perf', {
      era_id: `${gid}-era-2`,
      title_ko: `${g.short_title} 음악방송 라이브 무대`,
      featured_members: g.members.slice(0, 2).map((m) => m.name_ko),
    });

    const videos = [v1, v2, v3, v4, v5];
    for (const v of videos) {
      searchIndex.push({
        id: v.video_id,
        kind: 'video',
        group_id: gid,
        agency_id: g.agency_id,
        generation: g.generation,
        era_id: v.era_id,
        category: v.category,
        availability: v.availability,
        title_ko: v.title_ko,
        channel_name: v.channel_name,
        summary_ko: v.summary_ko,
        published_at: v.published_at,
        duration_sec: v.duration_sec,
        featured_members: v.featured_members,
        tags: v.tags,
        series_title_ko: v.series_title_ko,
        thumbnail_url: v.thumbnail_url,
        hq_thumbnail_url: v.hq_thumbnail_url,
        glossary_terms: [`${g.short_title} 입덕용어`],
      });
    }

    hubPool.push({
      id: v1.video_id,
      video_id: v1.video_id,
      group_id: gid,
      agency_id: g.agency_id,
      generation: g.generation,
      era_id: v1.era_id,
      category: v1.category,
      availability: v1.availability,
      title_ko: v1.title_ko,
      summary_ko: v1.summary_ko,
      stanning_hook_ko: v1.stanning_hook_ko,
      channel_name: v1.channel_name,
      published_at: v1.published_at,
      duration_sec: v1.duration_sec,
      featured_members: v1.featured_members,
      thumbnail_url: v1.thumbnail_url,
      hq_thumbnail_url: v1.hq_thumbnail_url,
      is_recommended_entry: true,
    });

    const gEntry: GlossaryEntry = {
      entry_id: `${gid}-gl-1`,
      group_id: gid,
      category: gid === 'kiiikiii' ? 'legend_meme' : 'fandom_term',
      term_ko: gid === 'kiiikiii' ? '젠지미 폭발' : `${g.short_title} 입덕 용어`,
      reading_or_alias: `${g.short_title} 밈`,
      meaning_ko: `${g.title_ko} 팬덤에서 가장 많이 쓰이는 입덕 대표 밈입니다.`,
      context_ko: `${v4.title_ko}에서 처음 유행하기 시작했습니다.`,
      era_id: `${gid}-era-2`,
      featured_members: gid === 'kiiikiii' ? [g.members[0].member_id] : [g.members[0].name_ko],
      origin_video_id: v4.video_id,
      origin_timestamp_sec: 85,
    };
    glossaryIndex.push(gEntry);

    bundles[gid] = {
      group_id: gid,
      meta: g,
      catalog: {
        group_id: gid,
        videos,
        self_variety_series: [
          {
            series_id: `${gid}-sv-1`,
            group_id: gid,
            title_ko: `${g.short_title} 자체 예능`,
            summary_ko: `${g.short_title}의 대표 자체 콘텐츠 정주행 코스`,
            starter_video_id: v2.video_id,
            episode_video_ids: [v2.video_id],
          },
        ],
      },
      eras: [
        {
          era_id: `${gid}-era-1`,
          group_id: gid,
          title_ko: `${g.short_title} 데뷔 앨범`,
          title_track: 'DEBUT SONG',
          release_date: g.debut_date,
          era_type: 'debut',
          concept_summary_ko: `${g.short_title}의 시작을 알린 데뷔 활동기`,
          highlight_note_ko: '완벽한 팀워크와 신선한 콘셉트',
          key_video_ids: [v1.video_id, v2.video_id],
        },
        {
          era_id: `${gid}-era-2`,
          group_id: gid,
          title_ko: `${g.short_title} 2026 컴백`,
          title_track: 'COMEBACK HIT',
          release_date: '2026-04-15',
          era_type: 'mini_album',
          concept_summary_ko: '한층 성숙해진 음악과 퍼포먼스 컴백 활동기',
          highlight_note_ko: '쇼츠 챌린지와 입덕 밈 동시 폭발',
          key_video_ids: [v3.video_id, v4.video_id],
        },
      ],
      roadmap: {
        group_id: gid,
        steps: [
          {
            step_number: 1,
            step_key: 'open_door',
            title_ko: 'Step 1 입덕 문 열기',
            subtitle_ko: '타이틀곡 MV로 분위기 파악',
            goal_ko: '팀의 색깔과 비주얼 콘셉트를 빠르게 이해합니다.',
            recommended_video_ids: [v1.video_id],
            tip_ko: '자막을 켜고 멤버 얼굴을 익혀보세요.',
          },
          {
            step_number: 2,
            step_key: 'self_variety',
            title_ko: 'Step 2 자컨 정주행',
            subtitle_ko: '예능감 확인하기',
            goal_ko: '멤버들의 실제 성격과 관계성을 봅니다.',
            recommended_video_ids: [v2.video_id],
            tip_ko: '1화부터 순서대로 보면 웃음 포인트가 이어집니다.',
          },
          {
            step_number: 3,
            step_key: 'live_stage',
            title_ko: 'Step 3 쇼츠 · 무대',
            subtitle_ko: '퍼포먼스 장악력',
            goal_ko: '쇼츠 챌린지와 퍼포먼스로 빠져듭니다.',
            recommended_video_ids: [v3.video_id],
            tip_ko: '직캠과 챌린지를 함께 감상하세요.',
          },
          {
            step_number: 4,
            step_key: 'deep_dive',
            title_ko: 'Step 4 밈 · 덕질 심화',
            subtitle_ko: '레전드 어록 정복',
            goal_ko: '팬덤 안에서 통용되는 대표 밈을 익힙니다.',
            recommended_video_ids: [v4.video_id],
            tip_ko: '덕질 사전과 함께 보면 재미가 배가 됩니다.',
          },
        ],
        chemistry_pairs: [
          {
            pair_id: `${gid}-pair-1`,
            pair_name_ko: `${g.members[0].name_ko}·${g.members[1].name_ko} 케미즈`,
            member_ids: [g.members[0].member_id, g.members[1].member_id],
            tagline_ko: '웃음 타율 100% 맏내·동생 조합',
            description_ko: '자컨과 라이브에서 티키타카가 가장 폭발하는 대표 케미입니다.',
            highlight_video_id: v4.video_id,
          },
        ],
      },
      glossary: [gEntry],
    };

    // Build bulk archive for kiiikiii (120 items + 1 duplicate of v1 + undated items) to test pagination & dedupe
    if (gid === 'kiiikiii') {
      const archiveItems: ArchiveVideoItem[] = [
        // Duplicate of curated v1 (must deduplicate and prefer curated metadata!)
        {
          video_id: v1.video_id,
          group_id: 'kiiikiii',
          era_id: v1.era_id,
          category: 'mv_concept',
          title_ko: 'DUPLICATE SHOULD BE IGNORED',
          channel_id: v1.channel_id,
          channel_name: v1.channel_name,
          published_at: v1.published_at,
          duration_sec: 180,
          view_count: 999999,
          featured_members: ['지유'],
          tags: [],
          is_short: false,
          thumbnail_url: v1.thumbnail_url,
          hq_thumbnail_url: v1.hq_thumbnail_url,
        },
      ];

      for (let k = 10; k < 130; k += 1) {
        const isUndated = k >= 120;
        const memberName = KIIIKIII_NAMES[k % KIIIKIII_NAMES.length];
        const cat: VideoCategory =
          k % 3 === 0 ? 'shorts_challenge' : k % 2 === 0 ? 'stage_perf' : 'behind_live';
        const avid = makeVideoId('karch', k);
        archiveItems.push({
          video_id: avid,
          group_id: 'kiiikiii',
          era_id: k % 2 === 0 ? 'kiiikiii-era-1' : 'kiiikiii-era-2',
          category: cat,
          title_ko: `키키 아카이브 클립 #${k} (${memberName})`,
          channel_id: 'UCkiiikiiofficial',
          channel_name: 'KiiiKiii Official',
          published_at: isUndated ? null : `2025-0${(k % 8) + 1}-15`,
          duration_sec: cat === 'shorts_challenge' ? 28 : 420,
          view_count: 50000 - k * 100,
          featured_members: [memberName],
          tags: ['키키', memberName],
          is_short: cat === 'shorts_challenge',
          thumbnail_url: `https://i.ytimg.com/vi/${avid}/maxresdefault.jpg`,
          hq_thumbnail_url: `https://i.ytimg.com/vi/${avid}/hqdefault.jpg`,
        });
      }

      archives.kiiikiii = {
        group_id: 'kiiikiii',
        total_count: archiveItems.length,
        category_counts: {
          ...g.category_counts,
          shorts_challenge: 40,
          stage_perf: 40,
          behind_live: 40,
        },
        items: archiveItems,
      };
    }
  }

  const hub: HubIndex = {
    generated_at: '2026-12-29T00:00:00Z',
    categories: ORDERED_VIDEO_CATEGORIES.map((id) => ({
      id,
      label_ko: VIDEO_CATEGORY_META[id].labelKo,
      short_ko: VIDEO_CATEGORY_META[id].shortKo,
      color: VIDEO_CATEGORY_META[id].color,
      description_ko: VIDEO_CATEGORY_META[id].descriptionKo,
    })),
    hero_candidates: hubPool.filter((u) => u.group_id === 'kiiikiii' || u.group_id === 'illit'),
    top10_pool: hubPool,
    themed_rails: [
      {
        rail_id: 'rail_5th_gen_picks',
        title_ko: '키키·아일릿 5세대 입덕 필수',
        subtitle_ko: '지금 가장 핫한 5세대 대표 입덕 영상',
        items: hubPool.filter((u) => u.generation === '5th'),
      },
      {
        rail_id: 'rail_shorts_challenges',
        title_ko: '유행 챌린지 · 입덕 쇼츠 모음',
        subtitle_ko: '짧고 강렬한 숏폼 챌린지',
        category_filter: 'shorts_challenge',
        items: searchIndex
          .filter((e) => e.category === 'shorts_challenge')
          .slice(0, 12)
          .map((e) => ({
            ...e,
            video_id: e.id,
            stanning_hook_ko: '1분 만에 빠지는 입덕 쇼츠',
            is_recommended_entry: true,
          })),
      },
    ],
    random_pool: hubPool.slice(0, 20),
    atlas_overview: {
      generation_year_matrix: [
        {
          year: 2025,
          group_id: 'kiiikiii',
          generation: '5th',
          video_count: 10,
          era_count: 1,
          category_counts: groups[0].category_counts,
        },
      ],
      group_dna_profiles: groups.map((g) => ({
        group_id: g.group_id,
        axes: ORDERED_VIDEO_CATEGORIES.map((cat) => ({
          axis_id: cat,
          label_ko: VIDEO_CATEGORY_META[cat].shortKo,
          score: 75,
          count: 2,
        })),
        representative_video_id: bundles[g.group_id]!.catalog.videos[0].video_id,
      })),
      contact_sheet: hubPool,
    },
  };

  const relationships: RelationshipCatalog = {
    generated_at: '2026-12-29T00:00:00Z',
    agencies: ORDERED_AGENCY_IDS.map((id) => AGENCY_META[id]),
    relationships: [
      {
        id: 'rel-ive-kiiikiii',
        source_group_id: 'ive',
        target_group_id: 'kiiikiii',
        relationship_type: 'agency_sibling',
        label_ko: '소속사 자매',
        bidirectional: true,
        strength: 9,
        title_ko: '스타쉽 걸그룹 계보: 아이브 & 키키',
        meaning_ko: '아이브의 아우라를 잇는 스타쉽 5세대 키키의 입덕 계보입니다.',
        shared_context: ['스타쉽', '자체 예능'],
        bridge_videos: [
          {
            group_id: 'ive',
            video_id: bundles.ive!.catalog.videos[0].video_id,
            title_ko: bundles.ive!.catalog.videos[0].title_ko,
            role_ko: '스타쉽 선배 대표작',
          },
          {
            group_id: 'kiiikiii',
            video_id: bundles.kiiikiii!.catalog.videos[0].video_id,
            title_ko: bundles.kiiikiii!.catalog.videos[0].title_ko,
            role_ko: '5세대 스타쉽 루키',
          },
        ],
      },
    ],
  };

  setTier1ForTest(groups, hub, relationships);
  setSearchIndexForTest(searchIndex);
  setGlossaryIndexForTest(glossaryIndex);

  return { groups, hub, relationships, bundles, archives, searchIndex, glossaryIndex };
}

afterEach(() => {
  cleanup();
  clearIdolCache();
  vi.restoreAllMocks();
});

describe('IDOLFLIX Core Stanning Flows & Full Archive Integration', () => {
  it('OnboardingCourseView renders 5-agency switcher, 4-step roadmap, chemistry pairs, full untruncated 13-member SEVENTEEN roster, and jumps on member click', () => {
    const { groups, relationships, bundles } = buildTestUniverse();
    const svtBundle = bundles.seventeen!;
    setGroupBundleForTest('seventeen', svtBundle);

    const onOpenDetail = vi.fn();
    const onJumpToMemberTimeline = vi.fn();

    render(
      <OnboardingCourseView
        groups={groups}
        relationships={relationships}
        loadedGroups={{ seventeen: svtBundle }}
        activeGroup="seventeen"
        activeAgency="hybe"
        urlMode="https"
        onSelectGroup={vi.fn()}
        onSelectAgency={vi.fn()}
        onOpenDetail={onOpenDetail}
        onOpenQueueSheet={vi.fn()}
        onJumpToMemberTimeline={onJumpToMemberTimeline}
      />
    );

    // Switcher bar present with all 5 agency pills
    expect(screen.getByTestId('onboarding-switcher-bar')).toBeTruthy();
    for (const agencyId of ORDERED_AGENCY_IDS) {
      expect(screen.getByTestId(`onboarding-agency-${agencyId}`)).toBeTruthy();
    }

    // 4-step roadmap cards
    for (const step of [1, 2, 3, 4] as const) {
      expect(screen.getByTestId(`roadmap-step-card-${step}`)).toBeTruthy();
    }

    // Chemistry pair highlight video click-through
    const pairHighlightBtn = screen.getByTestId('chemistry-highlight-seventeen-pair-1');
    fireEvent.click(pairHighlightBtn);
    expect(onOpenDetail).toHaveBeenCalledWith(
      expect.objectContaining({
        groupId: 'seventeen',
        videoId: svtBundle.roadmap.chemistry_pairs[0].highlight_video_id,
      })
    );

    // Full 13 SEVENTEEN member cards rendered (zero truncation!)
    const membersSection = screen.getByTestId('onboarding-members');
    expect(membersSection.querySelectorAll('[data-testid^="member-profile-"]')).toHaveLength(13);
    for (const name of SEVENTEEN_NAMES) {
      expect(membersSection.textContent).toContain(name);
    }

    // Paid DM ecosystem notice without DM text
    expect(screen.getByTestId('platform-card-bubble').textContent).toContain('유료 DM');

    // Click member -> jump to member timeline
    fireEvent.click(screen.getByTestId('member-profile-seventeen-m-5'));
    expect(onJumpToMemberTimeline).toHaveBeenCalledWith('seventeen', '호시');
  });

  it('TimelineBrowseView merges catalog.json + archive.json, paginates 48 items per page with 더 보기, filters by member, and avoids null/undefined text', () => {
    const { groups, hub, relationships, bundles, archives } = buildTestUniverse();
    const kiiiBundle = bundles.kiiikiii!;
    const kiiiArchive = archives.kiiikiii!;
    setGroupBundleForTest('kiiikiii', kiiiBundle);
    setGroupArchiveForTest('kiiikiii', kiiiArchive);

    function Harness() {
      const [eraId, setEraId] = useState('');
      const [year, setYear] = useState<number | null>(null);
      const [category, setCategory] = useState<VideoCategory | ''>('');
      const [member, setMember] = useState('');
      const [query, setQuery] = useState('');
      const [sort, setSort] = useState<'oldest_first' | 'newest_first'>('oldest_first');

      return (
        <TimelineBrowseView
          groups={groups}
          hub={hub}
          relationships={relationships}
          loadedGroups={{ kiiikiii: kiiiBundle }}
          activeGroup="kiiikiii"
          activeAgency="starship"
          selectedEraId={eraId}
          selectedYear={year}
          selectedCategory={category}
          selectedMember={member}
          searchQuery={query}
          sortMode={sort}
          urlMode="https"
          onSelectGroup={vi.fn()}
          onSelectAgency={vi.fn()}
          onEraChange={setEraId}
          onYearChange={setYear}
          onCategoryChange={setCategory}
          onMemberChange={setMember}
          onSearchQueryChange={setQuery}
          onSortModeChange={setSort}
          onResetFilters={() => {
            setEraId('');
            setYear(null);
            setCategory('');
            setMember('');
            setQuery('');
          }}
          onOpenDetail={vi.fn()}
          onOpenQueueSheet={vi.fn()}
        />
      );
    }

    const { container } = render(<Harness />);

    // 5 curated + 120 unique archive items (1 duplicate dropped) = 125 videos total
    expect(screen.getByTestId('timeline-archive-count').textContent).toContain('125편');
    expect(container.textContent).not.toContain('DUPLICATE SHOULD BE IGNORED');
    expect(container.textContent).not.toContain('undefined');
    expect(container.textContent).not.toContain('null');

    // Initial page renders exactly 48 cards
    const grid = screen.getByTestId('timeline-video-grid');
    expect(grid.querySelectorAll('article')).toHaveLength(48);

    // Click "더 보기 (48편씩)" -> 96 cards
    const loadMoreBtn = screen.getByTestId('timeline-load-more-btn');
    expect(loadMoreBtn.textContent).toContain('남은 77편');
    fireEvent.click(loadMoreBtn);
    expect(screen.getByTestId('timeline-video-grid').querySelectorAll('article')).toHaveLength(96);

    // Click "더 보기" again -> all 125 cards visible, button disappears
    fireEvent.click(screen.getByTestId('timeline-load-more-btn'));
    expect(screen.getByTestId('timeline-video-grid').querySelectorAll('article')).toHaveLength(125);
    expect(screen.queryByTestId('timeline-load-more-btn')).toBeNull();

    // Filter by member "키야" across merged catalog + archive
    fireEvent.click(screen.getByTestId('timeline-member-kiiikiii-m-5'));
    const filteredCards = screen.getByTestId('timeline-video-grid').querySelectorAll('article');
    expect(filteredCards.length).toBeGreaterThan(20);
    expect(filteredCards.length).toBeLessThan(40);
  });

  it('GlossaryBrowseView opens DetailModal with initialTimestampSec on 원본 영상 보기 and generates &t={sec}s YouTube URL', () => {
    const { groups, relationships, bundles } = buildTestUniverse();
    const kiiiBundle = bundles.kiiikiii!;
    setGroupBundleForTest('kiiikiii', kiiiBundle);

    function GlossaryDetailHarness() {
      const [target, setTarget] = useState<DetailTarget | null>(null);
      return (
        <>
          <GlossaryBrowseView
            groups={groups}
            relationships={relationships}
            loadedGroups={{ kiiikiii: kiiiBundle }}
            activeGroup="all"
            activeAgency="all"
            onSelectGroup={vi.fn()}
            onSelectAgency={vi.fn()}
            onOpenDetail={setTarget}
          />
          <DetailModal
            target={target}
            loadedGroups={{ kiiikiii: kiiiBundle }}
            groups={groups}
            urlMode="https"
            onEnsureGroupLoaded={async () => kiiiBundle}
            onClose={() => setTarget(null)}
            onSelectTarget={setTarget}
            onOpenQueueSheet={vi.fn()}
          />
        </>
      );
    }

    render(<GlossaryDetailHarness />);

    expect(screen.getByTestId('glossary-total-count').textContent).toContain('27');
    expect(screen.getByTestId('glossary-card-kiiikiii-gl-1').textContent).toContain('지유');
    expect(screen.getByTestId('glossary-card-kiiikiii-gl-1').textContent).not.toContain('kiiikiii-m-1');
    fireEvent.click(screen.getByTestId('glossary-origin-video-kiiikiii-gl-1'));

    const modal = screen.getByTestId('detail-modal');
    expect(modal).toBeTruthy();
    const launchLink = screen.getByTestId('detail-youtube-launch-link') as HTMLAnchorElement;
    expect(launchLink.getAttribute('href')).toContain('&t=85s');
  });

  it('SearchModal isolates modalSearchQuery, has 지우기 pill, and DetailModal renders cross-group recs + full 13 members on first click', () => {
    const { groups, hub, relationships, bundles } = buildTestUniverse();
    const svtBundle = bundles.seventeen!;
    setGroupBundleForTest('seventeen', svtBundle);

    const onQueryChange = vi.fn();
    const { rerender } = render(
      <SearchModal
        isOpen
        onClose={vi.fn()}
        query="키키"
        onQueryChange={onQueryChange}
        groups={groups}
        hub={hub}
        loadedGroups={{ seventeen: svtBundle }}
        urlMode="https"
        onEnsureGroupLoaded={async (gid) => bundles[gid]!}
        onOpenDetail={vi.fn()}
      />
    );

    const searchInput = screen.getByTestId('search-modal-input') as HTMLInputElement;
    expect(searchInput.getAttribute('role')).toBe('searchbox');
    fireEvent.click(screen.getByTestId('search-modal-clear-btn'));
    expect(onQueryChange).toHaveBeenCalledWith('');

    // Glossary search hit in SearchModal must strip 금지 문구 (입덕/입문/정주행/매력 필수)
    rerender(
      <SearchModal
        isOpen
        onClose={vi.fn()}
        query="젠지미"
        onQueryChange={onQueryChange}
        groups={groups}
        hub={hub}
        loadedGroups={{ seventeen: svtBundle }}
        urlMode="https"
        onEnsureGroupLoaded={async (gid) => bundles[gid]!}
        onOpenDetail={vi.fn()}
      />
    );
    const glossarySearchText = screen.getByTestId('search-modal').textContent ?? '';
    for (const banned of ['입덕', '입문', '정주행', '매력 필수'] as const) {
      expect(glossarySearchText).not.toContain(banned);
    }

    cleanup();

    // DetailModal with ONLY seventeen loaded still provides cross-group recs from HubIndex
    render(
      <DetailModal
        target={{
          groupId: 'seventeen',
          videoId: svtBundle.catalog.videos[0].video_id,
        }}
        loadedGroups={{ seventeen: svtBundle }}
        groups={groups}
        hub={hub}
        relationships={relationships}
        urlMode="https"
        onEnsureGroupLoaded={async () => svtBundle}
        onClose={vi.fn()}
        onSelectTarget={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );

    expect(screen.getByTestId('detail-full-members').textContent).toContain('에스쿱스');
    expect(screen.getByTestId('detail-full-members').textContent).toContain('디노');
    const recSection = screen.getByTestId('detail-recommendations');
    const recCards = recSection.querySelectorAll('[data-testid^="detail-rec-card-"]');
    expect(recCards.length).toBeGreaterThanOrEqual(3);
  });

  it('InstantRandomView draws from full 108-item search_index pool across 27 groups without 24-item truncation', () => {
    const { groups, hub, relationships, searchIndex } = buildTestUniverse();
    expect(searchIndex.length).toBeGreaterThan(100);

    render(
      <InstantRandomView
        groups={groups}
        hub={hub}
        relationships={relationships}
        loadedGroups={{}}
        activeGroup="all"
        activeAgency="all"
        urlMode="https"
        onOpenDetail={vi.fn()}
        onOpenQueueSheet={vi.fn()}
      />
    );

    const view = screen.getByTestId('instant-random-view');
    expect(view.textContent).toContain(String(searchIndex.length));
    expect(screen.getByTestId('random-cards-grid').querySelectorAll('article')).toHaveLength(6);

    fireEvent.click(screen.getByTestId('mood-preset-shorts_challenge'));
    expect(screen.getByTestId('random-cards-grid').querySelectorAll('article')).toHaveLength(6);
  });

  it('App orchestrates Tier-1, Tier-1.5, and Tier-2 navigation across Home -> Onboarding -> Timeline -> Glossary -> Random with mocked fetch', async () => {
    const { groups, hub, relationships, bundles, archives, searchIndex, glossaryIndex } =
      buildTestUniverse();

    vi.stubGlobal('scrollTo', vi.fn());
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const jsonResponse = (data: unknown) =>
          new Response(JSON.stringify(data), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });

        if (url.endsWith('/data/groups.json')) return jsonResponse(groups);
        if (url.endsWith('/data/hub_index.json')) return jsonResponse(hub);
        if (url.endsWith('/data/relationships.json')) return jsonResponse(relationships);
        if (url.endsWith('/data/search_index.json')) return jsonResponse(searchIndex);
        if (url.endsWith('/data/glossary_index.json')) return jsonResponse(glossaryIndex);

        const groupMatch = url.match(/\/data\/groups\/([^/]+)\/([^/]+\.json)$/);
        if (groupMatch) {
          const gid = decodeURIComponent(groupMatch[1]) as GroupId;
          const file = groupMatch[2];
          const b = bundles[gid];
          if (!b) return new Response('Not Found', { status: 404 });
          if (file === 'catalog.json') return jsonResponse(b.catalog);
          if (file === 'eras.json') return jsonResponse(b.eras);
          if (file === 'roadmap.json') return jsonResponse(b.roadmap);
          if (file === 'lore_glossary.json') return jsonResponse(b.glossary);
          if (file === 'archive.json') {
            return jsonResponse(
              archives[gid] ?? {
                group_id: gid,
                total_count: 0,
                category_counts: groups[0].category_counts,
                items: [],
              }
            );
          }
          if (file === 'coverage_report.json') return new Response('Not Found', { status: 404 });
        }

        return new Response('Not Found', { status: 404 });
      })
    );

    window.location.hash = '#/';
    clearIdolCache();
    render(<App />);

    // 1. Root Hub Portal renders 2-group flagship stage + collapsed 27-group drawer
    await waitFor(() => {
      expect(screen.getByTestId('idol-hub-portal')).toBeTruthy();
    });
    expect(screen.getByTestId('hub-flagship-stage')).toBeTruthy();
    expect(screen.getByTestId('hub-pinned-card-kiiikiii')).toBeTruthy();
    expect(screen.getByTestId('hub-pinned-card-illit')).toBeTruthy();
    expect(screen.queryByTestId('hero-billboard')).toBeNull();
    expect(screen.queryByTestId('hub-directory')).toBeNull();

    // Expand collapsed 27-group drawer via toggle button
    fireEvent.click(screen.getByTestId('hub-toggle-all-groups'));
    expect(screen.getByTestId('hub-directory')).toBeTruthy();

    // 2. Enter KiiiKiii Dedicated Room (#/group/kiiikiii) -> pure Netflix x Apple TV+ room
    fireEvent.click(screen.getByTestId('hub-enter-group-kiiikiii'));
    await waitFor(() => {
      expect(screen.getByTestId('group-home-view')).toBeTruthy();
    });
    expect(screen.getByTestId('group-room-kiiikiii').getAttribute('data-group')).toBe('kiiikiii');
    expect(screen.getByTestId('hero-billboard')).toBeTruthy();
    expect(screen.getByTestId('group-member-portraits')).toBeTruthy();
    expect(screen.getByTestId('top10-rail')).toBeTruthy();
    expect(screen.getByTestId('shelf-mv')).toBeTruthy();
    expect(screen.getByTestId('shelf-variety')).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByTestId('shelf-stage-live')).toBeTruthy();
    });
    expect(screen.getByTestId('shelf-shorts')).toBeTruthy();
    expect(screen.queryByTestId('group-tasting-spine')).toBeNull();
    expect(screen.queryByTestId('group-identity-dashboard')).toBeNull();
    const homeText = screen.getByTestId('group-home-view').textContent ?? '';
    for (const banned of ['입덕', '입문', '정주행', '매력 필수'] as const) {
      expect(homeText).not.toContain(banned);
    }

    // Verify GroupRoomHeader tab labels
    expect(screen.getByTestId('room-tab-home').textContent).toContain('홈');
    expect(screen.getByTestId('room-tab-network').textContent).toContain('멤버 · 케미');
    expect(screen.getByTestId('room-tab-course').textContent).toContain('활동기 · 영상');
    expect(screen.getByTestId('room-tab-glossary').textContent).toContain('사전');
    expect(screen.getByTestId('room-tab-recommend').textContent).toContain('추천');

    // 3. Navigate to 멤버 · 케미 -> interactive member chemistry network & strips '권장' sentence
    fireEvent.click(screen.getByTestId('room-tab-network'));
    await waitFor(() => {
      expect(screen.getByTestId('member-chemistry-network')).toBeTruthy();
    });
    expect(screen.getByTestId('member-age-line-map')).toBeTruthy();
    expect(screen.getByTestId('group-platform-ecosystem')).toBeTruthy();
    expect(screen.queryByText(/권장/)).toBeNull();
    fireEvent.click(screen.getByTestId('network-member-recommend-btn'));

    // 4. 추천 draws from full group archive (catalog + archive) without lecturing/banned words
    await waitFor(() => {
      expect(screen.getByTestId('group-recommend-view')).toBeTruthy();
    });
    expect(screen.getByTestId('group-recommend-grid').querySelectorAll('article').length).toBeGreaterThan(0);
    const recommendText = screen.getByTestId('group-recommend-view').textContent ?? '';
    for (const banned of ['입덕', '입문', '정주행', '매력 필수'] as const) {
      expect(recommendText).not.toContain(banned);
    }
    const reasonEls = screen
      .getByTestId('group-recommend-grid')
      .querySelectorAll('[data-testid^="group-rec-reason-"]');
    expect(reasonEls.length).toBeGreaterThan(0);
    for (const el of Array.from(reasonEls)) {
      for (const banned of ['입덕', '입문', '정주행', '매력 필수'] as const) {
        expect(el.textContent ?? '').not.toContain(banned);
      }
    }

    // 5. Navigate to 활동기 · 영상 -> defaults to visual era archive, toggles cleanly to 대표 컬렉션 (omits roadmap meta fields)
    fireEvent.click(screen.getByTestId('room-tab-course'));
    await waitFor(() => {
      expect(screen.getByTestId('course-archive-panel')).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId('course-submode-roadmap'));
    await waitFor(() => {
      expect(screen.getByTestId('course-roadmap-panel')).toBeTruthy();
    });
    const roadmapText = screen.getByTestId('course-roadmap-panel').textContent ?? '';
    expect(roadmapText).not.toContain('타이틀곡 MV로 분위기 파악');
    expect(roadmapText).not.toContain('팀의 색깔과 비주얼 콘셉트를 빠르게 이해합니다.');
    expect(roadmapText).not.toContain('자막을 켜고 멤버 얼굴을 익혀보세요.');
    expect(roadmapText).not.toContain('Step 1 입덕 문 열기');

    // 6. Navigate to 사전 (locked strictly to KiiiKiii, no 27-group bar) -> open origin video with timestamp
    fireEvent.click(screen.getByTestId('room-tab-glossary'));
    await waitFor(() => {
      expect(screen.getByTestId('glossary-origin-video-kiiikiii-gl-1')).toBeTruthy();
    });
    expect(screen.queryByTestId('glossary-switcher-bar')).toBeNull();
    fireEvent.click(screen.getByTestId('glossary-origin-video-kiiikiii-gl-1'));
    await waitFor(() => {
      expect(screen.getByTestId('detail-youtube-launch-link').getAttribute('href')).toContain(
        '&t=85s'
      );
    });
    const detailText = screen.getByTestId('detail-modal').textContent ?? '';
    for (const banned of ['입덕', '입문', '정주행', '매력 필수'] as const) {
      expect(detailText).not.toContain(banned);
    }
    fireEvent.click(screen.getByTestId('close-detail-modal-btn'));

    // 7. Return cleanly to Hub Portal and verify ILLIT bespoke entry
    fireEvent.click(screen.getByTestId('back-to-hub-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('idol-hub-portal')).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId('hub-enter-group-illit'));
    await waitFor(() => {
      expect(screen.getByTestId('group-home-view')).toBeTruthy();
    });
    expect(screen.getByTestId('group-room-illit').getAttribute('data-group')).toBe('illit');
  });
});
