import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type {
  ConceptSet,
  FancamItem,
  GroupBundle,
  GroupId,
  GroupMeta,
} from '../types/idol';
import {
  comparePublishedDate,
  compareViewCountDesc,
  resolveFancamSongTitle,
  resolveMemberLabel,
} from '../lib/formatters';
import { MemberMiniAvatar } from './MemberPortrait';
import { SortPillGroup, type SortOption } from './SortPillGroup';
import { VideoCard, type PlayerTarget } from './VideoCard';

type FancamSortMode = 'newest' | 'popular' | 'oldest';

const FANCAM_SORT_OPTIONS: ReadonlyArray<SortOption<FancamSortMode>> = [
  { id: 'newest', label: '최신순' },
  { id: 'popular', label: '인기순' },
  { id: 'oldest', label: '오래된순' },
];

export interface FancamArchiveViewProps {
  groupId: GroupId;
  groupMeta: GroupMeta;
  bundle: GroupBundle;
  groups: GroupMeta[];
  activeConceptSet?: ConceptSet | null;
  onOpenPlayer: (target: PlayerTarget) => void;
  initialMemberId?: string;
}

const PAGE_SIZE = 36;

export const FANCAM_BROADCAST_FILTERS = [
  { id: 'all', label: '전체' },
  { id: '인기가요', label: '인기가요' },
  { id: '뮤직뱅크', label: '뮤직뱅크' },
  { id: '쇼! 음악중심', label: '쇼! 음악중심' },
  { id: '엠카운트다운', label: '엠카운트다운' },
  { id: 'STUDIO CHOOM', label: 'STUDIO CHOOM' },
  { id: '페이스캠 · 입덕직캠', label: '페이스캠 · 입덕직캠' },
] as const;

export type FancamBroadcastFilterId = (typeof FANCAM_BROADCAST_FILTERS)[number]['id'];

export function matchesFancamBroadcastFilter(
  fc: FancamItem,
  filterId: string
): boolean {
  if (filterId === 'all') return true;
  if (filterId === '페이스캠 · 입덕직캠') {
    const type = (fc.fancam_type ?? '').trim();
    return (
      type === '페이스캠' ||
      type === '입덕직캠' ||
      /페이스캠|facecam|입덕직캠/i.test(fc.title_ko)
    );
  }
  const show = (fc.broadcast_show ?? '').trim();
  const tag = (fc.program_tag ?? '').trim();
  if (filterId === '쇼! 음악중심') {
    return (
      show === '쇼! 음악중심' ||
      show === '음악중심' ||
      tag === '쇼! 음악중심'
    );
  }
  return show === filterId || tag === filterId;
}

