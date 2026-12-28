import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  ExternalLink,
  GitBranch,
  HeartHandshake,
  MessageCircle,
  Play,
  Sparkles,
  Users,
} from 'lucide-react';
import type {
  ChemistryPair,
  GroupBundle,
  GroupId,
  GroupMeta,
  MemberProfile,
  PlatformEcosystemItem,
  RelationshipCatalog,
} from '../types/idol';
import {
  GROUP_FALLBACK_META,
  RELATIONSHIP_TYPE_META,
  resolveGroupShortTitle,
} from '../lib/formatters';
import { computeRelatedGroupBridges } from '../lib/recommendationEngine';
import { GroupBadgePill } from './BrandAssets';
import type { DetailTarget } from './DetailModal';

export interface GroupMemberNetworkViewProps {
  groupId: GroupId;
  groupMeta: GroupMeta;
  bundle: GroupBundle;
  groups: GroupMeta[];
  relationships?: RelationshipCatalog | null;
  initialFocusMemberId?: string | null;
  onOpenDetail: (target: DetailTarget) => void;
  onJumpToMemberRecommend: (memberNameKo: string) => void;
  onJumpToMemberTimeline: (memberNameKo: string) => void;
  onEnterPartnerGroup: (partnerGroupId: GroupId) => void;
}

const PLATFORM_LABELS: Record<PlatformEcosystemItem['platform'], string> = {
  weverse: 'Weverse',
  bubble: 'Bubble',
  fromm: 'fromm',
  youtube: 'YouTube',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  x: 'X (구 트위터)',
};

const PAIR_COLORS = ['#FF4D8D', '#F5C518', '#38BDF8', '#46D369', '#A78BFA', '#FB923C'];

const GRAPH_W = 560;
const GRAPH_H = 440;
const CX = 280;
const CY = 220;

