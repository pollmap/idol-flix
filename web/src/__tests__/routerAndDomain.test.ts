import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildHashForRoute,
  parseHashRoute,
  VALID_GROUP_IDS,
  VALID_GROUP_TABS,
} from '../lib/router';
import { classifyProgramTag, resolveFancamSongTitle, sanitizeEditorialCopy } from '../lib/formatters';
import {
  BIAS_STORAGE_KEY,
  clearStoredBias,
  isMemberBias,
  readStoredBiases,
  resolvePinnedBiases,
  toggleStoredBias,
} from '../lib/biasStore';
import type { GroupId, GroupMeta } from '../types/idol';

describe('Router Contract (4 Groups, 7 Tabs, Member Pages, Legacy Aliases & Fallbacks)', () => {
  it('routes hub and all 4 active groups with default feed tab', () => {
    expect(parseHashRoute('')).toEqual({ kind: 'hub' });
    expect(parseHashRoute('#')).toEqual({ kind: 'hub' });
    expect(parseHashRoute('#/')).toEqual({ kind: 'hub' });

    expect(VALID_GROUP_IDS).toEqual(['kiiikiii', 'illit', 'ive', 'izone']);
    for (const gid of VALID_GROUP_IDS) {
      expect(parseHashRoute(`#/group/${gid}`)).toEqual({
        kind: 'group',
        groupId: gid,
        tab: 'feed',
      });
      expect(parseHashRoute(`#/${gid}`)).toEqual({
        kind: 'group',
        groupId: gid,
        tab: 'feed',
      });
    }
  });

  it.each(VALID_GROUP_TABS)('routes group tab %s across canonical and shorthand paths', (tab) => {
    expect(parseHashRoute(`#/group/kiiikiii/${tab}`)).toEqual({
      kind: 'group',
      groupId: 'kiiikiii',
      tab,
    });
    expect(parseHashRoute(`#/illit/${tab}`)).toEqual({
      kind: 'group',
      groupId: 'illit',
      tab,
    });
  });

  it.each([
    ['home', 'feed'],
    ['course', 'eras'],
    ['network', 'members'],
    ['glossary', 'archive'],
    ['recommend', 'feed'],
  ] as const)('maps legacy tab alias %s -> %s', (legacyTab, expectedTab) => {
    expect(parseHashRoute(`#/group/ive/${legacyTab}`)).toEqual({
      kind: 'group',
      groupId: 'ive',
      tab: expectedTab,
    });
    expect(parseHashRoute(`#/izone/${legacyTab}`)).toEqual({
      kind: 'group',
      groupId: 'izone',
      tab: expectedTab,
    });
  });

  it('routes canonical and shorthand member detail pages and handles unknown members cleanly', () => {
    expect(parseHashRoute('#/group/kiiikiii/member/jiyu')).toEqual({
      kind: 'member',
      groupId: 'kiiikiii',
      memberId: 'jiyu',
    });
    expect(parseHashRoute('#/ive/member/yujin')).toEqual({
      kind: 'member',
      groupId: 'ive',
      memberId: 'yujin',
    });
    expect(parseHashRoute('#/group/izone/member/izone_yujin')).toEqual({
      kind: 'member',
      groupId: 'izone',
      memberId: 'izone_yujin',
    });
    expect(parseHashRoute('#/izone/member/izone_wonyoung')).toEqual({
      kind: 'member',
      groupId: 'izone',
      memberId: 'izone_wonyoung',
    });

    // Cross-group member ID mismatch falls back to that group's members tab
    expect(parseHashRoute('#/group/ive/member/izone_yujin')).toEqual({
      kind: 'group',
      groupId: 'ive',
      tab: 'members',
    });
    expect(parseHashRoute('#/group/illit/member/unknown_member')).toEqual({
      kind: 'group',
      groupId: 'illit',
      tab: 'members',
    });
  });

  it.each([
    '#/group/bts',
    '#/group/newjeans',
    '#/group/rescene',
    '#/group/rescene/members',
    '#/bts',
    '#/newjeans/feed',
    '#/rescene/member/someone',
    '#/atlas',
    '#/unknown-route',
  ])('falls back unknown or removed group route %s cleanly to hub #/', (badHash) => {
    expect(parseHashRoute(badHash)).toEqual({ kind: 'hub' });
  });

  it('builds canonical hashes round-trip', () => {
    expect(buildHashForRoute({ kind: 'hub' })).toBe('#/');
    expect(buildHashForRoute({ kind: 'group', groupId: 'kiiikiii', tab: 'feed' })).toBe(
      '#/group/kiiikiii'
    );
    expect(buildHashForRoute({ kind: 'group', groupId: 'ive', tab: 'fancams' })).toBe(
      '#/group/ive/fancams'
    );
    expect(
      buildHashForRoute({ kind: 'member', groupId: 'izone', memberId: 'izone_wonyoung' })
    ).toBe('#/group/izone/member/izone_wonyoung');
  });
});

