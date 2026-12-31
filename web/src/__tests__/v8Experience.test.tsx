import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  ArchiveVideoItem,
  GalleryPhotoItem,
  GroupBundle,
  GroupId,
  GroupMeta,
  GroupPhotoGallery,
  HubIndex,
  IdolEra,
  IdolVideo,
  PhotoItem,
  SelfVarietySeries,
} from '../types/idol';
import {
  clearIdolCache,
  loadGroupBundle,
  loadGroupFancams,
} from '../lib/idolDataLoader';
import {
  buildSeriesLinkPlan,
  buildWatchHttpsUrl,
  resolveSeriesEpisodes,
} from '../lib/youtubeLink';
import {
  QuickMoodPickBar,
  RECENT_PICKS_STORAGE_KEY,
  pickNonRepeatingVideos,
} from '../components/QuickMoodPickBar';
import {
  ShortsVerticalRail,
  isShortVideoItem,
} from '../components/ShortsVerticalRail';
import { GroupFeedView } from '../components/GroupFeedView';
import { StageProgramView } from '../components/StageProgramView';
import { EraDiscographyView } from '../components/EraDiscographyView';
import { ChemistryMatrixSection } from '../components/ChemistryMatrixSection';
import { MemberDetailPage } from '../components/MemberDetailPage';
import { ArtistHub } from '../components/ArtistHub';
import { ArchiveTermsView } from '../components/ArchiveTermsView';
import { SearchModal } from '../components/SearchModal';
import { Header } from '../components/Header';
import { PhotoLightbox } from '../components/PhotoLightbox';
import { EpisodeDrawer } from '../components/EpisodeDrawer';

function makeGroupMeta(gid: GroupId = 'ive'): GroupMeta {
  if (gid === 'izone') {
    return {
      group_id: 'izone',
      agency_id: 'off_the_record',
      generation: '4th',
      debut_date: '2018-10-29',
      years_label: '2018–2021',
      title_ko: '아이즈원 (IZ*ONE)',
      short_title: '아이즈원',
      title_en: 'IZ*ONE',
      fandom_name: '위즈원 (WIZ*ONE)',
      lightstick_name: 'IZ*ONE 응원봉',
      accent_color: '#F48FB1',
      logo_path: 'brand/izone.png',
      summary_ko: '12인조 글로벌 걸그룹',
      members: [
        {
          member_id: 'izone_yujin',
          name_ko: '안유진',
          name_en: 'AN YUJIN',
          birth_year: 2003,
          position_ko: '리드보컬 · 리드댄서',
          signature_hook_ko: '청량한 에너지',
          portrait_path: 'media/izone/members/izone_yujin/avatar.jpg',
          real_photo_count: 142,
        },
        {
          member_id: 'izone_wonyoung',
          name_ko: '장원영',
          name_en: 'JANG WONYOUNG',
          birth_year: 2004,
          position_ko: '센터 · 서브보컬',
          signature_hook_ko: '아이즈원 센터',
          portrait_path: 'media/izone/members/izone_wonyoung/avatar.jpg',
          real_photo_count: 165,
        },
      ],
      platform_ecosystem: [],
      video_count: 100,
      era_count: 8,
      glossary_count: 10,
      self_variety_series_count: 3,
      category_counts: {
        self_variety: 20,
        mv_concept: 10,
        stage_perf: 30,
        live_vocal: 10,
        guest_variety: 10,
        behind_live: 10,
        meme_viral: 5,
        shorts_challenge: 5,
      },
    };
  }

  return {
    group_id: gid,
    agency_id: 'starship',
    generation: '4th',
    debut_date: '2021-12-01',
    years_label: '2021–2026',
    title_ko: '아이브 (IVE)',
    short_title: '아이브',
    title_en: 'IVE',
    fandom_name: '다이브 (DIVE)',
    lightstick_name: '아이해봉',
    accent_color: '#E5486F',
    logo_path: 'brand/ive.png',
    summary_ko: '스타쉽 소속 6인조 걸그룹',
    members: [
      {
        member_id: 'yujin',
        name_ko: '안유진',
        name_en: 'AN YUJIN',
        birth_year: 2003,
        position_ko: '리더 · 보컬',
        signature_hook_ko: '압도적 무대 장악력과 리더십',
        portrait_path: 'media/ive/members/yujin/avatar.jpg',
        real_photo_count: 184,
      },
      {
        member_id: 'wonyoung',
        name_ko: '장원영',
        name_en: 'JANG WONYOUNG',
        birth_year: 2004,
        position_ko: '보컬 · 센터',
        signature_hook_ko: '타고난 아이돌 표현력',
        portrait_path: 'media/ive/members/wonyoung/avatar.jpg',
        real_photo_count: 210,
      },
    ],
    platform_ecosystem: [],
    video_count: 200,
    era_count: 10,
    glossary_count: 12,
    self_variety_series_count: 3,
    category_counts: {
      self_variety: 40,
      mv_concept: 20,
      stage_perf: 50,
      live_vocal: 20,
      guest_variety: 20,
      behind_live: 20,
      meme_viral: 10,
      shorts_challenge: 20,
    },
  };
}

