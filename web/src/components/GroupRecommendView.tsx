import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Info,
  ListVideo,
  Loader2,
  Play,
  RotateCcw,
  Shuffle,
  Sparkles,
  Users,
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
  GROUP_FALLBACK_META,
  VIDEO_CATEGORY_META,
  formatDurationKo,
  resolveMemberLabels,
} from '../lib/formatters';
import { computeGroupRecommendations } from '../lib/groupRecommender';
import { buildQueueLinkPlan, buildVideoLinkPlan } from '../lib/youtubeLink';
import { CategoryBadge, ShortsChallengeBadge } from './BrandAssets';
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
  { id: 'balanced', labelKo: '입덕 균형 추천', descKo: '자컨·무대·라이브·쇼츠를 골고루 배합' },
  { id: 'variety_laugh', labelKo: '자컨·웃음 폭발', descKo: '자체 예능·웹예능·전설의 밈 중심' },
  { id: 'stage_live', labelKo: '무대·라이브 귀호강', descKo: '직캠·스튜디오 춤·킬링보이스·MV' },
  { id: 'shorts_binge', labelKo: '쇼츠·챌린지 몰아보기', descKo: '1분 미만 중독성 챌린지·케미 숏폼' },
  { id: 'behind_daily', labelKo: '비하인드·일상 브이로그', descKo: '녹음실·연습·대기실 자연스러운 일상' },
  { id: 'hidden_gems', labelKo: '숨은 아카이브 발굴', descKo: '대표작 외 공식 채널 숨은 고조회수 명작' },
];

