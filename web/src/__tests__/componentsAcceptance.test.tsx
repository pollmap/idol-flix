import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  FancamItem,
  GalleryPhotoItem,
  GroupBundle,
  GroupConceptSets,
  GroupId,
  GroupMeta,
  GroupPhotoGallery,
  HubIndex,
  IdolVideo,
  MemberDetailProfile,
  PhotoItem,
  SearchIndexEntry,
  SelfVarietySeries,
} from '../types/idol';
import { clearIdolCache, setSearchIndexForTest } from '../lib/idolDataLoader';
import { buildResilientPhotoCandidates } from '../lib/visualResolver';
import { mergeGroupPhotoGallery } from '../lib/photoGalleryUtils';
import { ArtistHub } from '../components/ArtistHub';
import { ArchiveTermsView } from '../components/ArchiveTermsView';
import { buildThumbnailCandidateList } from '../components/ThumbnailImage';
import { EpisodeDrawer } from '../components/EpisodeDrawer';
import { EraDiscographyView } from '../components/EraDiscographyView';
import { GroupFeedView } from '../components/GroupFeedView';
import { MembersOverviewView } from '../components/MembersOverviewView';
import { PhotoGalleryView } from '../components/PhotoGalleryView';
import { PhotoLightbox } from '../components/PhotoLightbox';
import { MemberDetailPage } from '../components/MemberDetailPage';
import { FancamArchiveView } from '../components/FancamArchiveView';
import { SearchModal } from '../components/SearchModal';
import { StageProgramView } from '../components/StageProgramView';

function makeMockGroupMeta(gid: GroupId = 'kiiikiii'): GroupMeta {
  return {
    group_id: gid,
    agency_id: 'starship',
    generation: '5th',
    is_anchor: true,
    debut_date: '2025-03-24',
    years_label: '2025–2026',
    title_ko: '키키 (KiiiKiii)',
    short_title: '키키',
    title_en: 'KiiiKiii',
    fandom_name: '티키 (TiiiKiii)',
    lightstick_name: 'KiiiKiii 공식 응원봉',
    accent_color: '#F28B9E',
    logo_path: 'brand/kiiikiii.png',
    summary_ko: '스타쉽 엔터테인먼트 소속 5인조 걸그룹',
    members: [
      {
        member_id: 'jiyu',
        name_ko: '지유',
        name_en: 'JIYU',
        birth_year: 2006,
        position_ko: '리더 · 보컬',
        nicknames: ['지유리더'],
        signature_hook_ko: '맑은 음색과 단단한 리더십',
        portrait_path: 'media/kiiikiii/members/jiyu/avatar.jpg',
      },
      {
        member_id: 'leesol',
        name_ko: '이솔',
        name_en: 'LEESOL',
        birth_year: 2005,
        position_ko: '보컬 · 래퍼',
        nicknames: ['솔'],
        signature_hook_ko: '독보적인 톤과 무대 장악력',
        portrait_path: 'media/kiiikiii/members/leesol/avatar.jpg',
      },
    ],
    platform_ecosystem: [],
    video_count: 10,
    era_count: 2,
    glossary_count: 2,
    self_variety_series_count: 1,
    category_counts: {
      self_variety: 2,
      mv_concept: 2,
      stage_perf: 2,
      live_vocal: 1,
      guest_variety: 1,
      behind_live: 1,
      meme_viral: 0,
      shorts_challenge: 1,
    },
  };
}

function makeEpisode(idx: number): IdolVideo {
  const vid = `kikiEP${String(idx).padStart(5, '0')}`;
  return {
    video_id: vid,
    group_id: 'kiiikiii',
    era_id: 'uncut-gem',
    category: 'self_variety',
    availability: 'official_full',
    program_tag: '자체 예능',
    title_ko: `키키팡팡 EP.${idx} 캠핑 특집`,
    channel_id: 'UCaHwGJXFb28TekZMf7iFg5Q',
    channel_name: 'KiiiKiii',
    published_at: `2026-06-${String(((idx - 1) % 28) + 1).padStart(2, '0')}`,
    duration_sec: 1140 + idx * 10,
    view_count: 120000 + idx * 500,
    series_id: 'kikipangpang',
    series_title_ko: '키키팡팡 (KikiPangPang)',
    episode_index: idx,
    featured_members: ['jiyu', 'leesol'],
    tags: ['키키팡팡'],
    summary_ko: `키키팡팡 ${idx}화`,
    thumbnail_url: `https://i.ytimg.com/vi/${vid}/maxresdefault.jpg`,
    hq_thumbnail_url: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
  };
}

function makeMockPhotos(): PhotoItem[] {
  return [
    {
      photo_id: 'kiii-jiyu-01',
      group_id: 'kiiikiii',
      kind: 'member',
      member_ids: ['jiyu'],
      era_id: 'uncut-gem',
      title_ko: '지유 2026 쇼케이스 포토콜',
      caption_ko: '2026년 11월 미디어 쇼케이스',
      date_label: '2026.11.15',
      width: 1600,
      height: 2000,
      src: 'media/kiiikiii/members/jiyu/01.jpg',
      download_filename: 'kiiikiii_jiyu_2026_01.jpg',
      source_name: 'Wikimedia Commons',
      source_url: 'https://commons.wikimedia.org/wiki/File:Example.jpg',
      license: 'CC BY 4.0',
    },
    {
      photo_id: 'kiii-jiyu-02',
      group_id: 'kiiikiii',
      kind: 'member',
      member_ids: ['jiyu'],
      era_id: 'uncut-gem',
      title_ko: '지유 2026 음악방송 퇴근길',
      caption_ko: '2026년 10월 포토',
      date_label: '2026.10.02',
      width: 1440,
      height: 1800,
      src: 'media/kiiikiii/members/jiyu/02.jpg',
      download_filename: 'kiiikiii_jiyu_2026_02.jpg',
      source_name: 'Official Press',
    },
  ];
}

function makeMockFancams(): FancamItem[] {
  return [
    {
      video_id: 'fcJiyuSbs01',
      group_id: 'kiiikiii',
      member_id: 'jiyu',
      fancam_type: '직캠',
      broadcast_show: '인기가요',
      program_tag: '인기가요',
      song_title: 'I DO ME',
      era_id: 'uncut-gem',
      title_ko: '[안방1열 직캠4K] 키키 지유 - I DO ME',
      channel_name: 'SBS KPOP',
      published_at: '2026-11-10',
      duration_sec: 195,
      view_count: 250000,
      thumbnail_url: 'https://i.ytimg.com/vi/fcJiyuSbs01/maxresdefault.jpg',
      hq_thumbnail_url: 'https://i.ytimg.com/vi/fcJiyuSbs01/hqdefault.jpg',
    },
    {
      video_id: 'fcJiyuM2002',
      group_id: 'kiiikiii',
      member_id: 'jiyu',
      fancam_type: '입덕직캠',
      broadcast_show: '엠카운트다운',
      program_tag: '엠카운트다운',
      song_title: 'BTG',
      era_id: 'btg-era',
      title_ko: '[입덕직캠] 키키 지유 직캠 4K BTG',
      channel_name: 'M2',
      published_at: '2026-12-01',
      duration_sec: 202,
      view_count: 420000,
      thumbnail_url: 'https://i.ytimg.com/vi/fcJiyuM2002/maxresdefault.jpg',
      hq_thumbnail_url: 'https://i.ytimg.com/vi/fcJiyuM2002/hqdefault.jpg',
    },
    {
      video_id: 'fcLeesolKbs',
      group_id: 'kiiikiii',
      member_id: 'leesol',
      fancam_type: '페이스캠',
      broadcast_show: '뮤직뱅크',
      program_tag: '뮤직뱅크',
      song_title: 'I DO ME',
      era_id: 'uncut-gem',
      title_ko: '[K-Choreo 8K] 키키 이솔 직캠 - I DO ME',
      channel_name: 'KBS Kpop',
      published_at: '2026-11-08',
      duration_sec: 190,
      view_count: 180000,
      thumbnail_url: 'https://i.ytimg.com/vi/fcLeesolKbs/maxresdefault.jpg',
      hq_thumbnail_url: 'https://i.ytimg.com/vi/fcLeesolKbs/hqdefault.jpg',
    },
  ];
}