export function FancamArchiveView({
  groupId,
  groupMeta,
  bundle,
  groups,
  activeConceptSet = null,
  onOpenPlayer,
  initialMemberId = 'all',
}: FancamArchiveViewProps) {
  const [memberFilter, setMemberFilter] = useState<string>(initialMemberId);
  const [songEraFilter, setSongEraFilter] = useState<string>('all');
  const [broadcastFilter, setBroadcastFilter] = useState<string>('all');
  const [query, setQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<FancamSortMode>('newest');
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE);

  useEffect(() => {
    setMemberFilter(initialMemberId);
  }, [initialMemberId, groupId]);

  useEffect(() => {
    setSongEraFilter('all');
    setBroadcastFilter('all');
    setQuery('');
  }, [groupId]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [memberFilter, songEraFilter, broadcastFilter, query, sortBy, groupId]);

  const songEraOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string; kind: 'era' | 'song' }> = [];
    const seenSongLower = new Set<string>();

    const sortedEras = [...bundle.eras].sort((a, b) =>
      (b.release_date || '').localeCompare(a.release_date || '')
    );
    for (const era of sortedEras) {
      const hasMatchingFancam = bundle.fancams.items.some((fc) => {
        const cleanSong = resolveFancamSongTitle(fc);
        return (
          fc.era_id === era.era_id ||
          (era.title_track &&
            (cleanSong.toLowerCase().includes(era.title_track.toLowerCase()) ||
              fc.title_ko.toLowerCase().includes(era.title_track.toLowerCase())))
        );
      });
      if (hasMatchingFancam || bundle.eras.length > 0) {
        opts.push({
          value: `era:${era.era_id}`,
          label: era.title_track ? `${era.title_track} · ${era.title_ko}` : era.title_ko,
          kind: 'era',
        });
        if (era.title_track) {
          seenSongLower.add(era.title_track.toLowerCase());
        }
      }
    }

    const extraSongs = new Set<string>();
    for (const fc of bundle.fancams.items) {
      const st = resolveFancamSongTitle(fc);
      if (!st) continue;
      if (seenSongLower.has(st.toLowerCase())) continue;
      if (!extraSongs.has(st)) {
        extraSongs.add(st);
        opts.push({
          value: `song:${st}`,
          label: st,
          kind: 'song',
        });
      }
    }
    return opts;
  }, [bundle.eras, bundle.fancams.items]);

  const filteredFancams = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const erasById = new Map(bundle.eras.map((e) => [e.era_id, e]));

    const filtered = bundle.fancams.items.filter((fc) => {
      if (memberFilter !== 'all') {
        const lowerM = memberFilter.toLowerCase();
        const selectedMember = groupMeta.members.find(
          (m) => m.member_id.toLowerCase() === lowerM
        );
        const memberName = (
          selectedMember?.name_ko ?? resolveMemberLabel(groupId, memberFilter, groups)
        ).toLowerCase();
        const memberEn = selectedMember?.name_en?.toLowerCase() ?? '';
        const givenKo = memberName.includes(' ')
          ? memberName.split(' ').pop() ?? ''
          : memberName.length === 3
            ? memberName.slice(1)
            : '';
        const fcMemberLower = (fc.member_id ?? '').trim().toLowerCase();
        const matchesMember =
          fcMemberLower === lowerM ||
          fcMemberLower === memberName ||
          (memberEn !== '' && fcMemberLower === memberEn) ||
          (fcMemberLower === 'all' &&
            (fc.title_ko.toLowerCase().includes(memberName) ||
              fc.title_ko.toLowerCase().includes(lowerM) ||
              (givenKo.length >= 2 && fc.title_ko.toLowerCase().includes(givenKo))));
        if (!matchesMember) return false;
      }

      const cleanSong = resolveFancamSongTitle(fc);
      if (songEraFilter !== 'all') {
        if (songEraFilter.startsWith('era:')) {
          const eid = songEraFilter.slice(4);
          const era = erasById.get(eid);
          const titleTrackLower = era?.title_track?.toLowerCase() ?? '';
          const matchesEra =
            fc.era_id === eid ||
            (titleTrackLower !== '' &&
              (cleanSong.toLowerCase().includes(titleTrackLower) ||
                fc.title_ko.toLowerCase().includes(titleTrackLower)));
          if (!matchesEra) return false;
        } else if (songEraFilter.startsWith('song:')) {
          const songLower = songEraFilter.slice(5).toLowerCase();
          const matchesSong =
            cleanSong.toLowerCase() === songLower ||
            fc.title_ko.toLowerCase().includes(songLower);
          if (!matchesSong) return false;
        }
      }

      if (!matchesFancamBroadcastFilter(fc, broadcastFilter)) {
        return false;
      }

      if (needle) {
        const memberLabel =
          fc.member_id === 'all'
            ? '단체 풀캠'
            : resolveMemberLabel(groupId, fc.member_id, groups);
        const hay = `${fc.title_ko} ${cleanSong} ${fc.fancam_type} ${fc.broadcast_show} ${fc.program_tag} ${fc.channel_name} ${memberLabel}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }

      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'popular') {
        const diff = compareViewCountDesc(a.view_count, b.view_count);
        if (diff !== 0) return diff;
        return comparePublishedDate(a.published_at, b.published_at, 'newest');
      }
      return comparePublishedDate(a.published_at, b.published_at, sortBy);
    });
  }, [
    broadcastFilter,
    bundle.eras,
    bundle.fancams.items,
    groupId,
    groups,
    memberFilter,
    query,
    songEraFilter,
    sortBy,
  ]);

  const hasAllCam = useMemo(
    () => bundle.fancams.items.some((fc) => fc.member_id === 'all'),
    [bundle.fancams.items]
  );

  return (
    <div
      data-testid={`fancams-view-${groupId}`}
      className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8"
    >
      {/* Header + Search + Controls */}
      <div className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h1 className="ed-display text-[22px] sm:text-[26px] font-bold text-[#F5F5F2]">
              공식 직캠 아카이브
            </h1>
            <p className="text-[13px] text-[#767680] mt-0.5 tabular-nums">
              {groupMeta.title_ko} · 총 {filteredFancams.length.toLocaleString()}편
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-[260px]">
              <Search className="w-4 h-4 text-[#767680] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                data-testid="fancam-search-input"
                placeholder="곡명, 멤버, 직캠 유형 검색..."
                className="w-full h-9 pl-9 pr-4 rounded-full bg-[#131316] text-[13px] text-[#F5F5F2] placeholder-[#767680] focus:outline-none focus:ring-1 focus:ring-white/30"
              />
            </div>

            <select
              value={songEraFilter}
              onChange={(e) => setSongEraFilter(e.target.value)}
              aria-label="곡 · 활동기 필터"
              data-testid="fancam-era-select"
              className="h-9 px-3 rounded-full bg-[#131316] text-[12.5px] text-[#F5F5F2] focus:outline-none cursor-pointer max-w-full sm:max-w-[220px] min-w-0"
            >
              <option value="all">전체 곡 · 활동기</option>
              {songEraOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <SortPillGroup
              options={FANCAM_SORT_OPTIONS}
              value={sortBy}
              onChange={setSortBy}
              ariaLabel="직캠 정렬"
              testIdPrefix="fancam-sort"
            />
          </div>
        </div>

        {/* Member Filter Row */}
        <div className="flex items-center gap-1.5 overflow-x-auto sm:flex-wrap no-scrollbar pb-1">
          <button
            type="button"
            onClick={() => setMemberFilter('all')}
            data-testid="fancam-member-all"
            className={`px-3.5 py-1.5 rounded-full text-[12.5px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
              memberFilter === 'all'
                ? 'bg-white text-[#0C0C0E]'
                : 'bg-[#131316] text-[#A4A4AE] hover:text-[#F5F5F2]'
            }`}
          >
            전체 멤버
          </button>
          {groupMeta.members.map((m) => {
            const active = memberFilter === m.member_id;
            return (
              <button
                key={m.member_id}
                type="button"
                onClick={() => setMemberFilter(active ? 'all' : m.member_id)}
                data-testid={`fancam-member-${m.member_id}`}
                className={`inline-flex items-center gap-1.5 pl-1.5 pr-3.5 py-1 rounded-full text-[12.5px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-white text-[#0C0C0E]'
                    : 'bg-[#131316] text-[#A4A4AE] hover:text-[#F5F5F2]'
                }`}
              >
                <MemberMiniAvatar
                  groupId={groupId}
                  member={m}
                  activeConceptSet={activeConceptSet}
                  size={20}
                />
                <span>{m.name_ko}</span>
              </button>
            );
          })}
          {hasAllCam && (
            <button
              type="button"
              onClick={() => setMemberFilter('all_group')}
              className="hidden"
              aria-hidden="true"
            />
          )}
        </div>

        {/* Broadcast / Format Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {FANCAM_BROADCAST_FILTERS.map((bf) => {
            const active = broadcastFilter === bf.id;
            return (
              <button
                key={bf.id}
                type="button"
                onClick={() => setBroadcastFilter(bf.id)}
                data-testid={`fancam-broadcast-${bf.id}`}
                className={`px-3 py-1 rounded-full text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#26262C] text-[#F5F5F2]'
                    : 'bg-[#131316]/60 text-[#767680] hover:text-[#A4A4AE]'
                }`}
              >
                {bf.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Results Grid */}
      {filteredFancams.length === 0 ? (
        <div className="py-16 text-center space-y-3">
          <p className="text-[14px] text-[#767680]">
            선택한 조건과 일치하는 직캠이 없습니다.
          </p>
          {(memberFilter !== 'all' ||
            songEraFilter !== 'all' ||
            broadcastFilter !== 'all' ||
            query.trim() !== '') && (
            <button
              type="button"
              onClick={() => {
                setMemberFilter('all');
                setSongEraFilter('all');
                setBroadcastFilter('all');
                setQuery('');
              }}
              className="px-4 py-2 rounded-full bg-[#131316] hover:bg-[#1A1A1E] text-[12.5px] font-medium text-[#F5F5F2] cursor-pointer"
            >
              필터 초기화
            </button>
          )}
        </div>
      ) : (
        <>
          <div
            data-testid="fancam-grid"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-7"
          >
            {filteredFancams.slice(0, visibleCount).map((fc) => (
              <div key={`${fc.video_id}-${fc.member_id}`} className="flex flex-col">
                <VideoCard
                  item={fc}
                  groups={groups}
                  onOpenPlayer={onOpenPlayer}
                  showMembers
                />
                {fc.fancam_type && (
                  <p className="mt-0.5 text-[11px] text-[#767680] truncate">
                    {[fc.fancam_type, resolveFancamSongTitle(fc)]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
            ))}
          </div>

          {visibleCount < filteredFancams.length && (
            <div className="pt-4 flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                className="min-h-[40px] px-6 rounded-full bg-[#131316] hover:bg-[#1A1A1E] text-[#F5F5F2] text-[13px] font-medium cursor-pointer"
              >
                더 보기 ({(filteredFancams.length - visibleCount).toLocaleString()}편 남음)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default FancamArchiveView;