function makeVideo(overrides: Partial<IdolVideo> & { video_id: string }): IdolVideo {
  return {
    group_id: 'ive',
    era_id: 'ive_empathy',
    category: 'stage_perf',
    availability: 'official_performance',
    program_tag: '인기가요',
    title_ko: `IVE Stage ${overrides.video_id}`,
    channel_id: 'UC-Fnix71vRP64WXeo0ikd0Q',
    channel_name: 'IVE',
    published_at: '2026-02-15',
    duration_sec: 215,
    view_count: 500000,
    featured_members: ['yujin', 'wonyoung'],
    tags: [],
    summary_ko: '공식 무대 영상',
    thumbnail_url: `https://i.ytimg.com/vi/${overrides.video_id}/hqdefault.jpg`,
    hq_thumbnail_url: `https://i.ytimg.com/vi/${overrides.video_id}/maxresdefault.jpg`,
    ...overrides,
  };
}

function makeGalleryPhoto(
  overrides: Partial<GalleryPhotoItem> & { id: string }
): GalleryPhotoItem {
  return {
    group_id: 'ive',
    member_ids: ['yujin'],
    shot_scope: 'solo',
    photo_type: 'official_concept',
    category: 'official_concept',
    era_id: 'ive_empathy',
    concept_tag: 'IVE EMPATHY',
    title_ko: `안유진 공식 컨셉 포토 ${overrides.id}`,
    date: '2026-02-01',
    width: 1600,
    height: 2000,
    aspect: 'portrait',
    thumb_url: 'media/ive/gallery/p1.jpg',
    full_url: 'media/ive/gallery/p1.jpg',
    source_name: 'STARSHIP Official',
    cors_download: true,
    ...overrides,
  };
}