function makeMockBundle(): GroupBundle {
  const groupMeta = makeMockGroupMeta('kiiikiii');
  const jiyuDetail: MemberDetailProfile = {
    member_id: 'jiyu',
    name_ko: '지유',
    name_en: 'JIYU',
    full_name_ko: '서지유',
    full_name_hanja: '徐知裕',
    birth_date: '2006-05-14',
    birth_year: 2006,
    birth_place: '부산광역시',
    nationality: '대한민국',
    height_cm: 165,
    blood_type: 'O',
    mbti: 'ENFP',
    position_ko: '리더 · 보컬',
    education: '서울공연예술고등학교',
    agency_role_note: '스타쉽 엔터테인먼트 소속 KiiiKiii 리더',
    portrait_path: 'media/kiiikiii/members/jiyu/avatar.jpg',
    hero_photo_path: 'media/kiiikiii/members/jiyu/01.jpg',
    nicknames: ['지유리더', '서리더'],
    signature_hook_ko: '안정적인 라이브 보컬과 팀을 이끄는 리더십',
    vocal_performance_note_ko: '중저음부터 고음까지 흔들림 없는 라이브 보컬을 소화합니다.',
    variety_character_note_ko: '자체 예능 키키팡팡에서 빠른 상황 판단과 유쾌한 리액션을 보여줍니다.',
    solo_highlights: [
      {
        video_id: 'soloJiyu001',
        title_ko: '지유 - 리무진서비스 라이브',
        note_ko: '어쿠스틱 편곡 라이브 무대',
        category: 'live_vocal',
        published_at: '2026-10-15',
      },
    ],
    career_milestones: [
      { date: '2025-03-24', title_ko: 'KiiiKiii 미니 1집 UNCUT GEM 데뷔', note_ko: '타이틀곡 I DO ME 활동' },
      { date: '2026-11-01', title_ko: '2026 컴백 쇼케이스', detail_ko: '신곡 BTG 무대 공개' },
    ],
    sources: [{ label: '위키백과', url: 'https://ko.wikipedia.org/wiki/KiiiKiii' }],
  };

  return {
    group_id: 'kiiikiii',
    meta: groupMeta,
    catalog: {
      group_id: 'kiiikiii',
      videos: [makeEpisode(1), makeEpisode(2)],
      self_variety_series: [],
    },
    eras: [
      {
        era_id: 'uncut-gem',
        group_id: 'kiiikiii',
        title_ko: 'UNCUT GEM',
        title_track: 'I DO ME',
        release_date: '2025-03-24',
        era_type: 'debut',
        concept_summary_ko: '데뷔 미니 앨범',
        highlight_note_ko: '청량한 5인조 하모니',
        key_video_ids: ['kikiEP00001'],
      },
      {
        era_id: 'btg-era',
        group_id: 'kiiikiii',
        title_ko: 'BTG',
        title_track: 'BTG',
        release_date: '2026-11-01',
        era_type: 'single',
        concept_summary_ko: '2026년 하반기 신곡',
        highlight_note_ko: '파워풀한 퍼포먼스',
        key_video_ids: ['fcJiyuM2002'],
      },
    ],
    members: [jiyuDetail],
    fancams: {
      group_id: 'kiiikiii',
      total_count: 3,
      items: makeMockFancams(),
    },
    photos: {
      group_id: 'kiiikiii',
      total_count: 2,
      items: makeMockPhotos(),
    },
    liveFeed: null,
    roadmap: {
      group_id: 'kiiikiii',
      chemistry_pairs: [
        {
          pair_id: 'jiyu-leesol',
          pair_name_ko: '유솔즈',
          member_ids: ['jiyu', 'leesol'],
          tagline_ko: '맏언니 라인의 안정적인 케미',
          description_ko: '무대와 예능에서 서로 호흡을 맞추는 조합',
          highlight_video_id: 'kikiEP00001',
        },
      ],
    },
    glossary: [],
  };
}

afterEach(() => {
  cleanup();
  clearIdolCache();
  vi.restoreAllMocks();
});