describe('Deterministic program_tag Classifier (formatters.ts)', () => {
  it.each([
    {
      name: 'KBS Kpop + 리무진서비스 classifies as 리무진서비스 (NOT 뮤직뱅크)',
      input: { title: '[리무진서비스] IVE 리즈 - After LIKE', channelName: 'KBS Kpop' },
      expected: '리무진서비스',
    },
    {
      name: 'KBS Kpop Music Bank classifies as 뮤직뱅크',
      input: { title: 'ILLIT - Magnetic [뮤직뱅크/Music Bank]', channelName: 'KBS Kpop' },
      expected: '뮤직뱅크',
    },
    {
      name: 'SBS KPOP classifies as 인기가요',
      input: { title: 'KiiiKiii - I DO ME 4K', channelName: 'SBS KPOP' },
      expected: '인기가요',
    },
    {
      name: 'MBCkpop classifies as 쇼! 음악중심',
      input: { title: '[예능연구소] IVE - REBEL HEART', channelName: 'MBCkpop' },
      expected: '쇼! 음악중심',
    },
    {
      name: 'M2 classifies as 엠카운트다운 (including 입덕직캠)',
      input: { title: '[입덕직캠] 키키 지유 직캠', channelName: 'M2' },
      expected: '엠카운트다운',
    },
    {
      name: 'STUDIO CHOOM classifies as STUDIO CHOOM',
      input: { title: '[BE ORIGINAL] ILLIT Cherish', channelName: 'STUDIO CHOOM' },
      expected: 'STUDIO CHOOM',
    },
    {
      name: '키키팡팡 classifies as 자체 예능',
      input: { title: '키키팡팡 EP.3', channelName: 'KiiiKiii' },
      expected: '자체 예능',
    },
    {
      name: 'SUPER ILLIT classifies as 자체 예능',
      input: { title: 'SUPER ILLIT EP.12', channelName: 'ILLIT' },
      expected: '자체 예능',
    },
    {
      name: '1,2,3 IVE classifies as 자체 예능',
      input: { title: '1,2,3 IVE 5 EP.1', channelName: 'IVE' },
      expected: '자체 예능',
    },
    {
      name: 'ENOZI Cam classifies as 자체 예능',
      input: { title: "IZ*ONE 에너지 캠(ENOZI Cam) EP.55", channelName: 'official IZ*ONE' },
      expected: '자체 예능',
    },
    {
      name: 'dingo music classifies as 딩고',
      input: { title: '아이브(IVE)의 킬링보이스를 라이브로!', channelName: '딩고 뮤직 / dingo music' },
      expected: '딩고',
    },
    {
      name: "it's Live classifies as 잇츠라이브",
      input: { title: "[it's Live] KiiiKiii - I DO ME", channelName: "it's Live" },
      expected: '잇츠라이브',
    },
    {
      name: 'Shorts flag classifies as 쇼츠',
      input: { title: '짧은 댄스 챌린지', channelName: 'IVE', isShort: true },
      expected: '쇼츠',
    },
  ])('$name', ({ input, expected }) => {
    expect(classifyProgramTag(input)).toBe(expected);
  });

  it('sanitizeEditorialCopy preserves M2 official 입덕직캠 while stripping lecturing copy', () => {
    expect(sanitizeEditorialCopy('지유 [입덕직캠] 4K 직캠')).toContain('입덕직캠');
    const cleaned = sanitizeEditorialCopy('입덕 가이드 정주행 권장 입문 영상');
    expect(cleaned).not.toContain('입문');
    expect(cleaned).not.toContain('정주행');
    expect(cleaned).not.toContain('권장');
    expect(cleaned).not.toContain('입덕');
  });

  it('resolveFancamSongTitle fixes apostrophe-truncated song titles like It\'s Me without clipping to It', () => {
    expect(
      resolveFancamSongTitle({
        song_title: 'It',
        title_ko: "[UNFILTERED CAM] 아일릿 민주(MINJU) 'It's Me' 4K 직캠",
      })
    ).toBe("It's Me");

    expect(
      resolveFancamSongTitle({
        song_title: 'It',
        title_ko: "[MPD직캠] 아일릿 직캠 4K 'It’s Me' (ILLIT FanCam) | @MCOUNTDOWN_2026.5.14",
      })
    ).toBe("It's Me");

    expect(
      resolveFancamSongTitle({
        song_title: 'It',
        title_ko: "[안방1열 풀캠4K] 아일릿 'It’s Me ' (ILLIT FullCam) @SBS Inkigayo 260503",
      })
    ).toBe("It's Me");

    expect(
      resolveFancamSongTitle({
        song_title: 'You',
        title_ko: "[Facecam 4K] ILLIT WONHEE 'You're Under Arrest' (ILLIT WONHEE Facecam)",
      })
    ).toBe("You're Under Arrest");

    expect(
      resolveFancamSongTitle({
        song_title: 'My!',
        title_ko: "[MPD FanCam] IZ*ONE FanCam 4K 'O' My!' (IZ*ONE FanCam)",
      })
    ).toBe("O' My!");

    expect(
      resolveFancamSongTitle({
        song_title: 'I DO ME',
        title_ko: '[안방1열 직캠4K] 키키 지유 - I DO ME',
      })
    ).toBe('I DO ME');
  });
});