function makeMockBundle(): GroupBundle {
  const meta = makeGroupMeta('ive');
  const eras: IdolEra[] = [
    {
      era_id: 'ive_empathy',
      group_id: 'ive',
      title_ko: 'IVE EMPATHY',
      title_track: 'REBEL HEART',
      release_date: '2025-02-03',
      era_type: 'mini_album',
      region: 'kr',
      cover_path: 'media/ive/eras/empathy.jpg',
      tracks: [
        { track_number: 1, title: 'REBEL HEART', is_title_track: true },
        { track_number: 2, title: 'FLU' },
        { track_number: 3, title: 'ATTITUDE', is_title_track: true },
      ],
      concept_summary_ko: '공감을 주제로 한 미니 3집',
      highlight_note_ko: '더블 타이틀 활동',
      key_video_ids: ['vidStage001'],
      music_show_wins_count: 11,
      encore_video_id: 'vidEncore01',
      fanchant_video_id: 'vidChant001',
      special_stage_video_ids: ['vidSpecial1'],
      milestone_badges_ko: ['음방 11관왕', '더블 타이틀'],
    },
    {
      era_id: 'ive_alive',
      group_id: 'ive',
      title_ko: 'ALIVE (JP)',
      title_track: 'CRUSH',
      release_date: '2024-08-28',
      era_type: 'japan_release',
      region: 'jp',
      concept_summary_ko: '일본 미니 2집',
      highlight_note_ko: '오리콘 데일리 1위',
      key_video_ids: [],
    },
  ];

  return {
    group_id: 'ive',
    meta,
    catalog: {
      group_id: 'ive',
      videos: [
        makeVideo({
          video_id: 'vidStage001',
          title_ko: 'IVE - REBEL HEART 인기가요 무대',
          category: 'stage_perf',
          duration_sec: 215,
        }),
        makeVideo({
          video_id: 'vidShort001',
          title_ko: 'IVE REBEL HEART 챌린지 #Shorts',
          category: 'shorts_challenge',
          program_tag: '쇼츠',
          duration_sec: 32,
        }),
        makeVideo({
          video_id: 'vidDuo00001',
          title_ko: '안유진 장원영 안녕즈 자체 예능 하이라이트',
          category: 'self_variety',
          program_tag: '자체 예능',
          featured_members: ['yujin', 'wonyoung'],
          duration_sec: 980,
        }),
      ],
      self_variety_series: [
        {
          series_id: '123_ive',
          group_id: 'ive',
          title_ko: '1,2,3 IVE',
          summary_ko: '아이브 공식 자체 예능',
          official_playlist_id: 'PL1234567890ABCDEF',
          starter_video_id: 'iveEp000001',
          episode_video_ids: ['iveEp000001', 'iveEp000002'],
        },
      ],
    },
    eras,
    members: [
      {
        member_id: 'yujin',
        name_ko: '안유진',
        name_en: 'AN YUJIN',
        full_name_ko: '안유진',
        birth_date: '2003-09-01',
        birth_year: 2003,
        birth_place: '대전광역시',
        nationality: '대한민국',
        position_ko: '리더 · 보컬',
        portrait_path: 'media/ive/members/yujin/avatar.jpg',
        hero_photo_path: 'media/ive/members/yujin/01.jpg',
        nicknames: ['안댕댕'],
        signature_hook_ko: '압도적 무대 장악력과 리더십',
        vocal_performance_note_ko: '안정적인 성량',
        variety_character_note_ko: '예능감 넘치는 리더',
        solo_highlights: [],
        career_milestones: [],
        sources: [],
        real_photo_count: 184,
      },
      {
        member_id: 'wonyoung',
        name_ko: '장원영',
        name_en: 'JANG WONYOUNG',
        full_name_ko: '장원영',
        birth_date: '2004-08-31',
        birth_year: 2004,
        birth_place: '서울특별시',
        nationality: '대한민국',
        position_ko: '보컬 · 센터',
        portrait_path: 'media/ive/members/wonyoung/avatar.jpg',
        hero_photo_path: 'media/ive/members/wonyoung/01.jpg',
        nicknames: ['워녕'],
        signature_hook_ko: '타고난 아이돌 표현력',
        vocal_performance_note_ko: '맑은 보컬 톤',
        variety_character_note_ko: '긍정적 사고',
        solo_highlights: [],
        career_milestones: [],
        sources: [],
        real_photo_count: 210,
      },
    ],
    fancams: { group_id: 'ive', total_count: 0, items: [] },
    photos: { group_id: 'ive', total_count: 0, items: [] },
    photosPreview: {
      group_id: 'ive',
      total_count: 2,
      real_photo_count: 2,
      counts_by_member: { yujin: 2, wonyoung: 1 },
      counts_by_category: { official_concept: 2 },
      items: [
        makeGalleryPhoto({
          id: 'ph-era-01',
          era_id: 'ive_empathy',
          member_ids: ['yujin'],
          shot_scope: 'solo',
          thumb_url: 'media/ive/gallery/p1.jpg',
          full_url: 'media/ive/gallery/p1.jpg',
          title_ko: 'IVE EMPATHY 안유진 공식 컨셉 포토',
        }),
        makeGalleryPhoto({
          id: 'ph-unit-01',
          era_id: 'ive_empathy',
          member_ids: ['yujin', 'wonyoung'],
          shot_scope: 'unit',
          thumb_url: 'media/ive/gallery/p2_unit.jpg',
          full_url: 'media/ive/gallery/p2_unit.jpg',
          title_ko: '안녕즈 안유진 장원영 유닛 화보 컷',
        }),
      ],
    },
    conceptSets: null,
    liveFeed: null,
    roadmap: {
      group_id: 'ive',
      chemistry_pairs: [
        {
          pair_id: 'annyeongz',
          pair_name_ko: '안녕즈',
          member_ids: ['yujin', 'wonyoung'],
          tagline_ko: '아이즈원부터 이어진 막내즈·센터즈 조합',
          description_ko: '안유진과 장원영의 대표 유닛 케미',
          highlight_video_id: 'vidDuo00001',
        },
      ],
    },
    glossary: [
      {
        entry_id: 'g-annyeongz',
        group_id: 'ive',
        category: 'nickname_chemi',
        term_ko: '안녕즈',
        meaning_ko: '안유진과 장원영의 성씨와 이름을 합친 조합명',
        context_ko: 'IZ*ONE 시절부터 이어진 대표 조합',
        featured_members: ['yujin', 'wonyoung'],
        origin_video_id: 'vidDuo00001',
        origin_timestamp_sec: 90,
      },
    ],
  };
}