export function GroupMemberNetworkView({
  groupId,
  groupMeta,
  bundle,
  groups,
  relationships = null,
  initialFocusMemberId = null,
  onOpenDetail,
  onJumpToMemberRecommend,
  onJumpToMemberTimeline,
  onEnterPartnerGroup,
}: GroupMemberNetworkViewProps) {
  const members = groupMeta.members;
  const pairs = bundle.roadmap.chemistry_pairs;
  const accent = groupMeta.accent_color || GROUP_FALLBACK_META[groupId].accentColor;

  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(
    () => initialFocusMemberId ?? members[0]?.member_id ?? null
  );
  const [selectedPairId, setSelectedPairId] = useState<string | null>(null);

  useEffect(() => {
    if (initialFocusMemberId) {
      setSelectedMemberId(initialFocusMemberId);
      setSelectedPairId(null);
    } else {
      setSelectedMemberId(members[0]?.member_id ?? null);
      setSelectedPairId(null);
    }
  }, [groupId, initialFocusMemberId, members]);

  const memberLookup = useMemo(() => {
    const byKey = new Map<string, MemberProfile>();
    for (const m of members) {
      byKey.set(m.member_id.toLowerCase(), m);
      byKey.set(m.name_ko.toLowerCase(), m);
      byKey.set(m.name_en.toLowerCase(), m);
    }
    return byKey;
  }, [members]);

  const resolveMember = (ref: string): MemberProfile | undefined =>
    memberLookup.get(ref.trim().toLowerCase());

  // Circular layout scaled for 4..13 members without collision
  const nodePositions = useMemo(() => {
    const n = Math.max(1, members.length);
    const rx = n >= 10 ? 208 : n >= 7 ? 182 : 158;
    const ry = n >= 10 ? 168 : n >= 7 ? 150 : 136;
    const map = new Map<string, { x: number; y: number }>();
    members.forEach((m, i) => {
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      map.set(m.member_id, {
        x: Math.round((CX + Math.cos(angle) * rx) * 10) / 10,
        y: Math.round((CY + Math.sin(angle) * ry) * 10) / 10,
      });
    });
    return map;
  }, [members]);

  // Expand each chemistry pair (duos or trios) into visual edges
  const graphEdges = useMemo(() => {
    const edges: Array<{
      key: string;
      pair: ChemistryPair;
      fromId: string;
      toId: string;
      color: string;
      bow: number;
    }> = [];
    pairs.forEach((pair, pIdx) => {
      const resolvedIds = pair.member_ids
        .map((ref) => resolveMember(ref)?.member_id)
        .filter((id): id is string => Boolean(id));
      const color = PAIR_COLORS[pIdx % PAIR_COLORS.length];
      for (let i = 0; i < resolvedIds.length; i += 1) {
        for (let j = i + 1; j < resolvedIds.length; j += 1) {
          edges.push({
            key: `${pair.pair_id}:${resolvedIds[i]}-${resolvedIds[j]}`,
            pair,
            fromId: resolvedIds[i],
            toId: resolvedIds[j],
            color,
            bow: (pIdx % 2 === 0 ? 1 : -1) * (16 + (pIdx % 3) * 8),
          });
        }
      }
    });
    return edges;
  }, [pairs, memberLookup]);

  const selectedPair = useMemo(
    () => (selectedPairId ? pairs.find((p) => p.pair_id === selectedPairId) ?? null : null),
    [pairs, selectedPairId]
  );

  const selectedMember = useMemo(
    () =>
      selectedMemberId
        ? members.find((m) => m.member_id === selectedMemberId) ?? members[0] ?? null
        : null,
    [members, selectedMemberId]
  );

  // Pair member sets for highlighting
  const activeMemberIds = useMemo(() => {
    const set = new Set<string>();
    if (selectedPair) {
      for (const ref of selectedPair.member_ids) {
        const m = resolveMember(ref);
        if (m) set.add(m.member_id);
      }
    } else if (selectedMember) {
      set.add(selectedMember.member_id);
      for (const p of pairs) {
        const ids = p.member_ids
          .map((ref) => resolveMember(ref)?.member_id)
          .filter((id): id is string => Boolean(id));
        if (ids.includes(selectedMember.member_id)) {
          ids.forEach((id) => set.add(id));
        }
      }
    }
    return set;
  }, [memberLookup, pairs, selectedMember, selectedPair]);

  const memberPairs = useMemo(() => {
    if (!selectedMember) return [];
    return pairs.filter((p) =>
      p.member_ids.some((ref) => resolveMember(ref)?.member_id === selectedMember.member_id)
    );
  }, [memberLookup, pairs, selectedMember]);

  const memberGlossary = useMemo(() => {
    if (!selectedMember) return [];
    return bundle.glossary
      .filter((entry) =>
        entry.featured_members.some(
          (ref) => resolveMember(ref)?.member_id === selectedMember.member_id
        )
      )
      .slice(0, 8);
  }, [bundle.glossary, memberLookup, selectedMember]);

  // Age-line groups (eldest -> youngest)
  const ageLineGroups = useMemo(() => {
    const byYear = new Map<number, MemberProfile[]>();
    for (const m of members) {
      const list = byYear.get(m.birth_year);
      if (list) list.push(m);
      else byYear.set(m.birth_year, [m]);
    }
    return Array.from(byYear.entries()).sort((a, b) => a[0] - b[0]);
  }, [members]);

  const relatedBridges = useMemo(
    () => computeRelatedGroupBridges(groupId, relationships, 6),
    [groupId, relationships]
  );

  const videoTitleMap = useMemo(
    () => new Map(bundle.catalog.videos.map((v) => [v.video_id, v.title_ko])),
    [bundle.catalog.videos]
  );

  return (
    <section
      data-testid="group-member-network-view"
      className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10 pt-6 pb-16 space-y-10"
    >
      {/* Header */}
      <header className="space-y-1.5 pb-4 border-b border-white/10">
        <p className="text-[11px] font-extrabold tracking-[0.16em] uppercase" style={{ color: accent }}>
          MEMBER CHEMISTRY &amp; FANDOM STRUCTURE · NON-VIDEO STANNING MAP
        </p>
        <h1 className="text-2xl sm:text-3xl font-black text-[#F5F2EB] tracking-tight">
          {groupMeta.short_title} 멤버 프로필 · 케미 관계망 · 소통 문화
        </h1>
        <p className="text-[13.5px] text-[#B3B3B3] max-w-[820px] leading-relaxed break-keep">
          영상을 켜기 전에 먼저 알아두면 덕질 재미가 두 배가 되는 {groupMeta.short_title}의 멤버 서열·포지션·별명·케미 조합과 팬 소통 문화를 한눈에 정리했습니다. 멤버나 케미 연결선을 눌러 세부 관계와 어록을 확인하세요.
        </p>
      </header>

      {/* Section 1: Interactive Member Chemistry Network */}
      <section data-testid="member-chemistry-network" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[18px] sm:text-[21px] font-black text-[#F5F2EB] flex items-center gap-2">
            <HeartHandshake className="w-5 h-5" style={{ color: accent }} />
            <span>
              {groupMeta.short_title} 멤버 케미 관계망 ({members.length}인 · {pairs.length}개 공식 조합)
            </span>
          </h2>
          <span className="text-[12px] text-[#808080]">
            그래프의 멤버 원이나 케미 조합 버튼을 클릭해 상세 관계를 확인하세요
          </span>
        </div>

        {/* Chemistry Pair Quick Pills */}
        {pairs.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {pairs.map((pair, idx) => {
              const color = PAIR_COLORS[idx % PAIR_COLORS.length];
              const active = selectedPairId === pair.pair_id;
              return (
                <button
                  key={pair.pair_id}
                  type="button"
                  data-testid={`network-pair-pill-${pair.pair_id}`}
                  aria-pressed={active}
                  onClick={() => {
                    setSelectedPairId(pair.pair_id);
                    setSelectedMemberId(null);
                  }}
                  style={active ? { borderColor: color, backgroundColor: '#252525' } : undefined}
                  className={`min-h-[32px] px-3 rounded-full text-[12px] font-bold border inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    active
                      ? 'text-white'
                      : 'bg-[#181818] border-white/10 text-[#C8C8C8] hover:text-white hover:border-white/25'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: color }}
                  />
                  <span>{pair.pair_name_ko}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Interactive SVG Constellation */}
          <div className="lg:col-span-6 rounded-[10px] bg-[#101010] border border-white/12 p-3 sm:p-4 flex flex-col justify-between">
            <svg
              viewBox={`0 0 ${GRAPH_W} ${GRAPH_H}`}
              role="img"
              aria-label={`${groupMeta.short_title} 멤버 케미 관계망`}
              className="w-full h-auto max-h-[430px] select-none block"
            >
              {/* Subtle center emblem circle */}
              <circle
                cx={CX}
                cy={CY}
                r={members.length >= 10 ? 64 : 52}
                fill="#161616"
                stroke={accent}
                strokeOpacity={0.25}
                strokeWidth={1.2}
                strokeDasharray="3 4"
              />
              <text
                x={CX}
                y={CY - 4}
                textAnchor="middle"
                fill="#F5F2EB"
                fontSize={13}
                fontWeight={900}
              >
                {groupMeta.short_title}
              </text>
              <text
                x={CX}
                y={CY + 14}
                textAnchor="middle"
                fill="#9A9A9A"
                fontSize={10}
                fontWeight={700}
              >
                {groupMeta.fandom_name.split('(')[0].trim()} · {members.length}인
              </text>

              {/* Chemistry Edges */}
              {graphEdges.map((edge) => {
                const a = nodePositions.get(edge.fromId);
                const b = nodePositions.get(edge.toId);
                if (!a || !b) return null;
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                const dist = Math.max(1, Math.hypot(dx, dy));
                const cx = (a.x + b.x) / 2 + (-dy / dist) * edge.bow;
                const cy = (a.y + b.y) / 2 + (dx / dist) * edge.bow;
                const d = `M${a.x} ${a.y} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x} ${b.y}`;

                const isSelectedEdge = selectedPair?.pair_id === edge.pair.pair_id;
                const touchesMember =
                  selectedMember !== null &&
                  (edge.fromId === selectedMember.member_id ||
                    edge.toId === selectedMember.member_id);
                const highlighted = isSelectedEdge || touchesMember;

                return (
                  <g key={edge.key}>
                    <path
                      d={d}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={14}
                      role="button"
                      tabIndex={0}
                      aria-label={`${edge.pair.pair_name_ko} 케미 보기`}
                      onClick={() => {
                        setSelectedPairId(edge.pair.pair_id);
                        setSelectedMemberId(null);
                      }}
                      className="cursor-pointer focus:outline-none"
                    />
                    <path
                      d={d}
                      fill="none"
                      stroke={edge.color}
                      strokeWidth={isSelectedEdge ? 3.5 : highlighted ? 2.4 : 1.4}
                      strokeOpacity={isSelectedEdge ? 1 : highlighted ? 0.8 : 0.28}
                      className="pointer-events-none transition-all"
                    />
                  </g>
                );
              })}

              {/* Member Nodes */}
              {members.map((m) => {
                const pos = nodePositions.get(m.member_id);
                if (!pos) return null;
                const isSelected = selectedMember?.member_id === m.member_id && !selectedPair;
                const isActive = activeMemberIds.has(m.member_id);
                const nodeR = members.length >= 10 ? 25 : 31;

                return (
                  <g
                    key={m.member_id}
                    data-testid={`network-member-node-${m.member_id}`}
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSelected}
                    aria-label={`${m.name_ko} 멤버 관계 및 프로필 보기`}
                    onClick={() => {
                      setSelectedMemberId(m.member_id);
                      setSelectedPairId(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedMemberId(m.member_id);
                        setSelectedPairId(null);
                      }
                    }}
                    className="cursor-pointer focus:outline-none"
                    opacity={isActive || (!selectedMember && !selectedPair) ? 1 : 0.42}
                  >
                    <circle
                      cx={pos.x}
                      cy={pos.y}
                      r={nodeR}
                      fill={isSelected ? '#F5F2EB' : '#1B1B1B'}
                      stroke={isSelected ? '#FFFFFF' : m.representative_color || accent}
                      strokeWidth={isSelected ? 3 : 2}
                    />
                    <text
                      x={pos.x}
                      y={pos.y - (members.length >= 10 ? 3 : 4)}
                      textAnchor="middle"
                      fontSize={members.length >= 10 ? 13 : 16}
                      className="pointer-events-none"
                    >
                      {m.emoji || '⭐'}
                    </text>
                    <text
                      x={pos.x}
                      y={pos.y + (members.length >= 10 ? 12 : 14)}
                      textAnchor="middle"
                      fill={isSelected ? '#141414' : '#F5F2EB'}
                      fontSize={members.length >= 10 ? 10 : 11.5}
                      fontWeight={800}
                      className="pointer-events-none"
                    >
                      {m.name_ko}
                    </text>
                  </g>
                );
              })}
            </svg>

            {/* Quick Member Pill Selector under Graph */}
            <div className="pt-3 border-t border-white/8 flex flex-wrap gap-1.5 justify-center">
              {members.map((m) => {
                const active = selectedMember?.member_id === m.member_id && !selectedPair;
                return (
                  <button
                    key={`btn-${m.member_id}`}
                    type="button"
                    onClick={() => {
                      setSelectedMemberId(m.member_id);
                      setSelectedPairId(null);
                    }}
                    className={`px-2.5 py-1 rounded-[4px] text-[11.5px] font-bold border inline-flex items-center gap-1 cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#F5F2EB] border-[#F5F2EB] text-[#141414]'
                        : 'bg-[#181818] border-white/10 text-[#D2D2D2] hover:bg-[#242424]'
                    }`}
                  >
                    <span aria-hidden="true">{m.emoji}</span>
                    <span>{m.name_ko}</span>
                    <span className="opacity-65 text-[10px] tabular-nums">
                      '{String(m.birth_year).slice(2)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Inspector: Member Profile OR Chemistry Pair Deep Card */}
          <div
            data-testid="member-network-inspector"
            className="lg:col-span-6 rounded-[10px] bg-[#181818] border border-white/12 p-5 sm:p-6 flex flex-col justify-between gap-5"
          >
            {selectedPair ? (
              <>
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="px-2.5 py-1 rounded-[4px] bg-[#FF4D8D]/16 border border-[#FF4D8D]/40 text-[#FF7AA8] text-[11.5px] font-extrabold inline-flex items-center gap-1.5">
                      <HeartHandshake className="w-3.5 h-3.5" />
                      <span>공식 팬덤 케미 조합</span>
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedPair.member_ids.map((ref) => {
                        const m = resolveMember(ref);
                        return (
                          <button
                            key={ref}
                            type="button"
                            onClick={() => {
                              if (m) {
                                setSelectedMemberId(m.member_id);
                                setSelectedPairId(null);
                              }
                            }}
                            className="px-2.5 py-1 rounded-[4px] bg-[#242424] hover:bg-[#323232] border border-white/12 text-[12px] font-bold text-white inline-flex items-center gap-1 cursor-pointer"
                          >
                            {m?.emoji && <span aria-hidden="true">{m.emoji}</span>}
                            <span>{m?.name_ko ?? ref}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h3 className="text-[22px] sm:text-[24px] font-black text-[#F5F2EB]">
                      {selectedPair.pair_name_ko}
                    </h3>
                    <p className="text-[14px] font-bold text-[#F5C518] leading-snug break-keep">
                      {selectedPair.tagline_ko}
                    </p>
                    <p className="text-[14px] text-[#D8D8D8] leading-relaxed break-keep">
                      {selectedPair.description_ko}
                    </p>
                  </div>

                  {/* Participating Members Mini Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-white/10">
                    {selectedPair.member_ids
                      .map((ref) => resolveMember(ref))
                      .filter((m): m is MemberProfile => Boolean(m))
                      .map((m) => (
                        <button
                          key={m.member_id}
                          type="button"
                          onClick={() => {
                            setSelectedMemberId(m.member_id);
                            setSelectedPairId(null);
                          }}
                          className="text-left p-3 rounded-[6px] bg-[#141414] hover:bg-[#202020] border border-white/10 space-y-1 cursor-pointer"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[13.5px] font-black text-white">
                              {m.emoji} {m.name_ko} ({m.birth_year})
                            </span>
                            <ArrowRight className="w-3.5 h-3.5 text-[#808080]" />
                          </div>
                          <p className="text-[11.5px] text-[#9A9A9A]">{m.position_ko}</p>
                          <p className="text-[11.5px] text-[#CFCFCF] line-clamp-1">
                            {m.nicknames.join(' · ')}
                          </p>
                        </button>
                      ))}
                  </div>
                </div>

                {selectedPair.highlight_video_id && (
                  <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className="block text-[10.5px] text-[#808080]">대표 케미 모먼트</span>
                      <p className="text-[13px] font-bold text-[#F5F2EB] truncate">
                        {videoTitleMap.get(selectedPair.highlight_video_id) ?? selectedPair.pair_name_ko}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenDetail({
                          groupId,
                          videoId: selectedPair.highlight_video_id!,
                          previewTitle:
                            videoTitleMap.get(selectedPair.highlight_video_id!) ??
                            selectedPair.pair_name_ko,
                        })
                      }
                      className="min-h-[38px] px-4 rounded-[5px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[12.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>케미 대표 영상 보기</span>
                    </button>
                  </div>
                )}
              </>
            ) : selectedMember ? (
              <>
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span
                        className="w-12 h-12 rounded-full flex items-center justify-center text-[24px] border-2 shrink-0"
                        style={{
                          backgroundColor: `${selectedMember.representative_color}22`,
                          borderColor: selectedMember.representative_color,
                        }}
                      >
                        {selectedMember.emoji || '⭐'}
                      </span>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-[22px] font-black text-[#F5F2EB]">
                            {selectedMember.name_ko}
                          </h3>
                          <span className="text-[13px] font-bold text-[#8A8A8A]">
                            {selectedMember.name_en} · {selectedMember.birth_year}년생
                          </span>
                        </div>
                        <p className="text-[13px] font-semibold text-[#F5C518]">
                          {selectedMember.position_ko}
                        </p>
                      </div>
                    </div>
                  </div>

                  <p className="text-[14px] text-[#E5E5E5] leading-relaxed break-keep">
                    {selectedMember.signature_hook_ko}
                  </p>

                  {/* Nicknames */}
                  {selectedMember.nicknames.length > 0 && (
                    <div className="space-y-1.5">
                      <span className="text-[11.5px] font-bold text-[#8A8A8A]">
                        팬덤 애칭 · 별명
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {selectedMember.nicknames.map((nick) => (
                          <span
                            key={nick}
                            className="px-2.5 py-1 rounded-[4px] bg-[#242424] border border-white/10 text-[12px] font-bold text-[#F5F2EB]"
                          >
                            #{nick}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Chemistry Pairs for this Member */}
                  {memberPairs.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-white/10">
                      <span className="text-[11.5px] font-bold text-[#8A8A8A] flex items-center gap-1.5">
                        <HeartHandshake className="w-3.5 h-3.5 text-[#FF4D8D]" />
                        <span>{selectedMember.name_ko} 참여 케미 조합 ({memberPairs.length})</span>
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {memberPairs.map((pair) => (
                          <button
                            key={pair.pair_id}
                            type="button"
                            onClick={() => {
                              setSelectedPairId(pair.pair_id);
                              setSelectedMemberId(null);
                            }}
                            className="px-2.5 py-1.5 rounded-[5px] bg-[#141414] hover:bg-[#242424] border border-white/12 text-[12px] font-bold text-[#F5F2EB] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <span>{pair.pair_name_ko}</span>
                            <ArrowRight className="w-3 h-3 text-[#FF4D8D]" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Member-related Glossary / Quotes / Memes */}
                  {memberGlossary.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-white/10">
                      <span className="text-[11.5px] font-bold text-[#8A8A8A] flex items-center gap-1.5">
                        <BookOpen className="w-3.5 h-3.5 text-[#F5C518]" />
                        <span>연관 밈 · 어록 · 팬덤 사전 ({memberGlossary.length})</span>
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {memberGlossary.slice(0, 4).map((entry) => (
                          <div
                            key={entry.entry_id}
                            className="rounded-[5px] bg-[#141414] border border-white/8 p-2.5 space-y-1"
                          >
                            <p className="text-[12.5px] font-extrabold text-[#F5F2EB] line-clamp-1">
                              {entry.term_ko}
                            </p>
                            <p className="text-[11.5px] text-[#A8A8A8] line-clamp-2 leading-snug">
                              {entry.meaning_ko}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-white/10 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="network-member-recommend-btn"
                    onClick={() => onJumpToMemberRecommend(selectedMember.name_ko)}
                    className="min-h-[38px] px-4 rounded-[5px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[12.5px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{selectedMember.name_ko} 맞춤 추천 보기</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onJumpToMemberTimeline(selectedMember.name_ko)}
                    className="min-h-[38px] px-3.5 rounded-[5px] bg-[#262626] hover:bg-[#343434] text-[#F5F2EB] text-[12.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>타임라인 모아보기</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </div>
      </section>

      {/* Section 2: Age-Line & Position Map (맏언니/맏형 → 막내) */}
      <section data-testid="member-age-line-map" className="space-y-4">
        <div className="space-y-1">
          <p className="text-[11px] font-extrabold tracking-[0.14em] uppercase text-[#38BDF8]">
            AGE LINE &amp; ROLE MAP
          </p>
          <h2 className="text-[18px] sm:text-[21px] font-black text-[#F5F2EB] flex items-center gap-2">
            <Calendar className="w-5 h-5 text-[#38BDF8]" />
            <span>나이 서열 · 라인 구조 ({members.length}인)</span>
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {ageLineGroups.map(([year, lineMembers], idx) => {
            const badge =
              idx === 0
                ? '맏이 라인'
                : idx === ageLineGroups.length - 1
                  ? '막내 라인'
                  : `${String(year).slice(2)}즈`;
            return (
              <div
                key={year}
                className="rounded-[8px] bg-[#181818] border border-white/10 p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/8">
                  <span className="text-[16px] font-black text-[#F5F2EB] tabular-nums">
                    {year}년생
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[#252525] text-[11px] font-bold text-[#F5C518]">
                    {badge}
                  </span>
                </div>
                <div className="space-y-2">
                  {lineMembers.map((m) => (
                    <button
                      key={m.member_id}
                      type="button"
                      onClick={() => {
                        setSelectedMemberId(m.member_id);
                        setSelectedPairId(null);
                      }}
                      className="w-full text-left p-2 rounded-[5px] bg-[#141414] hover:bg-[#222] border border-white/8 space-y-0.5 cursor-pointer"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[13.5px] font-extrabold text-white">
                          {m.emoji} {m.name_ko}
                        </span>
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: m.representative_color }}
                        />
                      </div>
                      <p className="text-[11px] text-[#9A9A9A] line-clamp-1">{m.position_ko}</p>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 3: Non-Video Fan Communication Ecosystem */}
      {groupMeta.platform_ecosystem.length > 0 && (
        <section data-testid="group-platform-ecosystem" className="space-y-4">
          <div className="space-y-1">
            <p className="text-[11px] font-extrabold tracking-[0.14em] uppercase text-[#A78BFA]">
              FAN COMMUNICATION ECOSYSTEM
            </p>
            <h2 className="text-[18px] sm:text-[21px] font-black text-[#F5F2EB] flex items-center gap-2">
              <MessageCircle className="w-5 h-5 text-[#A78BFA]" />
              <span>{groupMeta.short_title} 소통 채널 · 팬덤 활동 가이드</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {groupMeta.platform_ecosystem.map((item) => (
              <div
                key={`${item.platform}-${item.channel_name}`}
                className="rounded-[8px] bg-[#181818] border border-white/10 p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded bg-[#252525] text-[11px] font-extrabold text-[#F5F2EB]">
                      {PLATFORM_LABELS[item.platform] ?? item.platform}
                    </span>
                    {item.is_paid_dm ? (
                      <span className="px-2 py-0.5 rounded bg-[#A78BFA]/15 border border-[#A78BFA]/35 text-[#D8B4FE] text-[10.5px] font-bold">
                        유료 1:1 소통 안내
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-[#46D369]/15 border border-[#46D369]/30 text-[#46D369] text-[10.5px] font-bold">
                        공식 공개 채널
                      </span>
                    )}
                  </div>
                  <p className="text-[14.5px] font-extrabold text-[#F5F2EB]">{item.channel_name}</p>
                  <p className="text-[12.5px] text-[#B3B3B3] leading-relaxed break-keep">
                    {item.usage_guide_ko}
                  </p>
                </div>
                <a
                  href={item.official_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="self-start text-[12px] font-bold text-[#F5C518] hover:underline inline-flex items-center gap-1"
                >
                  <span>공식 페이지 바로가기</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Section 4: Opt-In External Lineage Context for THIS Group */}
      {relatedBridges.length > 0 && (
        <section data-testid="group-external-lineage" className="space-y-4">
          <div className="space-y-1">
            <p className="text-[11px] font-extrabold tracking-[0.14em] uppercase text-[#F5C518]">
              EXTERNAL K-POP LINEAGE · OPT-IN PORTALS
            </p>
            <h2 className="text-[18px] sm:text-[21px] font-black text-[#F5F2EB] flex items-center gap-2">
              <GitBranch className="w-5 h-5 text-[#F5C518]" />
              <span>{groupMeta.short_title}와 연결된 외부 계보 · 연관 그룹관</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {relatedBridges.map((bridge) => {
              const typeMeta = RELATIONSHIP_TYPE_META[bridge.relationshipType];
              const partnerShort = resolveGroupShortTitle(bridge.partnerGroupId, groups);
              return (
                <article
                  key={bridge.relationshipId}
                  className="rounded-[8px] bg-[#181818] border border-white/10 p-4 flex flex-col justify-between gap-3.5"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <GroupBadgePill groupId={bridge.partnerGroupId} label={partnerShort} size="sm" />
                      <span
                        className="px-2 py-0.5 rounded-[4px] text-[10.5px] font-extrabold"
                        style={{ backgroundColor: typeMeta.softBg, color: typeMeta.color }}
                      >
                        {bridge.labelKo}
                      </span>
                    </div>
                    <h3 className="text-[15px] font-black text-[#F5F2EB] leading-snug break-keep">
                      {bridge.titleKo}
                    </h3>
                    <p className="text-[12.5px] text-[#B3B3B3] leading-relaxed line-clamp-3 break-keep">
                      {bridge.meaningKo}
                    </p>
                    {bridge.sharedContext.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {bridge.sharedContext.slice(0, 4).map((tag) => (
                          <span
                            key={tag}
                            className="px-1.5 py-0.5 rounded bg-[#141414] border border-white/8 text-[10.5px] text-[#CFCFCF]"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    data-testid={`enter-partner-group-${bridge.partnerGroupId}`}
                    onClick={() => onEnterPartnerGroup(bridge.partnerGroupId)}
                    className="w-full min-h-[36px] px-3 rounded-[4px] bg-[#242424] hover:bg-[#F5F2EB] text-[#F5F2EB] hover:text-[#141414] text-[12px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>{partnerShort} 전용관으로 입장</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </section>
  );
}

export default GroupMemberNetworkView;