const DURATION_OPTIONS: ReadonlyArray<{ id: DurationBucket; labelKo: string }> = [
  { id: 'all', labelKo: '길이 무관' },
  { id: 'shorts', labelKo: '쇼츠 (1분 미만)' },
  { id: 'medium', labelKo: '가볍게 (1~15분)' },
  { id: 'long', labelKo: '풀자컨 정주행 (15분+)' },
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

  const accent = groupMeta.accent_color || GROUP_FALLBACK_META[groupId].accentColor;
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

  // Track currently displayed batch so next shuffle actively avoids repeating them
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
      className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10 pt-6 pb-16 space-y-6"
    >
      {/* Header */}
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-white/10">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold tracking-[0.16em] uppercase" style={{ color: accent }}>
            <Sparkles className="w-3.5 h-3.5" />
            <span>{groupMeta.short_title} 전용 스마트 추천 알고리즘</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-[#F5F2EB] tracking-tight">
            {groupMeta.short_title} 맞춤 추천 · 1클릭 큐레이션
          </h1>
          <p className="text-[13px] text-[#B3B3B3] max-w-[760px] leading-relaxed break-keep">
            {groupMeta.short_title}의 전체 공식 아카이브({result.totalPoolCount.toLocaleString()}편)를 대상으로 최애 멤버·케미 합작·활동기·시청 길이·조회수·중복 방지 점수를 실시간 계산해 6편을 고릅니다.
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
              className="min-h-[42px] px-4 rounded-[5px] bg-[#262626] hover:bg-[#343434] border border-white/14 text-white text-[13px] font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <ListVideo className="w-4 h-4 text-[#46D369]" />
              <span>이 {result.items.length}편 큐로 재생</span>
            </button>
          )}

          <button
            type="button"
            data-testid="group-recommend-reshuffle-btn"
            onClick={handleReshuffle}
            className="min-h-[42px] px-5 rounded-[5px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[13.5px] font-extrabold inline-flex items-center gap-2 cursor-pointer"
          >
            <Shuffle className="w-4 h-4" />
            <span>새로운 조합 추천</span>
          </button>
        </div>
      </header>

      {/* Taste Control Console (Zero Quiz Fatigue — Instant Live Re-Scoring) */}
      <div className="rounded-[10px] bg-[#181818] border border-white/10 p-4 sm:p-5 space-y-4">
        {/* Row 1: Bias Member Multi-Select */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] font-extrabold text-[#F5F2EB] inline-flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" style={{ color: accent }} />
              <span>최애 멤버 선택 (2명 이상 고르면 케미 합동 영상 우선)</span>
            </span>
            {selectedMembers.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedMembers([])}
                className="text-[11.5px] font-bold text-[#9A9A9A] hover:text-white cursor-pointer"
              >
                전체 멤버로 초기화
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              aria-pressed={selectedMembers.length === 0}
              onClick={() => {
                setSelectedMembers([]);
                setShuffleSeed((s) => s + 1);
              }}
              className={`min-h-[32px] px-3 rounded-full text-[12px] font-extrabold border cursor-pointer ${
                selectedMembers.length === 0
                  ? 'bg-[#F5F2EB] border-[#F5F2EB] text-[#141414]'
                  : 'bg-[#141414] border-white/10 text-[#B3B3B3] hover:text-white'
              }`}
            >
              전체 멤버 ({groupMeta.members.length}인)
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
                      ? { borderColor: m.representative_color, backgroundColor: `${m.representative_color}28` }
                      : undefined
                  }
                  className={`min-h-[32px] px-3 rounded-full text-[12px] font-bold border inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    active
                      ? 'text-white font-extrabold'
                      : 'bg-[#141414] border-white/10 text-[#C8C8C8] hover:text-white'
                  }`}
                >
                  <span aria-hidden="true">{m.emoji}</span>
                  <span>{m.name_ko}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Row 2: Mood Presets */}
        <div className="space-y-2 pt-2 border-t border-white/8">
          <span className="text-[12px] font-extrabold text-[#F5F2EB]">
            지금 보고 싶은 덕질 무드 · 알고리즘 가중치
          </span>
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
                  className={`min-h-[34px] px-3.5 rounded-full text-[12px] font-bold border cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#F5F2EB] border-[#F5F2EB] text-[#141414] font-extrabold'
                      : 'bg-[#141414] border-white/10 text-[#C8C8C8] hover:text-white'
                  }`}
                >
                  {opt.labelKo}
                </button>
              );
            })}
          </div>
        </div>

        {/* Row 3: Duration + Era */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/8">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11.5px] font-bold text-[#8A8A8A] inline-flex items-center gap-1 mr-1">
              <Clock className="w-3.5 h-3.5" />
              <span>길이:</span>
            </span>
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
                  className={`px-2.5 py-1 rounded-[4px] text-[11.5px] font-bold border cursor-pointer ${
                    active
                      ? 'bg-[#E50914] border-[#E50914] text-white'
                      : 'bg-[#141414] border-white/10 text-[#B3B3B3] hover:text-white'
                  }`}
                >
                  {d.labelKo}
                </button>
              );
            })}
          </div>

          {sortedEras.length > 0 && (
            <div className="flex items-center gap-2">
              <label htmlFor="recommend-era-select" className="text-[11.5px] font-bold text-[#8A8A8A]">
                활동기:
              </label>
              <select
                id="recommend-era-select"
                value={selectedEraId}
                onChange={(e) => {
                  setSelectedEraId(e.target.value);
                  setShuffleSeed((s) => s + 1);
                }}
                className="h-8 px-2.5 rounded-[4px] bg-[#141414] border border-white/14 text-[12px] font-bold text-[#F5F2EB] focus:outline-none"
              >
                <option value="">전체 활동기 ({sortedEras.length}개)</option>
                {sortedEras.map((era) => (
                  <option key={era.era_id} value={era.era_id}>
                    {era.release_date.slice(0, 7)} · {era.title_ko}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Algorithm Status Line */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-[#B3B3B3] tabular-nums">
        <span>
          <strong className="text-[#F5F2EB]">{activeMoodObj.labelKo}</strong> ({activeMoodObj.descKo}) ·{' '}
          후보 풀{' '}
          <strong className="text-[#46D369]">{result.matchedPoolCount.toLocaleString()}편</strong> / 전체{' '}
          {result.totalPoolCount.toLocaleString()}편
        </span>
        {loadingArchive && (
          <span className="inline-flex items-center gap-1.5 text-[#F5C518]">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>전체 아카이브 합산 중...</span>
          </span>
        )}
      </div>

      {/* Results Grid */}
      {result.items.length === 0 ? (
        <div
          data-testid="group-recommend-empty"
          className="rounded-[10px] bg-[#181818] border border-white/10 p-10 text-center space-y-3"
        >
          <p className="text-[15px] font-bold text-[#F5F2EB]">
            선택한 세부 조건에 정확히 맞는 {groupMeta.short_title} 영상이 없습니다.
          </p>
          <p className="text-[13px] text-[#8E8E8E]">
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
            className="min-h-[40px] px-4 rounded-[4px] bg-[#F5F2EB] text-[#141414] text-[13px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>조건 초기화</span>
          </button>
        </div>
      ) : (
        <div
          data-testid="group-recommend-grid"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5"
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
                className="group bg-[#181818] border border-white/10 hover:border-white/25 rounded-[8px] overflow-hidden flex flex-col transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onOpenDetail(detailTarget)}
                  className="relative w-full text-left overflow-hidden cursor-pointer focus:outline-none"
                >
                  <ThumbnailImage
                    thumbnailUrl={v.thumbnail_url}
                    hqThumbnailUrl={v.hq_thumbnail_url}
                    videoId={v.video_id}
                    alt={v.title_ko}
                    badge={VIDEO_CATEGORY_META[v.category]?.shortKo}
                    placeholderTitle={v.title_ko}
                    placeholderSubtitle={yearLabel}
                    groupId={groupId}
                    category={v.category}
                  />
                  <div className="pointer-events-none absolute top-2 left-2 flex items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-[3px] bg-[#141414]/90 border border-white/15 text-[10.5px] font-black text-[#F5C518] backdrop-blur-sm">
                      #{idx + 1} 추천
                    </span>
                    {v.category === 'shorts_challenge' && <ShortsChallengeBadge onMedia />}
                  </div>
                </button>

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-2">
                    {/* Transparent Algorithm Reason Pill */}
                    <p
                      data-testid={`group-rec-reason-${idx + 1}`}
                      className="text-[11.5px] font-extrabold text-[#F5C518] line-clamp-1"
                    >
                      ✦ {rec.reasonKo}
                    </p>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11.5px] text-[#B3B3B3] tabular-nums">
                        {[yearLabel, durLabel, v.channel_name].filter(Boolean).join(' · ')}
                      </span>
                      <CategoryBadge category={v.category} size="sm" />
                    </div>

                    <h2 className="text-[15.5px] font-extrabold text-[#F5F2EB] leading-snug line-clamp-2 break-keep">
                      {v.title_ko}
                    </h2>

                    {resolvedMembers.length > 0 && (
                      <p className="text-[11.5px] text-[#8E8E8E]">
                        {resolvedMembers.join(' · ')}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-2.5 border-t border-white/8">
                    {plan.isAvailable && plan.primaryUrl && (
                      <a
                        href={plan.primaryUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 min-h-[38px] px-3 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[12.5px] font-extrabold inline-flex items-center justify-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>YouTube 재생</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenDetail(detailTarget)}
                      className="min-h-[38px] px-3.5 rounded-[4px] bg-[#262626] hover:bg-[#343434] text-[#F5F2EB] text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Info className="w-3.5 h-3.5" />
                      <span>상세</span>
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

export default GroupRecommendView;