describe('Component Black-Box Acceptance Suite', () => {
  it('EpisodeDrawer renders clean episode list + single "YouTube에서 전체 재생" without dev jargon', () => {
    const episodes = [makeEpisode(1), makeEpisode(2), makeEpisode(3)];
    const series: SelfVarietySeries = {
      series_id: 'kikipangpang',
      group_id: 'kiiikiii',
      title_ko: '키키팡팡 (KikiPangPang)',
      summary_ko: '키키 멤버들의 공식 자체 예능 시리즈',
      starter_video_id: episodes[0].video_id,
      episode_video_ids: episodes.map((e) => e.video_id),
    };

    const onClose = vi.fn();

    render(
      <EpisodeDrawer
        isOpen
        series={series}
        episodes={episodes}
        groupId="kiiikiii"
        onClose={onClose}
      />
    );

    const drawer = screen.getByTestId('episode-drawer');
    const text = drawer.textContent ?? '';
    expect(text).toContain('키키팡팡 (KikiPangPang)');
    expect(text).toContain('총 3화');
    expect(text).toContain('EP.1');
    expect(text).toContain('EP.2');
    expect(text).toContain('EP.3');
    expect(text).toContain('링크 복사');

    const playAllLinks = screen.getAllByRole('link', { name: /YouTube에서 전체 재생/ });
    expect(playAllLinks).toHaveLength(1);
    expect(playAllLinks[0].getAttribute('href')).toContain('youtube.com/watch_videos');

    for (const jargon of [
      'Level 2',
      '배치 재생 큐',
      '50편 단위 분할',
      '큐 실행',
      'URL 모드',
      'Video ID 복사',
      '원클릭 ID',
    ]) {
      expect(text).not.toContain(jargon);
    }

    // Every episode links directly to YouTube watch page (zero inline embed)
    const ep2Link = screen.getByTestId(`episode-item-${episodes[1].video_id}`);
    expect(ep2Link.tagName).toBe('A');
    expect(ep2Link.getAttribute('href')).toBe(
      `https://www.youtube.com/watch?v=${episodes[1].video_id}`
    );
    expect(ep2Link.getAttribute('target')).toBe('_blank');
    expect(ep2Link.getAttribute('rel')).toContain('noopener');
  });

  it('EpisodeDrawer splits >50 episodes into simple "1–50화 재생" / "51–55화 재생" links without dev jargon', () => {
    const manyEpisodes = Array.from({ length: 55 }, (_, i) => makeEpisode(i + 1));
    const series: SelfVarietySeries = {
      series_id: 'kikipangpang-full',
      group_id: 'kiiikiii',
      title_ko: '키키팡팡 전체 시즌',
      summary_ko: '55화 모음',
      starter_video_id: manyEpisodes[0].video_id,
      episode_video_ids: manyEpisodes.map((e) => e.video_id),
    };

    render(
      <EpisodeDrawer
        isOpen
        series={series}
        episodes={manyEpisodes}
        groupId="kiiikiii"
        onClose={vi.fn()}
      />
    );

    const text = screen.getByTestId('episode-drawer').textContent ?? '';
    expect(text).toContain('1–50화 재생');
    expect(text).toContain('51–55화 재생');
    expect(text).not.toContain('배치 재생 큐');
    expect(text).not.toContain('50편 단위 분할');
  });

  it('PhotoLightbox renders resolution, metadata, navigation, and triggers download action', async () => {
    const photos = makeMockPhotos();
    const groups = [makeMockGroupMeta('kiiikiii')];
    const onChangeIndex = vi.fn();
    const onClose = vi.fn();

    const mockBlob = new Blob(['jpeg-bytes'], { type: 'image/jpeg' });
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(mockBlob, { status: 200 }));
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    const createObjectUrlMock = vi.fn(() => 'blob:mock-photo-url');
    const revokeObjectUrlMock = vi.fn();
    URL.createObjectURL = createObjectUrlMock;
    URL.revokeObjectURL = revokeObjectUrlMock;
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    try {
      render(
        <PhotoLightbox
          photos={photos}
          activeIndex={0}
          groups={groups}
          onClose={onClose}
          onChangeIndex={onChangeIndex}
        />
      );

      const lightbox = screen.getByTestId('photo-lightbox');
      expect(lightbox.textContent).toContain('1600 × 2000');
      expect(lightbox.textContent).toContain('2026.11.15');
      expect(lightbox.textContent).toContain('Wikimedia Commons (CC BY 4.0)');
      expect(lightbox.textContent).toContain('1 / 2');

      // Trigger download
      fireEvent.click(screen.getByTestId('lightbox-download-btn'));
      await waitFor(() => {
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(createObjectUrlMock).toHaveBeenCalledTimes(1);
        expect(anchorClickSpy).toHaveBeenCalledTimes(1);
      });

      // Navigate next and close
      fireEvent.click(screen.getByLabelText('다음 사진'));
      expect(onChangeIndex).toHaveBeenCalledWith(1);
      fireEvent.click(screen.getByTestId('lightbox-close-btn'));
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });

  it('MemberDetailPage renders Namuwiki profile fields, bias toggle, member photos, and fancams', () => {
    const groupMeta = makeMockGroupMeta('kiiikiii');
    const bundle = makeMockBundle();
    const onToggleBias = vi.fn();
    const onOpenPhoto = vi.fn();

    const { rerender } = render(
      <MemberDetailPage
        groupId="kiiikiii"
        memberId="jiyu"
        groupMeta={groupMeta}
        bundle={bundle}
        archive={null}
        groups={[groupMeta]}
        isBias={false}
        onToggleBias={onToggleBias}
        onBack={vi.fn()}
        onNavigateMember={vi.fn()}
        onOpenPhoto={onOpenPhoto}
      />
    );

    const page = screen.getByTestId('member-detail-kiiikiii-jiyu');
    const profileTable = screen.getByTestId('member-profile-table').textContent ?? '';
    expect(profileTable).toContain('서지유 (徐知裕)');
    expect(profileTable).toContain('2006.05.14');
    expect(profileTable).toContain('부산광역시 · 대한민국');
    expect(profileTable).toContain('리더 · 보컬');
    expect(profileTable).toContain('165cm · ENFP · O형');
    expect(profileTable).toContain('서울공연예술고등학교');
    expect(profileTable).toContain('지유리더, 서리더');

    // Bio notes & milestones (including real members.json note_ko) & source links
    expect(page.textContent).toContain('보컬 · 퍼포먼스 특징');
    expect(page.textContent).toContain('예능 · 캐릭터');
    expect(page.textContent).toContain('KiiiKiii 미니 1집 UNCUT GEM 데뷔');
    expect(page.textContent).toContain('타이틀곡 I DO ME 활동');
    expect(page.textContent).toContain('위키백과');

    // Bias toggle button
    const biasBtn = screen.getByTestId('bias-pin-btn-kiiikiii-jiyu');
    expect(biasBtn.textContent).toContain('최애 지정');
    expect(biasBtn.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(biasBtn);
    expect(onToggleBias).toHaveBeenCalledTimes(1);

    rerender(
      <MemberDetailPage
        groupId="kiiikiii"
        memberId="jiyu"
        groupMeta={groupMeta}
        bundle={bundle}
        archive={null}
        groups={[groupMeta]}
        isBias
        onToggleBias={onToggleBias}
        onBack={vi.fn()}
        onNavigateMember={vi.fn()}
        onOpenPhoto={onOpenPhoto}
      />
    );
    expect(screen.getByTestId('bias-pin-btn-kiiikiii-jiyu').textContent).toContain('내 최애');
    expect(screen.getByTestId('bias-pin-btn-kiiikiii-jiyu').getAttribute('aria-pressed')).toBe(
      'true'
    );

    // Member photos & fancams rendered
    expect(screen.getByTestId('member-photos-section').textContent).toContain('포토 (2)');
    const fancamSection = screen.getByTestId('member-fancams-section');
    expect(fancamSection.textContent).toContain('직캠 · 페이스캠 · 입덕직캠 (2)');
    expect(fancamSection.textContent).toContain('[안방1열 직캠4K] 키키 지유 - I DO ME');
    expect(fancamSection.textContent).toContain('[입덕직캠] 키키 지유 직캠 4K BTG');
  });

  it('FancamArchiveView filters by member, broadcast show, search query, and resets empty state', () => {
    const groupMeta = makeMockGroupMeta('kiiikiii');
    const bundle = makeMockBundle();

    render(
      <FancamArchiveView
        groupId="kiiikiii"
        groupMeta={groupMeta}
        bundle={bundle}
        groups={[groupMeta]}
      />
    );

    const view = screen.getByTestId('fancams-view-kiiikiii');
    expect(view.textContent).toContain('총 3편');

    // Filter by member leesol -> only 1 fancam
    fireEvent.click(screen.getByTestId('fancam-member-leesol'));
    expect(view.textContent).toContain('총 1편');
    expect(view.textContent).toContain('키키 이솔 직캠');
    expect(view.textContent).not.toContain('키키 지유');

    // Reset back to all members
    fireEvent.click(screen.getByTestId('fancam-member-all'));
    expect(view.textContent).toContain('총 3편');

    // Filter by broadcast show 인기가요 -> 1 fancam
    fireEvent.click(screen.getByTestId('fancam-broadcast-인기가요'));
    expect(view.textContent).toContain('총 1편');
    expect(view.textContent).toContain('[안방1열 직캠4K] 키키 지유 - I DO ME');
    expect(view.textContent).toContain('인기가요 · 2026.11.10 · 25만회');
    expect(view.textContent).not.toContain('키키 이솔 직캠');

    // Filter by 페이스캠 · 입덕직캠 -> matches both 엠카 입덕직캠 and 뮤직뱅크 페이스캠 (2 items)
    fireEvent.click(screen.getByTestId('fancam-broadcast-페이스캠 · 입덕직캠'));
    expect(view.textContent).toContain('총 2편');

    // Impossible query -> empty state + reset button restores all 3
    fireEvent.change(screen.getByTestId('fancam-search-input'), {
      target: { value: 'NONEXISTENT_FANCAM_XYZ' },
    });
    expect(view.textContent).toContain('선택한 조건과 일치하는 직캠이 없습니다.');
    fireEvent.click(screen.getByRole('button', { name: '필터 초기화' }));
    expect(view.textContent).toContain('총 3편');
  });

  it('SearchModal routes real search_index entries cleanly without generating vi/term%3A thumbnails', () => {
    const groupMeta = makeMockGroupMeta('kiiikiii');
    const illitMeta = makeMockGroupMeta('illit');
    const iveMeta = makeMockGroupMeta('ive');
    const izoneMeta = makeMockGroupMeta('izone');
    const groups = [groupMeta, illitMeta, iveMeta, izoneMeta];

    const entries: SearchIndexEntry[] = [
      {
        id: 'video:kiiikiii:dQw4w9WgXcQ',
        kind: 'video',
        group_id: 'kiiikiii',
        category: 'mv_concept',
        program_tag: '공식 채널',
        title_ko: 'KiiiKiii Pop Off Pop Off MV',
        channel_name: 'KiiiKiii',
        published_at: '2026-08-10',
        thumbnail_url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
        hq_thumbnail_url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg',
      },
      {
        id: 'term:illit:illit_whistle_cheering',
        kind: 'term',
        group_id: 'illit',
        title_ko: '체포하겠어 응원법',
        subtitle_ko: '아일릿 미니 5집 응원법',
        tags: ['체포하겠어'],
      },
      {
        id: 'era:ive:revive_looks',
        kind: 'era',
        group_id: 'ive',
        title_ko: 'REVIVE+ · Looks Can Kill',
        subtitle_ko: '아이브 2026 활동기',
        tags: ['BLACKHOLE'],
      },
      {
        id: 'member:izone:izone_sakura',
        kind: 'member',
        group_id: 'izone',
        title_ko: '미야와키 사쿠라 (Miyawaki Sakura)',
        subtitle_ko: '아이즈원 · 서브보컬',
        tags: ['사쿠라'],
      },
    ];
    setSearchIndexForTest(entries);

    const onClose = vi.fn();
    const onEnsureGroupLoaded = vi.fn(async () => makeMockBundle());
    const onNavigateGroupTab = vi.fn();
    const onNavigateMember = vi.fn();

    const { container, rerender } = render(
      <SearchModal
        isOpen
        query=""
        onQueryChange={vi.fn()}
        onClose={onClose}
        groups={groups}
        loadedGroups={{}}
        loadedArchives={{}}
        onEnsureGroupLoaded={onEnsureGroupLoaded}
        onNavigateGroupTab={onNavigateGroupTab}
        onNavigateMember={onNavigateMember}
      />
    );

    // Ensure non-video entries NEVER produce i.ytimg.com/vi/term%3A... or era%3A... or member%3A...
    const imgs = Array.from(container.querySelectorAll('img'));
    for (const img of imgs) {
      const src = img.getAttribute('src') ?? '';
      expect(src).not.toMatch(/\/vi\/(term|era|member)%3A/i);
    }

    // Video entry renders as direct 1-tap YouTube anchor (never in-page modal)
    const videoHit = screen.getByTestId('search-hit-video:kiiikiii:dQw4w9WgXcQ');
    expect(videoHit.tagName).toBe('A');
    expect(videoHit.getAttribute('href')).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(videoHit.getAttribute('target')).toBe('_blank');
    expect(videoHit.getAttribute('rel')).toContain('noopener');

    // Term entry routes to archive tab
    rerender(
      <SearchModal
        isOpen
        query="체포하겠어"
        onQueryChange={vi.fn()}
        onClose={onClose}
        groups={groups}
        loadedGroups={{}}
        loadedArchives={{}}
        onEnsureGroupLoaded={onEnsureGroupLoaded}
        onNavigateGroupTab={onNavigateGroupTab}
        onNavigateMember={onNavigateMember}
      />
    );
    for (const img of Array.from(container.querySelectorAll('img'))) {
      expect(img.getAttribute('src') ?? '').not.toMatch(/\/vi\/term%3A/i);
    }
    fireEvent.click(screen.getByTestId('search-hit-term:illit:illit_whistle_cheering'));
    expect(onNavigateGroupTab).toHaveBeenCalledWith('illit', 'archive', '체포하겠어 응원법');

    // Era entry routes to eras tab
    rerender(
      <SearchModal
        isOpen
        query="REVIVE"
        onQueryChange={vi.fn()}
        onClose={onClose}
        groups={groups}
        loadedGroups={{}}
        loadedArchives={{}}
        onEnsureGroupLoaded={onEnsureGroupLoaded}
        onNavigateGroupTab={onNavigateGroupTab}
        onNavigateMember={onNavigateMember}
      />
    );
    fireEvent.click(screen.getByTestId('search-hit-era:ive:revive_looks'));
    expect(onNavigateGroupTab).toHaveBeenCalledWith('ive', 'eras');

    // Member entry routes to member page
    rerender(
      <SearchModal
        isOpen
        query="사쿠라"
        onQueryChange={vi.fn()}
        onClose={onClose}
        groups={groups}
        loadedGroups={{}}
        loadedArchives={{}}
        onEnsureGroupLoaded={onEnsureGroupLoaded}
        onNavigateGroupTab={onNavigateGroupTab}
        onNavigateMember={onNavigateMember}
      />
    );
    fireEvent.click(screen.getByTestId('search-hit-member:izone:izone_sakura'));
    expect(onNavigateMember).toHaveBeenCalledWith('izone', 'izone_sakura');
  });

  it('buildThumbnailCandidateList orders maxresdefault.jpg ahead of sddefault and hqdefault even when passed as hqThumbnailUrl', () => {
    const candidates = buildThumbnailCandidateList(
      'https://i.ytimg.com/vi/abc12345678/hqdefault.jpg',
      'https://i.ytimg.com/vi/abc12345678/maxresdefault.jpg',
      'abc12345678'
    );
    expect(candidates).toEqual([
      'https://i.ytimg.com/vi/abc12345678/maxresdefault.jpg',
      'https://i.ytimg.com/vi/abc12345678/sddefault.jpg',
      'https://i.ytimg.com/vi/abc12345678/hqdefault.jpg',
    ]);
  });

  it('buildResilientPhotoCandidates expands YouTube maxresdefault into sddefault -> hqdefault and never emits mqdefault', () => {
    const ytCandidates = buildResilientPhotoCandidates(
      'https://i.ytimg.com/vi/Ej2qVY77PAo/maxresdefault.jpg'
    );
    expect(ytCandidates).toEqual([
      'https://i.ytimg.com/vi/Ej2qVY77PAo/maxresdefault.jpg',
      'https://i.ytimg.com/vi/Ej2qVY77PAo/sddefault.jpg',
      'https://i.ytimg.com/vi/Ej2qVY77PAo/hqdefault.jpg',
    ]);
    for (const url of ytCandidates) {
      expect(url).not.toContain('mqdefault');
    }
  });

  it('Unified concept switcher updates ALL member portraits together and ArtistHub renders official concept cover + brand logo', () => {
    const groupMeta = makeMockGroupMeta('kiiikiii');
    const conceptSets: GroupConceptSets = {
      group_id: 'kiiikiii',
      default_set_id: 'whykiiikiii',
      sets: [
        {
          set_id: 'whykiiikiii',
          era_id: 'whykiiikiii',
          title_ko: 'WhyKiiiKiii',
          date: '2026-08-14',
          source_note: 'Official Concept',
          group_photo_path: 'media/kiiikiii/hero.jpg',
          member_portraits: {
            jiyu: 'media/kiiikiii/concept_sets/whykiiikiii/jiyu.jpg',
            leesol: 'media/kiiikiii/concept_sets/whykiiikiii/leesol.jpg',
          },
        },
        {
          set_id: 'delulu_pack',
          era_id: 'delulu_pack',
          title_ko: 'Delulu Pack',
          date: '2026-01-20',
          source_note: 'Official Concept',
          group_photo_path: 'media/kiiikiii/concept_sets/delulu_pack/group.jpg',
          member_portraits: {
            jiyu: 'media/kiiikiii/concept_sets/delulu_pack/jiyu.jpg',
            leesol: 'media/kiiikiii/concept_sets/delulu_pack/leesol.jpg',
          },
        },
      ],
    };

    const bundle: GroupBundle = {
      ...makeMockBundle(),
      conceptSets,
    };

    render(
      <MembersOverviewView
        groupId="kiiikiii"
        groupMeta={groupMeta}
        bundle={bundle}
        isBias={() => false}
        onToggleBias={vi.fn()}
        onNavigateMember={vi.fn()}
      />
    );

    const switcher = screen.getByTestId('concept-set-switcher-kiiikiii');
    expect(switcher.textContent).toContain('WhyKiiiKiii');
    expect(switcher.textContent).toContain('Delulu Pack');

    const jiyuCard = screen.getByTestId('member-overview-card-kiiikiii-jiyu');
    const leesolCard = screen.getByTestId('member-overview-card-kiiikiii-leesol');

    // Default unified concept set applied to BOTH members simultaneously
    expect(jiyuCard.querySelector('img')?.getAttribute('src')).toContain(
      'concept_sets/whykiiikiii/jiyu.jpg'
    );
    expect(leesolCard.querySelector('img')?.getAttribute('src')).toContain(
      'concept_sets/whykiiikiii/leesol.jpg'
    );

    // Clicking Delulu Pack switches BOTH members together
    fireEvent.click(screen.getByTestId('concept-set-btn-delulu_pack'));
    expect(jiyuCard.querySelector('img')?.getAttribute('src')).toContain(
      'concept_sets/delulu_pack/jiyu.jpg'
    );
    expect(leesolCard.querySelector('img')?.getAttribute('src')).toContain(
      'concept_sets/delulu_pack/leesol.jpg'
    );

    cleanup();

    // ArtistHub uses default concept set group cover + crisp official brand logo
    const hub: HubIndex = { generated_at: '2026-12-29T15:30:00Z' };
    render(
      <ArtistHub
        groups={[groupMeta]}
        hub={hub}
        syncMeta={null}
        loadedGroups={{ kiiikiii: bundle }}
        onEnterGroup={vi.fn()}
        onNavigateMember={vi.fn()}
        onOpenPhoto={vi.fn()}
      />
    );

    const panel = screen.getByTestId('hub-artist-panel-kiiikiii');
    const imgs = Array.from(panel.querySelectorAll('img')).map((el) =>
      el.getAttribute('src') ?? ''
    );
    expect(imgs.some((src) => src.includes('media/kiiikiii/hero.jpg'))).toBe(true);
    expect(imgs.some((src) => src.includes('brand/kiiikiii.png'))).toBe(true);
  });

  it('PhotoGalleryView defaults to real photos only (excluding video_still), paginates 60/page, and filters by shot_scope & photo_type', () => {
    const groupMeta = makeMockGroupMeta('kiiikiii');
    const bundle: GroupBundle = {
      ...makeMockBundle(),
      photos: { group_id: 'kiiikiii', total_count: 0, items: [] },
    };

    const realTypes = [
      'official_concept',
      'editorial_magazine',
      'event_press',
      'stage_photo',
      'album_goods',
    ] as const;

    // 140 real photographs (80 jiyu solo/unit, 60 leesol solo) + 25 YouTube video stills
    const realItems: GalleryPhotoItem[] = Array.from({ length: 140 }, (_, i) => {
      const isJiyu = i < 80;
      const pType = realTypes[i % realTypes.length];
      const isUnit = isJiyu && i >= 60;
      return {
        id: `kiii-real-${String(i + 1).padStart(4, '0')}`,
        group_id: 'kiiikiii',
        member_ids: isUnit ? ['jiyu', 'leesol'] : [isJiyu ? 'jiyu' : 'leesol'],
        shot_scope: isUnit ? 'unit' : 'solo',
        photo_type: pType,
        category: pType === 'official_concept' ? 'official_concept' : 'editorial_press',
        era_id: i % 2 === 0 ? 'uncut-gem' : 'btg-era',
        concept_tag: i % 2 === 0 ? 'UNCUT GEM' : 'BTG',
        title_ko: `${isJiyu ? '지유' : '이솔'} 고화질 실사 포토 #${i + 1}`,
        date: `2026-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`,
        width: 1200 + (i % 5) * 100,
        height: 1600,
        aspect: 'portrait',
        thumb_url: `https://upload.wikimedia.org/wikipedia/commons/thumb/sample_${i}.jpg`,
        full_url: `https://upload.wikimedia.org/wikipedia/commons/sample_${i}.jpg`,
        source_name: 'Wikimedia Commons',
        cors_download: true,
      };
    });

    const videoStillItems: GalleryPhotoItem[] = Array.from({ length: 25 }, (_, i) => ({
      id: `kiii-yt-${String(i + 1).padStart(4, '0')}`,
      group_id: 'kiiikiii',
      member_ids: ['jiyu'],
      shot_scope: 'solo',
      photo_type: 'video_still',
      category: 'stage_fancam',
      era_id: 'btg-era',
      concept_tag: '인기가요 직캠',
      title_ko: `지유 유튜브 영상 스틸 #${i + 1}`,
      date: '2026-12-28',
      width: 1280,
      height: 720,
      aspect: 'landscape',
      thumb_url: `https://i.ytimg.com/vi/ytvid${String(i).padStart(6, '0')}/maxresdefault.jpg`,
      full_url: `https://i.ytimg.com/vi/ytvid${String(i).padStart(6, '0')}/maxresdefault.jpg`,
      source_name: 'SBS KPOP',
      cors_download: true,
    }));

    const gallery: GroupPhotoGallery = {
      group_id: 'kiiikiii',
      updated_at: '2026-12-29T17:30:00+09:00',
      total_count: 165,
      real_photo_count: 140,
      video_still_count: 25,
      counts_by_member: { jiyu: 105, leesol: 80 },
      counts_by_member_real: { jiyu: 80, leesol: 80 },
      counts_by_member_solo_real: { jiyu: 60, leesol: 60 },
      counts_by_category: { official_concept: 28, editorial_press: 112, stage_fancam: 25 },
      items: [...realItems, ...videoStillItems],
    };

    render(
      <PhotoGalleryView
        groupId="kiiikiii"
        groupMeta={groupMeta}
        bundle={bundle}
        photoGallery={gallery}
        onOpenLightbox={vi.fn()}
      />
    );

    // Default 실사 전체 excludes ALL 25 YouTube video stills (shows 140 real photos, paginated 60/page)
    expect(screen.getByTestId('photo-source-breakdown').textContent).toContain(
      '실사 포토 140장 · 영상 스틸 25장'
    );
    expect(screen.getByTestId('photo-pagination-summary').textContent).toContain(
      '총 140장 중 60장 표시'
    );
    const initialCards = Array.from(
      screen.getByTestId('photo-gallery-grid').querySelectorAll('article')
    );
    expect(initialCards).toHaveLength(60);
    for (const card of initialCards) {
      expect(card.getAttribute('data-photo-type')).not.toBe('video_still');
      expect(card.querySelector('img')?.getAttribute('src') ?? '').not.toContain('i.ytimg.com');
    }

    // Member pills display exact REAL photo counts (80 jiyu, 80 leesol including 20 unit photos)
    expect(screen.getByTestId('photo-member-jiyu').textContent).toContain('80');
    expect(screen.getByTestId('photo-member-leesol').textContent).toContain('80');

    // Click 단독 컷 (shot_scope: solo) -> drops 20 unit photos -> 120 solo real photos (60 jiyu, 60 leesol)
    fireEvent.click(screen.getByTestId('photo-scope-solo'));
    expect(screen.getByTestId('photo-pagination-summary').textContent).toContain(
      '총 120장 중 60장 표시'
    );
    expect(screen.getByTestId('photo-member-jiyu').textContent).toContain('60');

    // Reset scope to 전체 and test 60 -> 120 -> 140 pagination
    fireEvent.click(screen.getByTestId('photo-scope-all'));
    fireEvent.click(screen.getByTestId('photo-load-more-btn'));
    expect(screen.getByTestId('photo-gallery-grid').querySelectorAll('article')).toHaveLength(120);
    fireEvent.click(screen.getByTestId('photo-load-more-btn'));
    expect(screen.getByTestId('photo-gallery-grid').querySelectorAll('article')).toHaveLength(140);
    expect(screen.queryByTestId('photo-load-more-btn')).toBeNull();

    // Explicit opt-in 영상 스틸 tab shows the 25 YouTube stills
    fireEvent.click(screen.getByTestId('photo-type-video_still'));
    expect(screen.getByTestId('photo-gallery-grid').querySelectorAll('article')).toHaveLength(25);

    cleanup();

    // MemberDetailPage defaults to real photos only (80 jiyu real photos, 36/page) + 단독 컷 (60)
    render(
      <MemberDetailPage
        groupId="kiiikiii"
        memberId="jiyu"
        groupMeta={groupMeta}
        bundle={bundle}
        archive={null}
        photoGallery={gallery}
        groups={[groupMeta]}
        isBias={false}
        onToggleBias={vi.fn()}
        onBack={vi.fn()}
        onNavigateMember={vi.fn()}
        onOpenPhoto={vi.fn()}
      />
    );
    expect(screen.getByTestId('member-photo-pagination-summary').textContent).toContain(
      '총 80장 중 36장 표시'
    );
    expect(screen.getByTestId('member-photo-grid').querySelectorAll('article')).toHaveLength(36);
    fireEvent.click(screen.getByTestId('member-photo-scope-solo'));
    expect(screen.getByTestId('member-photo-pagination-summary').textContent).toContain(
      '총 60장 중 36장 표시'
    );
    fireEvent.click(screen.getByTestId('member-photo-load-more-btn'));
    expect(screen.getByTestId('member-photo-grid').querySelectorAll('article')).toHaveLength(60);
  });

  it('PhotoLightbox falls back gracefully to direct target="_blank" download link when CORS blocks blob fetch', async () => {
    const groups = [makeMockGroupMeta('kiiikiii')];
    const corsBlockedPhoto: PhotoItem = {
      photo_id: 'remote-nocors-01',
      group_id: 'kiiikiii',
      kind: 'member',
      member_ids: ['jiyu'],
      concept_tag: 'WhyKiiiKiii',
      title_ko: '지유 외부 호스트 포토',
      date_label: '2026.08.14',
      width: 1280,
      height: 720,
      src: 'https://cdn.example.com/jiyu_full.jpg',
      download_filename: 'kiiikiii_jiyu_remote.jpg',
      source_name: 'Official Press',
      cors_download: false,
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const createdLinks: HTMLAnchorElement[] = [];
    const origClick = HTMLAnchorElement.prototype.click;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      createdLinks.push(this);
    });

    try {
      render(
        <PhotoLightbox
          photos={[corsBlockedPhoto]}
          activeIndex={0}
          groups={groups}
          onClose={vi.fn()}
          onChangeIndex={vi.fn()}
        />
      );

      expect(screen.getByTestId('lightbox-concept-tag').textContent).toBe('WhyKiiiKiii');
      expect(screen.getByTestId('lightbox-shot-scope').textContent).toBe('단독 컷');
      expect(screen.getByTestId('lightbox-photo-type').textContent).toBe('행사 · 포토콜');
      const dlBtn = screen.getByTestId('lightbox-download-btn');
      expect(dlBtn.textContent).toContain('고화질 다운로드');

      fireEvent.click(dlBtn);
      await waitFor(() => {
        expect(createdLinks).toHaveLength(1);
        expect(dlBtn.textContent).toContain('새 탭에서 열림');
      });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(createdLinks[0].getAttribute('href')).toBe('https://cdn.example.com/jiyu_full.jpg');
      expect(createdLinks[0].getAttribute('target')).toBe('_blank');
      expect(createdLinks[0].getAttribute('rel')).toContain('noopener');
    } finally {
      HTMLAnchorElement.prototype.click = origClick;
    }
  });

  it('FancamArchiveView displays full "It\'s Me" song tag instead of clipped "It"', () => {
    const groupMeta = makeMockGroupMeta('illit');
    const bundle: GroupBundle = {
      ...makeMockBundle(),
      group_id: 'illit',
      fancams: {
        group_id: 'illit',
        total_count: 1,
        items: [
          {
            video_id: 'Ej2qVY77PAo',
            group_id: 'illit',
            member_id: 'jiyu',
            fancam_type: '직캠',
            broadcast_show: 'STUDIO CHOOM',
            program_tag: 'STUDIO CHOOM',
            song_title: 'It',
            era_id: 'break-even',
            title_ko: "[UNFILTERED CAM] 아일릿 민주(MINJU) 'It's Me' 4K 직캠",
            channel_name: 'STUDIO CHOOM',
            published_at: '2026-05-14',
            duration_sec: 195,
            view_count: 500000,
            thumbnail_url: 'https://i.ytimg.com/vi/Ej2qVY77PAo/maxresdefault.jpg',
            hq_thumbnail_url: 'https://i.ytimg.com/vi/Ej2qVY77PAo/hqdefault.jpg',
          },
        ],
      },
    };

    render(
      <FancamArchiveView
        groupId="illit"
        groupMeta={groupMeta}
        bundle={bundle}
        groups={[groupMeta]}
      />
    );

    const view = screen.getByTestId('fancams-view-illit');
    expect(view.textContent).toContain("직캠 · It's Me");
    expect(view.textContent).not.toContain('직캠 · It\n');
    const selectText = screen.getByTestId('fancam-era-select').textContent ?? '';
    expect(selectText).toContain("It's Me");

    // Fancam card renders as direct 1-tap YouTube watch link
    const fancamLink = view.querySelector('a[href*="youtube.com/watch?v=Ej2qVY77PAo"]');
    expect(fancamLink).toBeTruthy();
    expect(fancamLink?.getAttribute('target')).toBe('_blank');
    expect(fancamLink?.getAttribute('rel')).toContain('noopener');
  });

  it('Authentic photo sorting (최신순 · 오래된순 · 고화질순 · 공식 컨셉순), video sorting (최신순 · 인기순 · 오래된순), and 1-tap direct YouTube handoffs work across all views', () => {
    const groupMeta = makeMockGroupMeta('kiiikiii');
    const baseBundle = makeMockBundle();

    const vidOldViral: IdolVideo = {
      ...makeEpisode(1),
      video_id: 'vidOldViral',
      era_id: 'btg-era',
      title_ko: '오래된 레전드 바이럴 무대',
      published_at: '2025-03-25',
      view_count: 9_500_000,
    };
    const vidMid: IdolVideo = {
      ...makeEpisode(2),
      video_id: 'vidMidStage',
      era_id: 'btg-era',
      title_ko: '중간 시기 무대',
      published_at: '2026-06-15',
      view_count: 420_000,
    };
    const vidNewestLow: IdolVideo = {
      ...makeEpisode(3),
      video_id: 'vidNewLow01',
      era_id: 'btg-era',
      title_ko: '오늘 막 올라온 따끈한 영상',
      published_at: '2026-12-28',
      view_count: 15_000,
    };

    const fancamOldViral: FancamItem = {
      ...makeMockFancams()[0],
      video_id: 'fcOldViral1',
      member_id: 'jiyu',
      title_ko: '지유 레전드 직캠 (최다 조회)',
      published_at: '2025-04-01',
      view_count: 3_200_000,
    };
    const fancamNewest: FancamItem = {
      ...makeMockFancams()[1],
      video_id: 'fcNewLow002',
      member_id: 'jiyu',
      title_ko: '지유 오늘 직캠 (최신)',
      published_at: '2026-12-27',
      view_count: 18_000,
    };

    const bundle: GroupBundle = {
      ...baseBundle,
      catalog: {
        group_id: 'kiiikiii',
        videos: [vidOldViral, vidMid, vidNewestLow],
        self_variety_series: [],
      },
      fancams: {
        group_id: 'kiiikiii',
        total_count: 2,
        items: [fancamOldViral, fancamNewest],
      },
      photos: { group_id: 'kiiikiii', total_count: 0, items: [] },
      glossary: [
        {
          entry_id: 'term-01',
          group_id: 'kiiikiii',
          category: 'fandom_term',
          term_ko: '티키',
          meaning_ko: '공식 팬덤명',
          context_ko: '데뷔 쇼케이스에서 공개',
          featured_members: ['jiyu'],
          origin_video_id: 'vidOldViral',
          origin_timestamp_sec: 42,
        },
      ],
    };

    const gallery: GroupPhotoGallery = {
      group_id: 'kiiikiii',
      total_count: 3,
      real_photo_count: 3,
      video_still_count: 0,
      counts_by_member: { jiyu: 3 },
      counts_by_category: { official_concept: 1, editorial_press: 2 },
      items: [
        {
          id: 'ph-new-press',
          group_id: 'kiiikiii',
          member_ids: ['jiyu'],
          shot_scope: 'solo',
          photo_type: 'event_press',
          category: 'editorial_press',
          title_ko: '지유 최신 행사 포토콜',
          date: '2026-12-28',
          width: 1200,
          height: 1500,
          aspect: 'portrait',
          thumb_url: 'media/kiiikiii/members/jiyu/01.jpg',
          full_url: 'media/kiiikiii/members/jiyu/01.jpg',
          source_name: 'Wikimedia Commons',
        },
        {
          id: 'ph-old-concept',
          group_id: 'kiiikiii',
          member_ids: ['jiyu'],
          shot_scope: 'solo',
          photo_type: 'official_concept',
          category: 'official_concept',
          title_ko: '지유 공식 컨셉 포토',
          date: '2025-04-01',
          width: 1600,
          height: 2000,
          aspect: 'portrait',
          thumb_url: 'media/kiiikiii/members/jiyu/02.jpg',
          full_url: 'media/kiiikiii/members/jiyu/02.jpg',
          source_name: 'KiiiKiii Official',
        },
        {
          id: 'ph-mid-hires-mag',
          group_id: 'kiiikiii',
          member_ids: ['jiyu'],
          shot_scope: 'solo',
          photo_type: 'editorial_magazine',
          category: 'editorial_press',
          title_ko: '지유 초고화질 매거진 화보',
          date: '2026-06-01',
          width: 3000,
          height: 4000,
          aspect: 'portrait',
          thumb_url: 'media/kiiikiii/members/jiyu/avatar.jpg',
          full_url: 'media/kiiikiii/members/jiyu/avatar.jpg',
          source_name: 'Marie Claire Korea',
        },
      ],
    };

    const firstHeadingText = (container: HTMLElement) =>
      container.querySelector('h3')?.textContent ?? '';

    // 1. GroupFeedView (최신순 -> 인기순 -> 오래된순 + direct YouTube hero CTA with zero 인라인 재생)
    render(
      <GroupFeedView
        groupId="kiiikiii"
        groupMeta={groupMeta}
        bundle={bundle}
        archive={null}
        groups={[groupMeta]}
        syncMeta={null}
        onSwitchTab={vi.fn()}
        onNavigateMember={vi.fn()}
        onKeywordJump={vi.fn()}
      />
    );
    const heroBtn = screen.getByTestId('feed-hero-youtube-btn');
    expect(heroBtn.tagName).toBe('A');
    expect(heroBtn.getAttribute('href')).toContain('https://www.youtube.com/watch?v=');
    expect(heroBtn.getAttribute('target')).toBe('_blank');
    expect(screen.getByTestId('group-feed-kiiikiii').textContent).not.toContain('인라인 재생');
    expect(firstHeadingText(screen.getByTestId('feed-main-grid'))).toContain('오늘 막 올라온');
    fireEvent.click(screen.getByTestId('feed-sort-popular'));
    expect(firstHeadingText(screen.getByTestId('feed-main-grid'))).toContain('오래된 레전드 바이럴');
    fireEvent.click(screen.getByTestId('feed-sort-oldest'));
    expect(firstHeadingText(screen.getByTestId('feed-main-grid'))).toContain('오래된 레전드 바이럴');
    cleanup();

    // 2. EraDiscographyView (era order + era video 최신순/인기순/오래된순)
    render(
      <EraDiscographyView
        groupId="kiiikiii"
        bundle={bundle}
        archive={null}
        groups={[groupMeta]}
        onOpenPhoto={vi.fn()}
        onJumpToStagesForEra={vi.fn()}
      />
    );
    const getFirstEraTestId = () =>
      screen.getByTestId('era-selector-strip').querySelector('button')?.getAttribute('data-testid');
    expect(getFirstEraTestId()).toBe('era-select-btg-era');
    fireEvent.click(screen.getByTestId('era-order-oldest'));
    expect(getFirstEraTestId()).toBe('era-select-uncut-gem');
    fireEvent.click(screen.getByTestId('era-order-newest'));
    expect(firstHeadingText(screen.getByTestId('era-videos-grid'))).toContain('오늘 막 올라온');
    fireEvent.click(screen.getByTestId('era-video-sort-popular'));
    expect(firstHeadingText(screen.getByTestId('era-videos-grid'))).toContain('오래된 레전드 바이럴');
    cleanup();

    // 3. StageProgramView (최신순 -> 인기순 -> 오래된순)
    render(
      <StageProgramView
        groupId="kiiikiii"
        groupMeta={groupMeta}
        bundle={bundle}
        archive={null}
        loadingArchive={false}
        groups={[groupMeta]}
        onOpenEpisodeDrawer={vi.fn()}
      />
    );
    expect(firstHeadingText(screen.getByTestId('stages-video-grid'))).toContain('오늘 막 올라온');
    fireEvent.click(screen.getByTestId('stage-sort-popular'));
    expect(firstHeadingText(screen.getByTestId('stages-video-grid'))).toContain('오래된 레전드 바이럴');
    fireEvent.click(screen.getByTestId('stage-sort-oldest'));
    expect(firstHeadingText(screen.getByTestId('stages-video-grid'))).toContain('오래된 레전드 바이럴');
    cleanup();

    // 4. FancamArchiveView (최신순 -> 인기순 -> 오래된순)
    render(
      <FancamArchiveView
        groupId="kiiikiii"
        groupMeta={groupMeta}
        bundle={bundle}
        groups={[groupMeta]}
      />
    );
    expect(firstHeadingText(screen.getByTestId('fancam-grid'))).toContain('지유 오늘 직캠');
    fireEvent.click(screen.getByTestId('fancam-sort-popular'));
    expect(firstHeadingText(screen.getByTestId('fancam-grid'))).toContain('지유 레전드 직캠');
    fireEvent.click(screen.getByTestId('fancam-sort-oldest'));
    expect(firstHeadingText(screen.getByTestId('fancam-grid'))).toContain('지유 레전드 직캠');
    cleanup();

    // 5. PhotoGalleryView authentic photo sorting (최신순 · 오래된순 · 고화질순 · 공식 컨셉순 — no video 인기순)
    render(
      <PhotoGalleryView
        groupId="kiiikiii"
        groupMeta={groupMeta}
        bundle={bundle}
        photoGallery={gallery}
        onOpenLightbox={vi.fn()}
      />
    );
    expect(screen.queryByTestId('photo-sort-popular')).toBeNull();
    expect(firstHeadingText(screen.getByTestId('photo-gallery-grid'))).toContain('지유 최신 행사 포토콜');
    fireEvent.click(screen.getByTestId('photo-sort-concept'));
    expect(firstHeadingText(screen.getByTestId('photo-gallery-grid'))).toContain('지유 공식 컨셉 포토');
    fireEvent.click(screen.getByTestId('photo-sort-resolution'));
    expect(firstHeadingText(screen.getByTestId('photo-gallery-grid'))).toContain('지유 초고화질 매거진 화보');
    fireEvent.click(screen.getByTestId('photo-sort-oldest'));
    expect(firstHeadingText(screen.getByTestId('photo-gallery-grid'))).toContain('지유 공식 컨셉 포토');
    cleanup();

    // 6. MemberDetailPage (authentic photo sorting + video 인기순 sorting)
    render(
      <MemberDetailPage
        groupId="kiiikiii"
        memberId="jiyu"
        groupMeta={groupMeta}
        bundle={bundle}
        archive={null}
        photoGallery={gallery}
        groups={[groupMeta]}
        isBias={false}
        onToggleBias={vi.fn()}
        onBack={vi.fn()}
        onNavigateMember={vi.fn()}
        onOpenPhoto={vi.fn()}
      />
    );
    expect(screen.queryByTestId('member-photo-sort-popular')).toBeNull();
    expect(screen.getByTestId('member-photo-grid').querySelector('p')?.textContent).toContain('지유 최신 행사 포토콜');
    fireEvent.click(screen.getByTestId('member-photo-sort-concept'));
    expect(screen.getByTestId('member-photo-grid').querySelector('p')?.textContent).toContain('지유 공식 컨셉 포토');
    fireEvent.click(screen.getByTestId('member-photo-sort-resolution'));
    expect(screen.getByTestId('member-photo-grid').querySelector('p')?.textContent).toContain('지유 초고화질 매거진 화보');

    expect(firstHeadingText(screen.getByTestId('member-fancams-grid'))).toContain('지유 오늘 직캠');
    fireEvent.click(screen.getByTestId('member-fancam-sort-popular'));
    expect(firstHeadingText(screen.getByTestId('member-fancams-grid'))).toContain('지유 레전드 직캠');

    expect(firstHeadingText(screen.getByTestId('member-clips-grid'))).toContain('오늘 막 올라온');
    fireEvent.click(screen.getByTestId('member-clips-sort-popular'));
    expect(firstHeadingText(screen.getByTestId('member-clips-grid'))).toContain('오래된 레전드 바이럴');
    cleanup();

    // 7. ArchiveTermsView origin video link includes timestamp directly to YouTube
    render(
      <ArchiveTermsView
        groupId="kiiikiii"
        groupMeta={groupMeta}
        bundle={bundle}
        onOpenPhoto={vi.fn()}
      />
    );
    const originLink = screen.getByTestId('archive-term-video-term-01');
    expect(originLink.tagName).toBe('A');
    expect(originLink.getAttribute('href')).toBe(
      'https://www.youtube.com/watch?v=vidOldViral&t=42s'
    );
    expect(originLink.getAttribute('target')).toBe('_blank');
    expect(originLink.getAttribute('rel')).toContain('noopener');
    cleanup();

    // 8. SearchModal (관련도순 -> 최신순 -> 인기순 + direct YouTube anchor links)
    const searchEntries: SearchIndexEntry[] = [
      {
        id: 'video:kiiikiii:vidOldViral',
        kind: 'video',
        group_id: 'kiiikiii',
        title_ko: '키키 바이럴 레전드 무대',
        published_at: '2025-03-25',
        view_count: 9_500_000,
      },
      {
        id: 'video:kiiikiii:vidNewLow01',
        kind: 'video',
        group_id: 'kiiikiii',
        title_ko: '키키 오늘 신규 무대',
        published_at: '2026-12-28',
        view_count: 15_000,
      },
    ];
    setSearchIndexForTest(searchEntries);
    render(
      <SearchModal
        isOpen
        query="무대"
        onQueryChange={vi.fn()}
        onClose={vi.fn()}
        groups={[groupMeta]}
        loadedGroups={{}}
        loadedArchives={{}}
        onEnsureGroupLoaded={vi.fn(async () => bundle)}
        onNavigateGroupTab={vi.fn()}
        onNavigateMember={vi.fn()}
      />
    );
    fireEvent.click(screen.getByTestId('search-sort-newest'));
    expect(
      screen.getByTestId('search-results-list').querySelector('a')?.getAttribute('data-testid')
    ).toBe('search-hit-video:kiiikiii:vidNewLow01');
    fireEvent.click(screen.getByTestId('search-sort-popular'));
    const topPopularHit = screen.getByTestId('search-results-list').querySelector('a');
    expect(topPopularHit?.getAttribute('data-testid')).toBe('search-hit-video:kiiikiii:vidOldViral');
    expect(topPopularHit?.getAttribute('href')).toBe(
      'https://www.youtube.com/watch?v=vidOldViral'
    );
  });

  it('mergeGroupPhotoGallery treats canonical V7 gallery (real_photo_count) as complete and never re-injects stale legacy photos', () => {
    const v7IzoneGallery: GroupPhotoGallery = {
      group_id: 'izone',
      total_count: 1,
      real_photo_count: 1,
      video_still_count: 0,
      counts_by_member: { izone_yujin: 1 },
      counts_by_category: { official_concept: 1 },
      items: [
        {
          id: 'izone-ph-0001',
          group_id: 'izone',
          member_ids: ['izone_yujin'],
          shot_scope: 'solo',
          photo_type: 'official_concept',
          category: 'official_concept',
          title_ko: '안유진 One-reeler 공식 컨셉 포토',
          date: '2020-12-07',
          width: 1200,
          height: 1500,
          aspect: 'portrait',
          thumb_url: 'media/izone/concept_sets/one_reeler/izone_yujin.jpg',
          full_url: 'media/izone/concept_sets/one_reeler/izone_yujin.jpg',
          source_name: 'IZ*ONE Official',
        },
      ],
    };

    const staleLegacyPhotos = {
      group_id: 'izone' as GroupId,
      total_count: 1,
      items: [
        {
          photo_id: 'iz_stale_2026',
          group_id: 'izone' as GroupId,
          kind: 'member' as const,
          member_ids: ['izone_yujin'],
          title_ko: '안유진 2026 시애틀 투어 컷',
          date_label: '2026.05.01',
          width: 1200,
          height: 1600,
          src: 'media/izone/members/izone_yujin/stale_2026.jpg',
          download_filename: 'stale.jpg',
          source_name: 'Wikimedia Commons',
        },
      ],
    };

    // Canonical V7 gallery does NOT re-inject stale 2026 legacy photo
    const mergedV7 = mergeGroupPhotoGallery(v7IzoneGallery, staleLegacyPhotos);
    expect(mergedV7).toHaveLength(1);
    expect(mergedV7[0].id).toBe('izone-ph-0001');

    // When V7 gallery hasn't loaded yet (null), gracefully falls back to legacy photos
    const fallbackOnly = mergeGroupPhotoGallery(null, staleLegacyPhotos);
    expect(fallbackOnly).toHaveLength(1);
    expect(fallbackOnly[0].id).toBe('iz_stale_2026');
  });
});
