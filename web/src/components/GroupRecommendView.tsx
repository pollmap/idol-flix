import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Info,
  ListVideo,
  Loader2,
  Play,
  RotateCcw,
  Shuffle,
} from 'lucide-react';
import type {
  DurationBucket,
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  GroupRecommendMood,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/idol';
import {
  VIDEO_CATEGORY_META,
  formatDurationKo,
  resolveMemberLabels,
} from '../lib/formatters';
import { computeGroupRecommendations } from '../lib/groupRecommender';
import { buildQueueLinkPlan, buildVideoLinkPlan } from '../lib/youtubeLink';
import { ShortsChallengeBadge } from './BrandAssets';
import { MemberMiniAvatar } from './MemberPortrait';
import { ThumbnailImage } from './ThumbnailImage';
import type { DetailTarget } from './DetailModal';

export interface GroupRecommendViewProps {
  groupId: GroupId;
  groupMeta: GroupMeta;
  bundle: GroupBundle;
  archive: GroupArchive | null;
  loadingArchive: boolean;
  groups: GroupMeta[];
  initialMembers?: string[];
  urlMode: YouTubeUrlMode;
  onOpenDetail: (target: DetailTarget) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
}

const MOOD_OPTIONS: ReadonlyArray<{
  id: GroupRecommendMood;
  labelKo: string;
  descKo: string;
}> = [
  { id: 'balanced', labelKo: '입덕 균형', descKo: '자컨·무대·라이브·쇼츠를 골고루 배합' },
  { id: 'variety_laugh', labelKo: '자컨 · 웃음', descKo: '자체 예능·웹예능·전설의 밈 중심' },
  { id: 'stage_live', labelKo: '무대 · 라이브', descKo: '직캠·스튜디오 춤·킬링보이스·MV' },
  { id: 'shorts_binge', labelKo: '쇼츠 · 챌린지', descKo: '1분 미만 챌린지·케미 숏폼' },
  { id: 'behind_daily', labelKo: '비하인드 · 일상', descKo: '녹음실·연습·대기실 자연스러운 일상' },
  { id: 'hidden_gems', labelKo: '숨은 아카이브', descKo: '대표작 외 공식 채널 고조회수 명작' },
];

const DURATION_OPTIONS: ReadonlyArray<{ id: DurationBucket; labelKo: string }> = [
  { id: 'all', labelKo: '길이 무관' },
  { id: 'shorts', labelKo: '쇼츠 (~1분)' },
  { id: 'medium', labelKo: '가볍게 (1~15분)' },
  { id: 'long', labelKo: '풀자컨 (15분+)' },
];

export function GroupRecommendView({
  groupId,
  groupMeta,
  bundle,
  archive,
  loadingArchive,
  groups,
  initialMembers = [],
  urlMode,
  onOpenDetail,
  onOpenQueueSheet,
}: GroupRecommendViewProps) {
  const [selectedMembers, setSelectedMembers] = useState<string[]>(initialMembers);
  const [selectedEraId, setSelectedEraId] = useState<string>('');
  const [durationBucket, setDurationBucket] = useState<DurationBucket>('all');
  const [mood, setMood] = useState<GroupRecommendMood>('balanced');
  const [shuffleSeed, setShuffleSeed] = useState<number>(1);
  const [recentIds, setRecentIds] = useState<string[]>([]);

  const lastBatchRef = useRef<string[]>([]);

  useEffect(() => {
    setSelectedMembers(initialMembers);
    setSelectedEraId('');
    setDurationBucket('all');
    setMood('balanced');
    setShuffleSeed(1);
    setRecentIds([]);
    lastBatchRef.current = [];
  }, [groupId, initialMembers]);

  const sortedEras = useMemo(
    () => [...bundle.eras].sort((a, b) => a.release_date.localeCompare(b.release_date)),
    [bundle.eras]
  );

  const recentSet = useMemo(() => new Set(recentIds), [recentIds]);

  const result = useMemo(
    () =>
      computeGroupRecommendations({
        groupId,
        groupMeta,
        bundle,
        archive,
        selectedMembers,
        selectedEraId,
        durationBucket,
        mood,
        recentVideoIds: recentSet,
        shuffleSeed,
        limit: 6,
      }),
    [
      archive,
      bundle,
      durationBucket,
      groupId,
      groupMeta,
      mood,
      recentSet,
      selectedEraId,
      selectedMembers,
      shuffleSeed,
    ]
  );

  useEffect(() => {
    lastBatchRef.current = result.items.map((it) => it.video.video_id);
  }, [result.items]);

  const handleReshuffle = () => {
    const prev = lastBatchRef.current;
    setRecentIds((hist) => {
      const next = [...hist, ...prev];
      return next.slice(-18);
    });
    setShuffleSeed((s) => s + 1);
  };

  const toggleMember = (nameKo: string) => {
    setSelectedMembers((prev) =>
      prev.includes(nameKo) ? prev.filter((m) => m !== nameKo) : [...prev, nameKo]
    );
    setShuffleSeed((s) => s + 1);
  };

  const queuePlan = useMemo(() => {
    if (result.items.length === 0) return null;
    return buildQueueLinkPlan(
      result.items.map((r) => r.video),
      {
        titleKo: `${groupMeta.short_title} 맞춤 추천 큐 (${result.items.length}편)`,
        urlMode,
        labelPrefix: `${groupMeta.short_title} 맞춤`,
      }
    );
  }, [groupMeta.short_title, result.items, urlMode]);

  const activeMoodObj = MOOD_OPTIONS.find((m) => m.id === mood) ?? MOOD_OPTIONS[0];

  return (
    <section
      data-testid="group-recommend-view"
      className="bg-[#0B0B0D] text-[#F5F2EB] max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 pt-8 pb-20 space-y-8"
    >
      {/* Clean Editorial Header */}
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-white/[0.08]">
        <div className="space-y-1.5">
          <h1 className="text-[26px] sm:text-[34px] font-black text-white tracking-tight">
            {groupMeta.short_title} 맞춤 추천
          </h1>
          <p className="text-[13.5px] text-[#9E9EA8] max-w-[720px] leading-relaxed break-keep">
            {groupMeta.short_title} 전체 공식 아카이브({result.totalPoolCount.toLocaleString()}편)에서 최애 멤버·케미·무드·길이를 기준으로 중복 없이 6편을 고릅니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {queuePlan && queuePlan.isAvailable && (
            <button
              type="button"
              data-testid="group-recommend-queue-btn"
              onClick={() =>
                onOpenQueueSheet(queuePlan, `${groupMeta.short_title} 맞춤 추천 큐`)
              }
              className="h-10 px-4 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-white text-[13px] font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <ListVideo className="w-4 h-4" />
              <span>{result.items.length}편 큐로 재생</span>
            </button>
          )}

          <button
            type="button"
            data-testid="group-recommend-reshuffle-btn"
            onClick={handleReshuffle}
            className="h-10 px-5 rounded-full bg-white hover:bg-white/90 text-[#0B0B0D] text-[13px] font-black inline-flex items-center gap-2 cursor-pointer transition-colors"
          >
            <Shuffle className="w-4 h-4" />
            <span>새 조합 추천</span>
          </button>
        </div>
      </header>

      {/* Quiet Hairline Picker Controls (Real Member Face Avatars, ZERO Emojis) */}
      <div className="space-y-5 pb-6 border-b border-white/[0.08]">
        {/* Row 1: Bias Member Multi-Select */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12.5px] font-bold text-[#C8C8D2]">
              멤버 선택 <span className="font-normal text-[#7E7E88]">(2명 이상 고르면 케미 합동 영상 우선)</span>
            </span>
            {selectedMembers.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedMembers([])}
                className="text-[12px] font-semibold text-[#8E8E98] hover:text-white cursor-pointer"
              >
                전체 멤버로 초기화
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={selectedMembers.length === 0}
              onClick={() => {
                setSelectedMembers([]);
                setShuffleSeed((s) => s + 1);
              }}
              className={`h-9 px-3.5 rounded-full text-[12.5px] font-semibold cursor-pointer transition-colors ${
                selectedMembers.length === 0
                  ? 'bg-white text-[#0B0B0D] font-bold'
                  : 'bg-white/[0.05] text-[#A8A8B2] hover:text-white'
              }`}
            >
              전체 ({groupMeta.members.length}인)
            </button>

            {groupMeta.members.map((m) => {
              const active = selectedMembers.includes(m.name_ko);
              return (
                <button
                  key={m.member_id}
                  type="button"
                  data-testid={`recommend-member-${m.member_id}`}
                  aria-pressed={active}
                  onClick={() => toggleMember(m.name_ko)}
                  style={
                    active
                      ? {
                          boxShadow: `0 0 0 1.5px ${m.representative_color || '#FFFFFF'}`,
                        }
                      : undefined
                  }
                  className={`h-9 pl-1.5 pr-3.5 rounded-full text-[12.5px] font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors ${
                    active
                      ? 'bg-white text-[#0B0B0D] font-bold'
                      : 'bg-white/[0.05] text-[#D0D0DA] hover:text-white hover:bg-white/[0.11]'
                  }`}
                >
                  <MemberMiniAvatar groupId={groupId} member={m} size={22} />
                  <span>{m.name_ko}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Row 2: Mood Presets */}
        <div className="space-y-2.5">
          <span className="text-[12.5px] font-bold text-[#C8C8D2]">무드</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {MOOD_OPTIONS.map((opt) => {
              const active = mood === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`recommend-mood-${opt.id}`}
                  aria-pressed={active}
                  onClick={() => {
                    setMood(opt.id);
                    setShuffleSeed((s) => s + 1);
                  }}
                  className={`h-9 px-4 rounded-full text-[12.5px] font-semibold cursor-pointer transition-colors ${
                    active
                      ? 'bg-white text-[#0B0B0D] font-bold'
                      : 'bg-white/[0.05] text-[#A8A8B2] hover:text-white'
                  }`}
                >
                  {opt.labelKo}
                </button>
              );
            })}
          </div>
        </div>

        {/* Row 3: Duration + Era */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[12px] font-semibold text-[#7E7E88] mr-1">길이</span>
            {DURATION_OPTIONS.map((d) => {
              const active = durationBucket === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  data-testid={`recommend-duration-${d.id}`}
                  aria-pressed={active}
                  onClick={() => {
                    setDurationBucket(d.id);
                    setShuffleSeed((s) => s + 1);
                  }}
                  className={`h-8 px-3 rounded-full text-[12px] font-semibold cursor-pointer transition-colors ${
                    active
                      ? 'bg-white text-[#0B0B0D] font-bold'
                      : 'bg-white/[0.05] text-[#A8A8B2] hover:text-white'
                  }`}
                >
                  {d.labelKo}
                </button>
              );
            })}
          </div>

          {sortedEras.length > 0 && (
            <div className="flex items-center gap-2">
              <label htmlFor="recommend-era-select" className="text-[12px] font-semibold text-[#7E7E88]">
                활동기
              </label>
              <select
                id="recommend-era-select"
                value={selectedEraId}
                onChange={(e) => {
                  setSelectedEraId(e.target.value);
                  setShuffleSeed((s) => s + 1);
                }}
                className="h-8 px-3 rounded-full bg-white/[0.06] text-[12px] font-semibold text-white focus:outline-none"
              >
                <option value="" className="bg-[#121215]">
                  전체 활동기 ({sortedEras.length})
                </option>
                {sortedEras.map((era) => (
                  <option key={era.era_id} value={era.era_id} className="bg-[#121215]">
                    {era.release_date.slice(0, 7)} · {era.title_ko}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Status Line */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-[#9A9AA4] tabular-nums">
        <span>
          <strong className="text-white">{activeMoodObj.labelKo}</strong> · {activeMoodObj.descKo} ·
          후보 <strong className="text-white">{result.matchedPoolCount.toLocaleString()}편</strong>
        </span>
        {loadingArchive && (
          <span className="inline-flex items-center gap-1.5 text-[#E5C76B]">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>전체 아카이브 합산 중...</span>
          </span>
        )}
      </div>

      {/* Clean Editorial Results Grid */}
      {result.items.length === 0 ? (
        <div data-testid="group-recommend-empty" className="py-14 text-center space-y-3">
          <p className="text-[15px] font-bold text-white">
            선택한 세부 조건에 맞는 {groupMeta.short_title} 영상이 없습니다.
          </p>
          <p className="text-[13px] text-[#8E8E98]">
            길이 제한이나 활동기 필터를 넓혀서 다시 추천받아 보세요.
          </p>
          <button
            type="button"
            onClick={() => {
              setSelectedMembers([]);
              setSelectedEraId('');
              setDurationBucket('all');
              setMood('balanced');
              setShuffleSeed((s) => s + 1);
            }}
            className="h-9 px-4 rounded-full bg-white text-[#0B0B0D] text-[12.5px] font-black inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>조건 초기화</span>
          </button>
        </div>
      ) : (
        <div
          data-testid="group-recommend-grid"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-8"
        >
          {result.items.map((rec, idx) => {
            const v = rec.video;
            const yearLabel = (v.published_at || '').slice(0, 4);
            const durLabel = formatDurationKo(v.duration_sec);
            const plan = buildVideoLinkPlan({
              videoId: v.video_id,
              titleKo: v.title_ko,
              groupId,
              durationSec: v.duration_sec,
              channelName: v.channel_name,
              urlMode,
            });
            const resolvedMembers = resolveMemberLabels(groupId, v.featured_members, groups);
            const detailTarget: DetailTarget = {
              groupId,
              videoId: v.video_id,
              previewTitle: v.title_ko,
              fallbackVideo: v,
            };

            return (
              <article
                key={`${shuffleSeed}-${v.video_id}`}
                data-testid={`group-rec-card-${idx + 1}`}
                className="group flex flex-col justify-between gap-3"
              >
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => onOpenDetail(detailTarget)}
                    className="relative w-full aspect-[16/9] rounded-[8px] overflow-hidden bg-[#141418] text-left cursor-pointer focus:outline-none block"
                  >
                    <div className="w-full h-full transition-transform duration-500 group-hover:scale-[1.04]">
                      <ThumbnailImage
                        thumbnailUrl={v.thumbnail_url}
                        hqThumbnailUrl={v.hq_thumbnail_url}
                        videoId={v.video_id}
                        alt={v.title_ko}
                        placeholderTitle={v.title_ko}
                        placeholderSubtitle={yearLabel}
                        groupId={groupId}
                        category={v.category}
                        fillContainer
                      />
                    </div>
                    {v.category === 'shorts_challenge' && (
                      <div className="pointer-events-none absolute top-2 left-2">
                        <ShortsChallengeBadge onMedia />
                      </div>
                    )}
                    {durLabel && (
                      <span className="pointer-events-none absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/75 text-[11px] font-bold text-white tabular-nums">
                        {durLabel}
                      </span>
                    )}
                  </button>

                  <div className="space-y-1.5 px-0.5">
                    <p
                      data-testid={`group-rec-reason-${idx + 1}`}
                      className="text-[12px] font-bold text-[#E5C76B] line-clamp-1"
                    >
                      {rec.reasonKo}
                    </p>

                    <h2 className="text-[15.5px] font-extrabold text-white leading-snug line-clamp-2 break-keep">
                      {v.title_ko}
                    </h2>

                    <p className="text-[12px] text-[#8E8E98] tabular-nums line-clamp-1">
                      {[
                        VIDEO_CATEGORY_META[v.category]?.shortKo,
                        yearLabel,
                        resolvedMembers.length > 0 ? resolvedMembers.join(' · ') : v.channel_name,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  {plan.isAvailable && plan.primaryUrl && (
                    <a
                      href={plan.primaryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 h-9 px-3 rounded-full bg-white hover:bg-white/90 text-[#0B0B0D] text-[12.5px] font-black inline-flex items-center justify-center gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>YouTube 재생</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenDetail(detailTarget)}
                    className="h-9 px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-white text-[12.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Info className="w-3.5 h-3.5" />
                    <span>상세</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default GroupRecommendView;