describe('Bias Store Persistence & IVE/IZ*ONE Composite Key Separation (biasStore.ts)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it('persists under idolflix_pinned_biases_v1 and toggles cleanly', () => {
    expect(readStoredBiases()).toEqual([]);

    const afterPin = toggleStoredBias('kiiikiii', 'jiyu');
    expect(afterPin).toHaveLength(1);
    expect(afterPin[0]).toMatchObject({ groupId: 'kiiikiii', memberId: 'jiyu' });

    // Persisted in localStorage under exact key
    const raw = window.localStorage.getItem(BIAS_STORAGE_KEY);
    expect(raw).toBeTruthy();
    expect(JSON.parse(raw!)).toHaveLength(1);
    expect(isMemberBias(readStoredBiases(), 'kiiikiii', 'jiyu')).toBe(true);

    // Toggle off
    const afterUnpin = toggleStoredBias('kiiikiii', 'jiyu');
    expect(afterUnpin).toEqual([]);
    expect(isMemberBias(readStoredBiases(), 'kiiikiii', 'jiyu')).toBe(false);
  });

  it('keeps (ive, yujin/wonyoung) strictly separate from (izone, izone_yujin/izone_wonyoung)', () => {
    toggleStoredBias('ive', 'yujin');
    expect(isMemberBias(readStoredBiases(), 'ive', 'yujin')).toBe(true);
    expect(isMemberBias(readStoredBiases(), 'izone', 'izone_yujin')).toBe(false);

    toggleStoredBias('izone', 'izone_yujin');
    toggleStoredBias('ive', 'wonyoung');
    const stored = readStoredBiases();
    expect(stored).toHaveLength(3);
    expect(isMemberBias(stored, 'ive', 'yujin')).toBe(true);
    expect(isMemberBias(stored, 'izone', 'izone_yujin')).toBe(true);
    expect(isMemberBias(stored, 'ive', 'wonyoung')).toBe(true);
    expect(isMemberBias(stored, 'izone', 'izone_wonyoung')).toBe(false);

    // Unpinning IVE Yujin must leave IZ*ONE Yujin intact
    toggleStoredBias('ive', 'yujin');
    const afterRemoveIveYujin = readStoredBiases();
    expect(isMemberBias(afterRemoveIveYujin, 'ive', 'yujin')).toBe(false);
    expect(isMemberBias(afterRemoveIveYujin, 'izone', 'izone_yujin')).toBe(true);
    expect(isMemberBias(afterRemoveIveYujin, 'ive', 'wonyoung')).toBe(true);

    // Resolve pinned biases retains group context & portrait paths
    const mockGroups: GroupMeta[] = (['ive', 'izone'] as GroupId[]).map((gid) => ({
      group_id: gid,
      agency_id: gid === 'ive' ? 'starship' : 'off_the_record',
      generation: gid === 'ive' ? '4th' : '4th',
      debut_date: gid === 'ive' ? '2021-12-01' : '2018-10-29',
      years_label: gid === 'ive' ? '2021-2026' : '2018-2021',
      title_ko: gid === 'ive' ? '아이브 (IVE)' : '아이즈원 (IZ*ONE)',
      short_title: gid === 'ive' ? '아이브' : '아이즈원',
      title_en: gid === 'ive' ? 'IVE' : 'IZ*ONE',
      fandom_name: gid === 'ive' ? 'DIVE' : 'WIZ*ONE',
      lightstick_name: '공식 응원봉',
      accent_color: '#FFFFFF',
      logo_path: `brand/${gid}.png`,
      summary_ko: '',
      members: [],
      platform_ecosystem: [],
      video_count: 0,
      era_count: 0,
      glossary_count: 0,
      self_variety_series_count: 0,
      category_counts: {
        self_variety: 0,
        mv_concept: 0,
        stage_perf: 0,
        live_vocal: 0,
        guest_variety: 0,
        behind_live: 0,
        meme_viral: 0,
        shorts_challenge: 0,
      },
    }));

    const resolved = resolvePinnedBiases(afterRemoveIveYujin, mockGroups);
    expect(resolved.map((r) => `${r.groupId}:${r.memberId}`)).toContain('izone:izone_yujin');
    expect(resolved.map((r) => `${r.groupId}:${r.memberId}`)).toContain('ive:wonyoung');
    const izYujin = resolved.find((r) => r.groupId === 'izone' && r.memberId === 'izone_yujin')!;
    expect(izYujin.groupShortTitle).toBe('아이즈원');
    expect(izYujin.portraitPath).toBe('media/izone/members/izone_yujin/avatar.jpg');

    // Clear group-specific biases
    clearStoredBias('izone', 'izone_yujin');
    expect(isMemberBias(readStoredBiases(), 'izone', 'izone_yujin')).toBe(false);
    expect(isMemberBias(readStoredBiases(), 'ive', 'wonyoung')).toBe(true);
  });

  it('rejects removed/invalid groups and invalid member IDs', () => {
    // @ts-expect-error testing runtime rejection of removed group
    toggleStoredBias('bts', 'jungkook');
    // @ts-expect-error testing runtime rejection of banned group
    toggleStoredBias('rescene', 'woni');
    toggleStoredBias('ive', 'izone_yujin');
    expect(readStoredBiases()).toEqual([]);
  });
});
