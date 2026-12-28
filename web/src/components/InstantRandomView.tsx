import { useEffect, useMemo, useRef, useState } from 'react';
import { Dices, Info, ListVideo, Loader2, Play, Shuffle } from 'lucide-react';
import type {
  ActiveAgencyFilter,
  ActiveGroupFilter,
  AgencyId,
  GenerationId,
  GroupBundle,
  GroupId,
  GroupMeta,
  HubIndex,
  RelationshipCatalog,
  SearchIndexEntry,
  VideoCategory,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/idol';
import {
  GENERATION_META,
  GROUP_FALLBACK_META,
  ORDERED_AGENCY_IDS,
  ORDERED_GENERATION_IDS,
  ORDERED_GROUP_IDS,
  VIDEO_CATEGORY_META,
  formatDurationKo,
  getGroupIdsInAgency,
  resolveAgencyMeta,
  resolveGroupGeneration,
  resolveGroupShortTitle,
  resolveMemberLabels,
} from '../lib/formatters';
import {
  applyDiversitySpacing,
  createShuffleBag,
  fisherYatesShuffle,
  type RandomPickable,
  type ShuffleBag,
} from '../lib/randomPicker';
import { getCachedSearchIndexSync, loadSearchIndex } from '../lib/idolDataLoader';
import { buildQueueLinkPlan, buildVideoLinkPlan } from '../lib/youtubeLink';
import {
  CategoryBadge,
  GroupBadgePill,
  ShortsChallengeBadge,
} from './BrandAssets';
import { ThumbnailImage } from './ThumbnailImage';
import type { DetailTarget } from './DetailModal';

export interface InstantRandomViewProps {
  groups: GroupMeta[];
  hub: HubIndex;
  relationships?: RelationshipCatalog | null;
  loadedGroups: Partial<Record<GroupId, GroupBundle>>;
  activeGroup: ActiveGroupFilter;
  activeAgency?: ActiveAgencyFilter;
  urlMode: YouTubeUrlMode;
  onOpenDetail: (target: DetailTarget) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
}

const PICKS_PER_SHUFFLE = 6;

interface RandomMoodPreset {
  id: string;
  labelKo: string;
  category?: VideoCategory;
  groupIds?: readonly GroupId[];
}

const RANDOM_MOOD_PRESETS: readonly RandomMoodPreset[] = [
  { id: 'all', labelKo: '전체 랜덤' },
  { id: 'self_variety', labelKo: '자컨 입문', category: 'self_variety' },
  { id: 'stage_perf', labelKo: '레전드 무대', category: 'stage_perf' },
  { id: 'live_vocal', labelKo: '킬링보이스·라이브', category: 'live_vocal' },
  { id: 'shorts_challenge', labelKo: '쇼츠·챌린지', category: 'shorts_challenge' },
  { id: 'meme_viral', labelKo: '입덕 밈 폭발', category: 'meme_viral' },
  { id: 'kiiikiii_illit', labelKo: '키키·아일릿 스페셜', groupIds: ['kiiikiii', 'illit'] },
];

export function pickDiverseRandomVideos<T extends RandomPickable>(
  pool: readonly T[],
  count: number = PICKS_PER_SHUFFLE,
  previousPicks?: readonly T[]
): T[] {
  if (pool.length === 0 || count <= 0) return [];
  const shuffled = fisherYatesShuffle(pool);
  const spaced = applyDiversitySpacing(shuffled, previousPicks);
  return spaced.slice(0, Math.min(count, spaced.length));
}

function getUnitVideoId(unit: RandomPickable): string {
  return 'video_id' in unit ? unit.video_id : unit.id;
}

export function InstantRandomView({
  groups,
  hub,
  relationships = null,
  loadedGroups,
  activeGroup,
  activeAgency = 'all',
  urlMode,
  onOpenDetail,
  onOpenQueueSheet,
}: InstantRandomViewProps) {
  const [selectedGroups, setSelectedGroups] = useState<GroupId[]>(() => {
    if (activeGroup !== 'all') return [activeGroup];
    if (activeAgency !== 'all') return getGroupIdsInAgency(activeAgency, groups, relationships);
    return [...ORDERED_GROUP_IDS];
  });
  const [presetId, setPresetId] = useState<string>('all');
  const [shuffleTick, setShuffleTick] = useState<number>(0);
  const [searchIndex, setSearchIndex] = useState<SearchIndexEntry[]>(
    () => getCachedSearchIndexSync() ?? []
  );
  const [loadingIndex, setLoadingIndex] = useState<boolean>(false);

  const bagCacheRef = useRef<Map<string, ShuffleBag<RandomPickable>>>(new Map());

  useEffect(() => {
    const cached = getCachedSearchIndexSync();
    if (cached) {
      setSearchIndex(cached);
      setLoadingIndex(false);
      return;
    }
    const controller = new AbortController();
    setLoadingIndex(true);
    void loadSearchIndex({ signal: controller.signal })
      .then((entries) => {
        setSearchIndex(entries);
        setLoadingIndex(false);
      })
      .catch(() => {
        setLoadingIndex(false);
      });
    return () => controller.abort();
  }, []);

  const groupMap = useMemo(() => new Map(groups.map((g) => [g.group_id, g])), [groups]);
  const selectedGroupSet = useMemo(() => new Set(selectedGroups), [selectedGroups]);

  // Build FULL playable pool from Tier-1.5 search_index + loaded Tier-2 bundles + Tier-1 HubIndex fallback
  const fullPool = useMemo(() => {
    const byKey = new Map<string, RandomPickable>();

    const register = (item: RandomPickable) => {
      if (!selectedGroupSet.has(item.group_id)) return;
      const vid = getUnitVideoId(item);
      if (!vid) return;
      const key = `${item.group_id}:${vid}`;
      if (!byKey.has(key)) {
        byKey.set(key, item);
      }
    };

    // 1. Loaded Tier-2 GroupBundles (richest metadata)
    for (const gid of selectedGroups) {
      const bundle = loadedGroups[gid];
      if (!bundle) continue;
      for (const v of bundle.catalog.videos) {
        register(v);
      }
    }

    // 2. Full Tier-1.5 search_index.json across all 27 groups (zero 24-item truncation!)
    for (const entry of searchIndex) {
      register(entry);
    }

    // 3. Tier-1 HubIndex pools as instant/offline fallback
    const hubPools = [
      ...(hub.random_pool ?? []),
      ...(hub.top10_pool ?? []),
      ...(hub.hero_candidates ?? []),
      ...(hub.themed_rails ?? []).flatMap((r) => r.items),
    ];
    for (const unit of hubPools) {
      register(unit);
    }

    return Array.from(byKey.values());
  }, [hub, loadedGroups, searchIndex, selectedGroupSet, selectedGroups]);

  const activePreset = useMemo(
    () => RANDOM_MOOD_PRESETS.find((p) => p.id === presetId) ?? RANDOM_MOOD_PRESETS[0],
    [presetId]
  );

  const filteredPool = useMemo(() => {
    return fullPool.filter((item) => {
      if (activePreset.category && item.category !== activePreset.category) {
        return false;
      }
      if (activePreset.groupIds && !activePreset.groupIds.includes(item.group_id)) {
        return false;
      }
      return true;
    });
  }, [activePreset, fullPool]);

  const bagKey = useMemo(() => {
    const groupsKey = [...selectedGroups].sort().join(',');
    const loadedKey = selectedGroups.filter((g) => Boolean(loadedGroups[g])).sort().join(',');
    return `${groupsKey}|${loadedKey}|idx:${searchIndex.length}|${presetId}`;
  }, [loadedGroups, presetId, searchIndex.length, selectedGroups]);

  const recommendations = useMemo(() => {
    void shuffleTick;
    let bag = bagCacheRef.current.get(bagKey);
    if (!bag) {
      bag = createShuffleBag<RandomPickable>(filteredPool);
      bagCacheRef.current.set(bagKey, bag);
    }
    const picked = bag.drawMany(PICKS_PER_SHUFFLE);
    if (picked.length > 0) return picked;
    return pickDiverseRandomVideos(filteredPool, PICKS_PER_SHUFFLE);
  }, [bagKey, filteredPool, shuffleTick]);

  const queueAllPlan = useMemo(() => {
    if (recommendations.length === 0) return null;
    const queueItems = recommendations.map((item) => ({
      video_id: getUnitVideoId(item),
      title_ko: item.title_ko,
      group_id: item.group_id,
      duration_sec: item.duration_sec,
    }));
    return buildQueueLinkPlan(queueItems, {
      titleKo: `${activePreset.labelKo} 셔플 큐 (${recommendations.length}편)`,
      urlMode,
      labelPrefix: activePreset.labelKo,
    });
  }, [activePreset.labelKo, recommendations, urlMode]);

  const handleSelectAllGroups = () => {
    setSelectedGroups([...ORDERED_GROUP_IDS]);
    setShuffleTick((t) => t + 1);
  };

  const handleSelectAgencyPreset = (agencyId: AgencyId) => {
    const ids = getGroupIdsInAgency(agencyId, groups, relationships);
    setSelectedGroups(ids);
    setShuffleTick((t) => t + 1);
  };

  const handleSelectGenerationPreset = (genId: GenerationId) => {
    const ids = ORDERED_GROUP_IDS.filter(
      (gid) => resolveGroupGeneration(gid, groups) === genId
    );
    if (ids.length > 0) {
      setSelectedGroups(ids);
      setShuffleTick((t) => t + 1);
    }
  };

  const handleToggleSingleGroup = (groupId: GroupId) => {
    setSelectedGroups((prev) => {
      if (prev.includes(groupId)) {
        if (prev.length === 1) return prev;
        return prev.filter((id) => id !== groupId);
      }
      return [...prev, groupId];
    });
    setShuffleTick((t) => t + 1);
  };

  const isAllSelected = selectedGroups.length === ORDERED_GROUP_IDS.length;

  return (
    <section
      data-testid="instant-random-view"
      className="px-3 sm:px-6 lg:px-10 pt-5 sm:pt-7 pb-14 max-w-[1440px] mx-auto space-y-6"
    >
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-[rgba(245,242,235,0.12)]">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.14em] uppercase text-[#E50914]">
            <Dices className="w-3.5 h-3.5" />
            <span>크로스그룹 1클릭 셔플</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-[#F5F2EB] tracking-tight">
            지금 바로 1클릭 랜덤
          </h1>
          <p className="text-[13px] text-[#B3B3B3]">
            5대 기획사·세대별 프리셋이나 27개 그룹 중 원하는 조합을 골라 한 번에 섞어보세요. 그룹과 카테고리가 한쪽에 쏠리지 않게 균형 있게 추천합니다.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {queueAllPlan && queueAllPlan.isAvailable && (
            <button
              type="button"
              data-testid="random-play-all-btn"
              onClick={() =>
                onOpenQueueSheet(
                  queueAllPlan,
                  `${activePreset.labelKo} 랜덤 셔플 큐`
                )
              }
              className="min-h-[44px] px-4 rounded-[4px] bg-[#262626] hover:bg-[#343434] border border-white/14 text-white text-[13px] font-bold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ListVideo className="w-4 h-4 text-[#46D369]" />
              <span>전체 재생 ({recommendations.length}편)</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShuffleTick((t) => t + 1)}
            data-testid="reshuffle-mood-btn"
            className="min-h-[44px] px-5 rounded-[4px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[14px] font-extrabold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Shuffle className="w-4 h-4" />
            <span>한 번 더 셔플</span>
          </button>
        </div>
      </div>

      {/* Agency Quick Presets + Generation Presets + 27-Group Multi-Select */}
      <div className="space-y-3">
        {/* Row 1: Agency Presets & Generation Presets */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleSelectAllGroups}
            data-testid="random-group-toggle-all"
            aria-pressed={isAllSelected}
            className={`min-h-[34px] px-3.5 rounded-full text-[12px] font-extrabold transition-colors cursor-pointer ${
              isAllSelected
                ? 'bg-[#E50914] text-white'
                : 'bg-[#1B1B1B] text-[#D2D2D2] hover:bg-[#282828] hover:text-white'
            }`}
          >
            전체 27그룹
          </button>

          {ORDERED_AGENCY_IDS.map((aId) => {
            const meta = resolveAgencyMeta(aId, relationships);
            const agencyIds = getGroupIdsInAgency(aId, groups, relationships);
            const isExactAgency =
              selectedGroups.length === agencyIds.length &&
              agencyIds.every((id) => selectedGroupSet.has(id));
            return (
              <button
                key={aId}
                type="button"
                onClick={() => handleSelectAgencyPreset(aId)}
                data-testid={`random-agency-preset-${aId}`}
                aria-pressed={isExactAgency}
                style={
                  isExactAgency
                    ? { borderColor: meta.accent_color, backgroundColor: '#252525' }
                    : undefined
                }
                className={`min-h-[34px] px-3 rounded-full text-[12px] font-bold inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                  isExactAgency
                    ? 'text-white'
                    : 'bg-[#181818] border-white/10 text-[#B3B3B3] hover:bg-[#242424] hover:text-white'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: meta.accent_color }}
                />
                <span>{meta.short_title}</span>
              </button>
            );
          })}

          <span aria-hidden="true" className="h-4 w-px bg-white/12 mx-1 hidden sm:inline-block" />

          {ORDERED_GENERATION_IDS.map((genId) => {
            const gMeta = GENERATION_META[genId];
            const genIds = ORDERED_GROUP_IDS.filter(
              (gid) => resolveGroupGeneration(gid, groups) === genId
            );
            const isExactGen =
              selectedGroups.length === genIds.length &&
              genIds.every((id) => selectedGroupSet.has(id));
            return (
              <button
                key={genId}
                type="button"
                onClick={() => handleSelectGenerationPreset(genId)}
                data-testid={`random-gen-preset-${genId}`}
                aria-pressed={isExactGen}
                style={
                  isExactGen
                    ? { borderColor: gMeta.color, backgroundColor: '#252525', color: gMeta.color }
                    : undefined
                }
                className={`min-h-[34px] px-3 rounded-full text-[12px] font-bold border transition-colors cursor-pointer ${
                  isExactGen
                    ? 'font-extrabold'
                    : 'bg-[#181818] border-white/10 text-[#B3B3B3] hover:bg-[#242424] hover:text-white'
                }`}
              >
                {gMeta.shortKo}
              </button>
            );
          })}
        </div>

        {/* Row 2: 27 Individual Group Toggle Chips (sm:flex-wrap) */}
        <div
          role="group"
          aria-label="랜덤 대상 그룹 개별 선택"
          className="flex items-center sm:flex-wrap gap-1.5 overflow-x-auto sm:overflow-visible no-scrollbar pb-0.5"
        >
          {ORDERED_GROUP_IDS.map((gid) => {
            const meta = groupMap.get(gid);
            const fb = GROUP_FALLBACK_META[gid];
            const active = selectedGroupSet.has(gid);
            const accent = meta?.accent_color ?? fb.accentColor;
            return (
              <button
                key={gid}
                type="button"
                onClick={() => handleToggleSingleGroup(gid)}
                data-testid={`random-group-toggle-${gid}`}
                aria-pressed={active}
                className={`shrink-0 min-h-[30px] px-2.5 rounded-full text-[11.5px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer border whitespace-nowrap ${
                  active
                    ? 'bg-[#232323] text-[#F5F2EB] border-white/30'
                    : 'bg-[#161616] text-[#787878] border-white/8 hover:text-[#D2D2D2]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: active ? accent : '#555555' }}
                />
                <span>{meta?.short_title ?? fb.shortTitle}</span>
              </button>
            );
          })}
        </div>

        {/* Row 3: Mood / Category Presets */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div
            role="group"
            aria-label="카테고리 · 입덕 무드 프리셋"
            className="flex items-center sm:flex-wrap gap-1.5 overflow-x-auto sm:overflow-visible no-scrollbar pb-0.5"
          >
            {RANDOM_MOOD_PRESETS.map((preset) => {
              const active = presetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setPresetId(preset.id);
                    setShuffleTick((t) => t + 1);
                  }}
                  data-testid={`mood-preset-${preset.id}`}
                  aria-pressed={active}
                  className={`min-h-[36px] px-3.5 rounded-full text-[12.5px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#F5F2EB] text-[#141414] font-bold'
                      : 'bg-[#1B1B1B] text-[#D2D2D2] hover:bg-[#282828] hover:text-white'
                  }`}
                >
                  {preset.labelKo}
                </button>
              );
            })}
          </div>

          <p className="text-[12px] text-[#B3B3B3] tabular-nums shrink-0 inline-flex items-center gap-1.5">
            {loadingIndex && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E50914]" />}
            <span>
              {activePreset.labelKo} · 전체 후보{' '}
              <strong className="text-[#F5F2EB] font-bold">
                {filteredPool.length.toLocaleString()}
              </strong>
              편
            </span>
          </p>
        </div>
      </div>

      {recommendations.length === 0 ? (
        <div
          data-testid="random-empty-state"
          className="bg-[#181818] border border-white/10 rounded-[8px] p-8 text-center space-y-3"
        >
          <p className="text-[15px] font-bold text-[#F5F2EB]">
            선택한 조합에 맞는 영상이 없습니다.
          </p>
          <p className="text-[13px] text-[#8E8E8E]">
            전체 랜덤이나 전체 27그룹으로 넓혀 새로운 입덕 영상을 만나보세요.
          </p>
          <div className="flex items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setPresetId('all');
                setSelectedGroups([...ORDERED_GROUP_IDS]);
                setShuffleTick((t) => t + 1);
              }}
              className="min-h-[40px] px-4 rounded-[4px] bg-[#F5F2EB] text-[#141414] text-[13px] font-extrabold cursor-pointer"
            >
              전체 27그룹 랜덤 보기
            </button>
          </div>
        </div>
      ) : (
        <div
          data-testid="random-cards-grid"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5"
        >
          {recommendations.map((item, idx) => {
            const vid = getUnitVideoId(item);
            const groupShort = resolveGroupShortTitle(item.group_id, groups);
            const catMeta = VIDEO_CATEGORY_META[item.category];
            const yearLabel = (item.published_at || '').slice(0, 4);
            const durLabel = formatDurationKo(item.duration_sec);
            const plan = buildVideoLinkPlan({
              videoId: vid,
              titleKo: item.title_ko,
              groupId: item.group_id,
              durationSec: item.duration_sec,
              channelName: item.channel_name,
              urlMode,
            });
            const summaryText =
              'summary_ko' in item && item.summary_ko
                ? item.summary_ko
                : `${groupShort} · ${item.channel_name}`;

            const detailTarget: DetailTarget = {
              groupId: item.group_id,
              videoId: vid,
              previewTitle: item.title_ko,
            };

            return (
              <article
                key={`${shuffleTick}-${item.group_id}-${vid}`}
                data-testid={`random-rec-card-${idx + 1}`}
                style={{ animationDelay: `${idx * 40}ms` }}
                className="nf-card-enter group bg-[#181818] border border-white/8 rounded-[6px] overflow-hidden flex flex-col transition-colors duration-200 hover:bg-[#202020]"
              >
                <button
                  type="button"
                  onClick={() => onOpenDetail(detailTarget)}
                  className="relative w-full text-left overflow-hidden cursor-pointer focus:outline-none"
                  aria-label={`${item.title_ko} 상세 정보 보기`}
                >
                  <ThumbnailImage
                    thumbnailUrl={item.thumbnail_url}
                    hqThumbnailUrl={item.hq_thumbnail_url}
                    videoId={vid}
                    alt={item.title_ko}
                    badge={catMeta?.shortKo ?? groupShort}
                    placeholderTitle={item.title_ko}
                    placeholderSubtitle={yearLabel}
                    groupId={item.group_id}
                    category={item.category}
                  />
                  <div className="pointer-events-none absolute top-2 left-2 flex items-center gap-1.5">
                    <GroupBadgePill groupId={item.group_id} label={groupShort} size="sm" onMedia />
                    {item.category === 'shorts_challenge' && <ShortsChallengeBadge onMedia />}
                  </div>
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[#181818] to-transparent"
                  />
                </button>

                <div className="p-4 pt-2.5 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-[12px] text-[#B3B3B3] tabular-nums min-w-0 flex-wrap">
                        {yearLabel && <span className="font-bold text-[#F5F2EB]">{yearLabel}</span>}
                        {durLabel && <span>· {durLabel}</span>}
                      </div>
                      <CategoryBadge category={item.category} size="sm" />
                    </div>

                    <h2 className="text-[16px] font-extrabold text-[#F5F2EB] leading-snug line-clamp-1 break-keep">
                      {item.title_ko}
                    </h2>

                    <p className="text-[13px] text-[#B3B3B3] line-clamp-2 leading-relaxed break-keep">
                      {summaryText}
                    </p>

                    {item.featured_members.length > 0 && (
                      <p
                        data-testid={`random-rec-members-${idx + 1}`}
                        className="text-[12px] text-[#808080] leading-snug break-keep"
                      >
                        {resolveMemberLabels(item.group_id, item.featured_members, groups).join(' · ')}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-[rgba(245,242,235,0.08)]">
                    {plan.isAvailable && plan.primaryUrl && (
                      <a
                        href={plan.primaryUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid={`random-rec-launch-${idx + 1}`}
                        className="flex-1 min-w-0 min-h-[40px] px-3 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[13px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Play className="w-4 h-4 fill-current shrink-0" />
                        <span className="truncate">바로 재생</span>
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={() => onOpenDetail(detailTarget)}
                      data-testid={`random-rec-detail-${idx + 1}`}
                      className="min-h-[40px] px-3.5 rounded-[4px] bg-[#262626] hover:bg-[#343434] text-[#F5F2EB] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                    >
                      <Info className="w-4 h-4" />
                      <span>상세 보기</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default InstantRandomView;