afterEach(() => {
  cleanup();
  clearIdolCache();
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('V8 Experience Acceptance Suite', () => {
  it('1. 3-tier lazy loading keeps Tier-2 group bundle lightweight without fetching archive/fancams/photos_gallery', async () => {
    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      requestedUrls.push(url);
      if (url.endsWith('/catalog.json')) {
        return new Response(
          JSON.stringify({ group_id: 'kiiikiii', videos: [], self_variety_series: [] }),
          { status: 200 }
        );
      }
      if (url.endsWith('/eras.json') || url.endsWith('/lore_glossary.json') || url.endsWith('/members.json')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.endsWith('/photos_preview.json')) {
        return new Response(
          JSON.stringify({
            group_id: 'kiiikiii',
            total_count: 1,
            counts_by_member: {},
            counts_by_category: {},
            items: [],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/fancams.json')) {
        return new Response(
          JSON.stringify({ group_id: 'kiiikiii', total_count: 1, items: [] }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const bundle = await loadGroupBundle('kiiikiii');
    expect(bundle.photosPreview).not.toBeNull();
    expect(requestedUrls.some((u) => u.endsWith('/photos_preview.json'))).toBe(true);
    expect(requestedUrls.some((u) => u.endsWith('/archive.json'))).toBe(false);
    expect(requestedUrls.some((u) => u.endsWith('/photos_gallery.json'))).toBe(false);
    expect(requestedUrls.some((u) => u.endsWith('/fancams.json'))).toBe(false);
    expect(requestedUrls.some((u) => u.endsWith('/photos.json'))).toBe(false);
    expect(requestedUrls.some((u) => u.endsWith('/coverage_report.json'))).toBe(false);

    // Explicitly loading fancams on demand fetches fancams.json cleanly
    await loadGroupFancams('kiiikiii');
    expect(requestedUrls.some((u) => u.endsWith('/fancams.json'))).toBe(true);
  });

  it('2. Native YouTube playlist Universal Links (&list=PL...) work across buildSeriesLinkPlan, EpisodeDrawer, and resolveSeriesEpisodes', () => {
    const series: SelfVarietySeries = {
      series_id: '123_ive',
      group_id: 'ive',
      title_ko: '1,2,3 IVE',
      summary_ko: '아이브 공식 자체 예능',
      official_playlist_id: 'PL1234567890ABCDEF',
      starter_video_id: 'iveEp000001',
      episode_video_ids: ['iveEp000001', 'iveEp000002'],
    };

    expect(buildWatchHttpsUrl('iveEp000001', null, 'PL1234567890ABCDEF')).toBe(
      'https://www.youtube.com/watch?v=iveEp000001&list=PL1234567890ABCDEF'
    );

    const catalogEps = [
      makeVideo({
        video_id: 'iveEp000001',
        series_id: '123_ive',
        episode_index: 1,
        title_ko: '1,2,3 IVE EP.1',
      }),
    ];
    const archiveEps: ArchiveVideoItem[] = [
      {
        video_id: 'iveEp000002',
        group_id: 'ive',
        category: 'self_variety',
        program_tag: '자체 예능',
        title_ko: '1,2,3 IVE EP.2',
        channel_id: 'UC-Fnix71vRP64WXeo0ikd0Q',
        channel_name: 'IVE',
        published_at: '2025-02-20',
        duration_sec: 1240,
        view_count: 850000,
        featured_members: [],
        tags: [],
        is_short: false,
        thumbnail_url: 'https://i.ytimg.com/vi/iveEp000002/hqdefault.jpg',
        hq_thumbnail_url: 'https://i.ytimg.com/vi/iveEp000002/maxresdefault.jpg',
      },
    ];

    const merged = resolveSeriesEpisodes(series, catalogEps, archiveEps);
    expect(merged.map((m) => m.video_id)).toEqual(['iveEp000001', 'iveEp000002']);

    const plan = buildSeriesLinkPlan(series, merged);
    expect(plan.primaryUrl).toBe(
      'https://www.youtube.com/watch?v=iveEp000001&list=PL1234567890ABCDEF'
    );

    render(
      <EpisodeDrawer
        isOpen
        series={series}
        episodes={merged}
        groupId="ive"
        onClose={vi.fn()}
      />
    );
    const ep2Link = screen.getByTestId('episode-item-iveEp000002');
    expect(ep2Link.getAttribute('href')).toBe(
      'https://www.youtube.com/watch?v=iveEp000002&list=PL1234567890ABCDEF'
    );
  });

  it('3. QuickMoodPickBar selects 3 direct YouTube picks and rotates without repeating via 40-ID session ring', () => {
    const stagePool = Array.from({ length: 6 }, (_, i) =>
      makeVideo({
        video_id: `stageVid00${i + 1}`,
        category: 'stage_perf',
        title_ko: `IVE Stage Performance #${i + 1}`,
      })
    );
    const firstPicked = pickNonRepeatingVideos(stagePool, 3, [], () => 0.5);
    const firstIds = firstPicked.map((v) => v.video_id);
    const secondPicked = pickNonRepeatingVideos(stagePool, 3, firstIds, () => 0.5);
    const secondIds = secondPicked.map((v) => v.video_id);

    expect(firstIds).toHaveLength(3);
    expect(secondIds).toHaveLength(3);
    expect(secondIds.some((id) => firstIds.includes(id))).toBe(false);

    render(
      <QuickMoodPickBar items={stagePool} groups={[makeGroupMeta('ive')]} scopeKey="ive" />
    );
    fireEvent.click(screen.getByTestId('mood-pick-stage'));
    const strip = screen.getByTestId('mood-pick-strip');
    const links1 = Array.from(strip.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(links1).toHaveLength(3);
    expect(links1.every((href) => href?.startsWith('https://www.youtube.com/watch?v='))).toBe(
      true
    );

    const savedRing = JSON.parse(
      window.sessionStorage.getItem(RECENT_PICKS_STORAGE_KEY) ?? '[]'
    ) as string[];
    expect(savedRing).toHaveLength(3);

    fireEvent.click(screen.getByTestId('mood-shuffle-btn'));
    const links2 = Array.from(screen.getByTestId('mood-pick-strip').querySelectorAll('a')).map(
      (a) => a.getAttribute('href')
    );
    expect(links2).toHaveLength(3);
    expect(links2.some((href) => links1.includes(href))).toBe(false);
  });

  it('4. ShortsVerticalRail renders 9:16 cards and StageProgramView separates longform vs shorts', () => {
    const groupMeta = makeGroupMeta('ive');
    const bundle = makeMockBundle();

    const { unmount } = render(
      <ShortsVerticalRail
        items={[bundle.catalog.videos[1]]}
        groups={[groupMeta]}
      />
    );
    const shortCard = screen.getByTestId('short-card-vidShort001');
    expect(shortCard.innerHTML).toContain('aspect-[9/16]');
    expect(shortCard.querySelector('a')?.getAttribute('href')).toBe(
      'https://www.youtube.com/watch?v=vidShort001'
    );
    unmount();

    render(
      <StageProgramView
        groupId="ive"
        groupMeta={groupMeta}
        bundle={bundle}
        archive={null}
        loadingArchive={false}
        groups={[groupMeta]}
        onOpenEpisodeDrawer={vi.fn()}
      />
    );

    // Default longform hides Shorts
    expect(screen.getByTestId('stages-video-grid').textContent).toContain('REBEL HEART 인기가요');
    expect(screen.getByTestId('stages-video-grid').textContent).not.toContain('챌린지 #Shorts');

    // Switching to shorts renders 9:16 vertical rail
    fireEvent.click(screen.getByTestId('stage-format-shorts'));
    expect(screen.getByTestId('stages-shorts-rail')).toBeTruthy();
    expect(screen.getByTestId('short-card-vidShort001')).toBeTruthy();
  });

  it('5. EraDiscographyView renders X-axis ChronicleTimeline, clickable tracklist, music show wins, fanchant/encore links, and real era photos', () => {
    const groupMeta = makeGroupMeta('ive');
    const bundle = makeMockBundle();
    const onJumpToStagesForEra = vi.fn();

    render(
      <EraDiscographyView
        groupId="ive"
        bundle={bundle}
        archive={null}
        groups={[groupMeta]}
        onOpenPhoto={vi.fn()}
        onJumpToStagesForEra={onJumpToStagesForEra}
      />
    );

    const timeline = screen.getByTestId('chronicle-timeline');
    expect(timeline.textContent).toContain('음방 11관왕');
    expect(timeline.textContent).toContain('JP');

    // Fanchant & Encore direct YouTube handoffs
    expect(screen.getByTestId('era-fanchant-link').getAttribute('href')).toBe(
      'https://www.youtube.com/watch?v=vidChant001'
    );
    expect(screen.getByTestId('era-encore-link').getAttribute('href')).toBe(
      'https://www.youtube.com/watch?v=vidEncore01'
    );

    // Real era photos from photosPreview
    expect(screen.getByTestId('era-photos-section').textContent).toContain(
      'IVE EMPATHY 안유진 공식 컨셉 포토'
    );

    // Clicking a B-side track filters StageProgramView for that era + track query
    fireEvent.click(screen.getByTestId('era-track-1'));
    expect(onJumpToStagesForEra).toHaveBeenCalledWith('ive_empathy', 'FLU');
  });

  it('6. ChemistryMatrixSection displays unit two-shots & duo videos, and MemberDetailPage renders IZ*ONE <-> IVE crossover link', () => {
    const iveMeta = makeGroupMeta('ive');
    const izoneMeta = makeGroupMeta('izone');
    const bundle = makeMockBundle();
    const onNavigateCrossGroupMember = vi.fn();

    render(
      <ChemistryMatrixSection
        groupId="ive"
        groupMeta={iveMeta}
        bundle={bundle}
        archive={null}
        pairs={bundle.roadmap.chemistry_pairs}
        groups={[iveMeta, izoneMeta]}
        onNavigateMember={vi.fn()}
        onOpenPhoto={vi.fn()}
      />
    );

    expect(screen.getByTestId('chemistry-unit-photos').textContent).toContain(
      '안녕즈 안유진 장원영 유닛 화보 컷'
    );
    expect(screen.getByTestId('chemistry-duo-videos').textContent).toContain(
      '안유진 장원영 안녕즈 자체 예능 하이라이트'
    );

    cleanup();

    render(
      <MemberDetailPage
        groupId="ive"
        memberId="yujin"
        groupMeta={iveMeta}
        bundle={bundle}
        archive={null}
        groups={[iveMeta, izoneMeta]}
        isBias={false}
        onToggleBias={vi.fn()}
        onBack={vi.fn()}
        onNavigateMember={vi.fn()}
        onNavigateCrossGroupMember={onNavigateCrossGroupMember}
        onOpenPhoto={vi.fn()}
      />
    );

    const crossBtn = screen.getByTestId('cross-group-member-link');
    expect(crossBtn.textContent).toContain('IZ*ONE');
    fireEvent.click(crossBtn);
    expect(onNavigateCrossGroupMember).toHaveBeenCalledWith('izone', 'izone_yujin');
  });

  it('7. ArtistHub de-duplicates trending rail & shows real_photo_count; ArchiveTermsView shows thumbs + MM:SS; SearchModal indexes album tracks & gallery photos', () => {
    const iveMeta = makeGroupMeta('ive');
    const bundle = makeMockBundle();
    window.localStorage.setItem(
      'idolflix_pinned_biases_v1',
      JSON.stringify([{ groupId: 'ive', memberId: 'yujin' }])
    );

    const hub: HubIndex = {
      hero_candidates: [],
      themed_rails: [
        {
          rail_id: 'vocals',
          title_ko: '라이브 보컬 명장면',
          subtitle_ko: '실력파 무대 모음',
          items: [
            {
              id: 'vidStage001',
              video_id: 'vidStage001',
              group_id: 'ive',
              era_id: 'ive_empathy',
              category: 'stage_perf',
              title_ko: 'IVE - REBEL HEART 인기가요 무대',
              channel_name: 'IVE',
              published_at: '2026-02-15',
              duration_sec: 215,
              view_count: 500000,
              featured_members: ['yujin', 'wonyoung'],
              thumbnail_url: 'https://i.ytimg.com/vi/vidStage001/hqdefault.jpg',
              hq_thumbnail_url: 'https://i.ytimg.com/vi/vidStage001/maxresdefault.jpg',
            },
          ],
        },
      ],
      latest_uploads: [],
      trending_velocity: [],
      trending_keywords: [],
    };

    render(
      <ArtistHub
        groups={[iveMeta]}
        hub={hub}
        syncMeta={null}
        loadedGroups={{ ive: bundle }}
        onEnterGroup={vi.fn()}
        onNavigateMember={vi.fn()}
        onOpenPhoto={vi.fn()}
      />
    );

    expect(screen.queryByTestId('hub-trending-velocity')).toBeNull();
    expect(screen.getByTestId('hub-themed-rail-vocals').textContent).toContain('라이브 보컬 명장면');
    expect(screen.getByTestId('hub-bias-strip').textContent).toContain('포토 184장');

    cleanup();

    render(
      <ArchiveTermsView
        groupId="ive"
        groupMeta={iveMeta}
        bundle={bundle}
        onOpenPhoto={vi.fn()}
      />
    );

    const glossaryRow = screen.getByTestId('archive-term-g-annyeongz');
    expect(glossaryRow.querySelector('img')).not.toBeNull();
    expect(glossaryRow.textContent).toContain('YouTube 1:30 지점 재생');
    expect(glossaryRow.querySelector('a')?.getAttribute('href')).toBe(
      'https://www.youtube.com/watch?v=vidDuo00001&t=90s'
    );

    cleanup();

    const onNavigateGroupTab = vi.fn();
    const loadedGallery: GroupPhotoGallery = {
      group_id: 'ive',
      total_count: 1,
      real_photo_count: 1,
      counts_by_member: { yujin: 1 },
      counts_by_category: { editorial_press: 1 },
      items: [
        makeGalleryPhoto({
          id: 'g-vogue-01',
          title_ko: '안유진 보그 화보 단독 컷',
          photo_type: 'editorial_magazine',
        }),
      ],
    };

    const { rerender } = render(
      <SearchModal
        isOpen
        query="FLU"
        onQueryChange={vi.fn()}
        onClose={vi.fn()}
        groups={[iveMeta]}
        loadedGroups={{ ive: bundle }}
        loadedPhotoGalleries={{ ive: loadedGallery }}
        onEnsureGroupLoaded={vi.fn(async () => bundle)}
        onNavigateMember={vi.fn()}
        onNavigateGroupTab={onNavigateGroupTab}
      />
    );

    fireEvent.click(screen.getByTestId('search-hit-track:ive:ive_empathy:flu'));
    expect(onNavigateGroupTab).toHaveBeenCalledWith('ive', 'stages', 'FLU');

    rerender(
      <SearchModal
        isOpen
        query="보그"
        onQueryChange={vi.fn()}
        onClose={vi.fn()}
        groups={[iveMeta]}
        loadedGroups={{ ive: bundle }}
        loadedPhotoGalleries={{ ive: loadedGallery }}
        onEnsureGroupLoaded={vi.fn(async () => bundle)}
        onNavigateMember={vi.fn()}
        onNavigateGroupTab={onNavigateGroupTab}
      />
    );
    expect(screen.getByTestId('search-hit-photo:ive:g-vogue-01')).toBeTruthy();
  });

  it('8. Header shows pinned bias pill on mobile and PhotoLightbox supports touch swipe + zoom toggle', () => {
    const iveMeta = makeGroupMeta('ive');
    render(
      <Header
        activeGroupId={null}
        groups={[iveMeta]}
        pinnedBiases={[
          {
            groupId: 'ive',
            memberId: 'yujin',
            nameKo: '안유진',
            portraitPath: 'media/ive/members/yujin/avatar.jpg',
          },
        ]}
        onNavigateHub={vi.fn()}
        onNavigateGroup={vi.fn()}
        onNavigateMember={vi.fn()}
        onOpenSearch={vi.fn()}
      />
    );

    const biasStrip = screen.getByTestId('header-bias-strip');
    expect(biasStrip.className).not.toContain('hidden');
    expect(screen.getByTestId('header-bias-ive-yujin')).toBeTruthy();

    cleanup();

    const photos: PhotoItem[] = [
      {
        photo_id: 'p1',
        group_id: 'ive',
        kind: 'member',
        member_ids: ['yujin'],
        title_ko: '사진 1',
        date_label: '2026.02.01',
        width: 1600,
        height: 2000,
        src: 'media/ive/p1.jpg',
        source_name: 'Official',
      },
      {
        photo_id: 'p2',
        group_id: 'ive',
        kind: 'member',
        member_ids: ['wonyoung'],
        title_ko: '사진 2',
        date_label: '2026.02.02',
        width: 1600,
        height: 2000,
        src: 'media/ive/p2.jpg',
        source_name: 'Official',
      },
    ];
    const onChangeIndex = vi.fn();

    render(
      <PhotoLightbox
        photos={photos}
        activeIndex={0}
        groups={[iveMeta]}
        onClose={vi.fn()}
        onChangeIndex={onChangeIndex}
      />
    );

    const stage = screen.getByTestId('lightbox-stage');
    fireEvent.touchStart(stage, {
      touches: [{ clientX: 220, clientY: 120 }],
    });
    fireEvent.touchEnd(stage, {
      changedTouches: [{ clientX: 120, clientY: 124 }],
    });
    expect(onChangeIndex).toHaveBeenCalledWith(1);

    const zoomBtn = screen.getByTestId('lightbox-zoom-btn');
    expect(zoomBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(zoomBtn);
    expect(zoomBtn.getAttribute('aria-pressed')).toBe('true');
  });

  it('9. ArtistHub and GroupFeedView exclude vertical Shorts from 16:9 grids and render dedicated 9:16 Shorts rails', () => {
    const iveMeta = makeGroupMeta('ive');
    const bundle = makeMockBundle();

    // Verify isShortVideoItem detects both explicit Shorts and RSS duration=0 casual Shorts
    expect(
      isShortVideoItem({
        title_ko: '넌 나의 vvip #KiiiKiii #키키',
        duration_sec: 13,
        is_short: true,
        category: 'shorts_challenge',
      })
    ).toBe(true);
    expect(
      isShortVideoItem({
        title_ko: 'soy origamiiii',
        duration_sec: 0,
        is_short: false,
        category: 'behind_live',
      })
    ).toBe(true);
    expect(
      isShortVideoItem({
        title_ko: 'Lucky 2027 is all yours #LuckyGirlSyndrome #ILLIT #아일릿',
        duration_sec: 0,
        is_short: false,
        category: 'behind_live',
      })
    ).toBe(true);
    expect(
      isShortVideoItem({
        title_ko: '[IVE ON] PUBG UNITED 2026 BEHIND',
        duration_sec: 0,
        is_short: false,
        category: 'behind_live',
      })
    ).toBe(false);

    const hub: HubIndex = {
      generated_at: '2026-12-31T00:00:00Z',
      hero_candidates: [],
      latest_uploads: [
        {
          id: 'horiz001',
          video_id: 'horiz001',
          group_id: 'ive',
          era_id: 'ive_empathy',
          category: 'stage_perf',
          program_tag: '쇼! 음악중심',
          title_ko: '[2026 MBC 가요대제전] IVE - REBEL HEART',
          channel_name: 'MBCkpop',
          published_at: '2026-12-31',
          duration_sec: 220,
          view_count: 300000,
          featured_members: ['yujin'],
          is_short: false,
          thumbnail_url: 'https://i.ytimg.com/vi/horiz001/hqdefault.jpg',
          hq_thumbnail_url: 'https://i.ytimg.com/vi/horiz001/maxresdefault.jpg',
        },
        {
          id: 'shortVv1',
          video_id: 'shortVv1',
          group_id: 'ive',
          era_id: 'ive_empathy',
          category: 'shorts_challenge',
          program_tag: '쇼츠',
          title_ko: '넌 나의 vvip #IVE',
          channel_name: 'IVE',
          published_at: '2026-12-31',
          duration_sec: 13,
          view_count: 95000,
          featured_members: ['wonyoung'],
          is_short: true,
          thumbnail_url: 'https://i.ytimg.com/vi/shortVv1/hqdefault.jpg',
          hq_thumbnail_url: 'https://i.ytimg.com/vi/shortVv1/maxresdefault.jpg',
        },
        {
          id: 'shortRss1',
          video_id: 'shortRss1',
          group_id: 'ive',
          era_id: 'ive_empathy',
          category: 'behind_live',
          program_tag: '예능 · 비하인드',
          title_ko: 'soy origamiiii',
          channel_name: 'IVE',
          published_at: '2026-12-30',
          duration_sec: 0,
          view_count: 360000,
          featured_members: [],
          is_short: false,
          thumbnail_url: 'https://i.ytimg.com/vi/shortRss1/hqdefault.jpg',
          hq_thumbnail_url: 'https://i.ytimg.com/vi/shortRss1/maxresdefault.jpg',
        },
      ],
      trending_velocity: [],
      themed_rails: [],
    };

    render(
      <ArtistHub
        groups={[iveMeta]}
        hub={hub}
        syncMeta={null}
        loadedGroups={{ ive: bundle }}
        onEnterGroup={vi.fn()}
        onNavigateMember={vi.fn()}
        onOpenPhoto={vi.fn()}
      />
    );

    const hubGrid = screen.getByTestId('hub-latest-grid');
    expect(hubGrid.textContent).toContain('[2026 MBC 가요대제전] IVE - REBEL HEART');
    expect(hubGrid.textContent).not.toContain('넌 나의 vvip');
    expect(hubGrid.textContent).not.toContain('soy origamiiii');

    const hubShortsRail = screen.getByTestId('hub-shorts-rail');
    expect(hubShortsRail.textContent).toContain('넌 나의 vvip');
    expect(hubShortsRail.textContent).toContain('soy origamiiii');

    cleanup();

    const feedBundle: GroupBundle = {
      ...bundle,
      liveFeed: {
        group_id: 'ive',
        synced_at: '2026-12-31T00:00:00Z',
        latest_uploads: [
          {
            video_id: 'feedHoriz1',
            group_id: 'ive',
            title_ko: '[IVE ON] PUBG UNITED 2026 BEHIND',
            channel_name: 'IVE',
            published_at: '2026-12-30',
            duration_sec: 0,
            view_count: 101044,
            category: 'behind_live',
            is_short: false,
            thumbnail_url: 'https://i.ytimg.com/vi/feedHoriz1/hqdefault.jpg',
            hq_thumbnail_url: 'https://i.ytimg.com/vi/feedHoriz1/maxresdefault.jpg',
          },
          {
            video_id: 'feedShort1',
            group_id: 'ive',
            title_ko: 'soy origamiiii',
            channel_name: 'IVE',
            published_at: '2026-12-30',
            duration_sec: 0,
            view_count: 368131,
            category: 'behind_live',
            is_short: false,
            thumbnail_url: 'https://i.ytimg.com/vi/feedShort1/hqdefault.jpg',
            hq_thumbnail_url: 'https://i.ytimg.com/vi/feedShort1/maxresdefault.jpg',
          },
        ],
        trending_velocity: [],
        top_viewed: [],
        trending_keywords: [],
      },
    };

    render(
      <GroupFeedView
        groupId="ive"
        groupMeta={iveMeta}
        bundle={feedBundle}
        archive={null}
        groups={[iveMeta]}
        syncMeta={null}
        onSwitchTab={vi.fn()}
        onNavigateMember={vi.fn()}
        onKeywordJump={vi.fn()}
      />
    );

    const feedGrid = screen.getByTestId('feed-main-grid');
    expect(feedGrid.textContent).toContain('[IVE ON] PUBG UNITED 2026 BEHIND');
    expect(feedGrid.textContent).not.toContain('soy origamiiii');
    expect(screen.getByTestId('feed-shorts-rail').textContent).toContain('soy origamiiii');
  });

  it('10. EpisodeDrawer uses sequential #01..#05 playlist numbering without contradicting TEASER/EP.0/multi-season titles', () => {
    const episodes: IdolVideo[] = [
      makeVideo({
        video_id: 'iveTeaser1',
        title_ko: '1,2,3 IVE TEASER #1',
        published_at: '2021-12-02',
        duration_sec: 240,
      }),
      makeVideo({
        video_id: 'iveTeaser2',
        title_ko: '1,2,3 IVE TEASER #2',
        published_at: '2021-12-06',
        duration_sec: 185,
      }),
      makeVideo({
        video_id: 'iveEp00000',
        title_ko: '1,2,3 IVE EP.0',
        published_at: '2021-12-09',
        duration_sec: 720,
      }),
      makeVideo({
        video_id: 'iveReact01',
        title_ko: '1,2,3 IVE Reaction',
        published_at: '2021-12-10',
        duration_sec: 610,
      }),
      makeVideo({
        video_id: 'iveS1Ep001',
        title_ko: '1,2,3 IVE 시즌 1 EP.1',
        published_at: '2021-12-13',
        duration_sec: 1409,
        episode_index: 1,
      }),
    ];
    const series: SelfVarietySeries = {
      series_id: '123_ive',
      group_id: 'ive',
      title_ko: '1,2,3 IVE',
      summary_ko: '아이브 공식 자체 예능',
      official_playlist_id: 'PLPhtNKiHTFypb16Xu0dxP8BHOHQ1bdxTa',
      starter_video_id: 'iveTeaser1',
      episode_video_ids: episodes.map((e) => e.video_id),
    };

    render(
      <EpisodeDrawer
        isOpen
        series={series}
        episodes={episodes}
        groupId="ive"
        onClose={vi.fn()}
      />
    );

    expect(screen.getByTestId('episode-order-1').textContent).toBe('#01 · 4:00 · 2021.12.02');
    expect(screen.getByTestId('episode-order-2').textContent).toBe('#02 · 3:05 · 2021.12.06');
    expect(screen.getByTestId('episode-order-3').textContent).toBe('#03 · 12:00 · 2021.12.09');
    expect(screen.getByTestId('episode-order-4').textContent).toBe('#04 · 10:10 · 2021.12.10');
    expect(screen.getByTestId('episode-order-5').textContent).toBe('#05 · 23:29 · 2021.12.13');
    expect(screen.getByTestId('episode-order-1').textContent).not.toContain('EP.');
    expect(screen.getByTestId('episode-order-5').textContent).not.toContain('EP.');
  });
});
