import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ExternalLink,
  Play,
  Sparkles,
} from 'lucide-react';
import type {
  ChemistryPair,
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  MemberProfile,
  PlatformEcosystemItem,
  RelationshipCatalog,
} from '../types/idol';
import {
  GROUP_FALLBACK_META,
  resolveGroupShortTitle,
  sanitizeAccentHex,
  sanitizeArchivalCopy,
  sanitizeRelationCopy,
} from '../lib/formatters';
import { computeRelatedGroupBridges } from '../lib/recommendationEngine';
import {
  resolveMemberPortraitStill,
  resolveMemberPortraitUrl,
} from '../lib/visualResolver';
import { MemberMiniAvatar, MemberPortraitImg } from './MemberPortrait';
import type { DetailTarget } from './DetailModal';

export interface GroupMemberNetworkViewProps {
  groupId: GroupId;
  groupMeta: GroupMeta;
  bundle: GroupBundle;
  archive?: GroupArchive | null;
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
  x: 'X',
};

const PAIR_COLORS = ['#FF4D8D', '#E5B84B', '#58B4E8', '#52C77E', '#E5C76B', '#E88558'];

function sanitizeUsageGuide(raw: string): string {
  if (!raw) return '';
  const withoutParens = raw.replace(/\s*\([^)]*\uc548\ub0b4[^)]*\)/g, '').trim();
  const withoutClause = withoutParens
    .replace(/,?\s*\uad6c\ub3c5 \uc804\uc5d0\ub294.*$/g, '')
    .replace(/\uc11c\ube44\uc2a4\ub85c$/g, '\uc11c\ube44\uc2a4.');
  const sentences = withoutClause
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(
      (s) =>
        s.length > 0 &&
        !/\uad8c\uc7a5|\uba3c\uc800 \uc990\uae30\ub294|\uc548\ub0b4|\ucd94\ucc9c|\uc815\uc8fc\ud589|\uc785\ubb38/.test(
          s
        )
    );
  return sentences.join(' ').trim();
}

const GRAPH_W = 540;
const GRAPH_H = 420;
const CX = 270;
const CY = 210;

export function GroupMemberNetworkView({
  groupId,
  groupMeta,
  bundle,
  archive = null,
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
  const accent = sanitizeAccentHex(groupMeta.accent_color || GROUP_FALLBACK_META[groupId].accentColor);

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

  const portraitByMemberId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof resolveMemberPortraitStill>>();
    for (const m of members) {
      map.set(m.member_id, resolveMemberPortraitStill(m, bundle, archive));
    }
    return map;
  }, [archive, bundle, members]);

  // Clean architectural circular layout for 4..13 members
  const nodePositions = useMemo(() => {
    const n = Math.max(1, members.length);
    const rx = n >= 10 ? 200 : n >= 7 ? 176 : 154;
    const ry = n >= 10 ? 162 : n >= 7 ? 144 : 132;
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
      .slice(0, 6);
  }, [bundle.glossary, memberLookup, selectedMember]);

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
      style={{
        backgroundColor: 'var(--group-bg, #0B0B0D)',
        color: 'var(--group-ink, #F5F2EB)',
      }}
      className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 pt-8 pb-20 space-y-14"
    >
      <header
        className="space-y-2 pb-5 border-b"
        style={{ borderColor: 'var(--group-border, rgba(255,255,255,0.08))' }}
      >
        <h1 className="text-[26px] sm:text-[34px] font-black text-white tracking-tight">
          {groupMeta.short_title} 멤버 · 케미
        </h1>
      </header>

      {/* 1. Photo-Backed Editorial Member Strip (Real 4:5 Official Profile Portraits, ZERO Emojis) */}
      <section className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-4">
          {members.map((m) => {
            const still = portraitByMemberId.get(m.member_id);
            const isSelected = selectedMember?.member_id === m.member_id && !selectedPair;
            const memberColor = sanitizeAccentHex(m.representative_color || accent);
            return (
              <button
                key={m.member_id}
                type="button"
                onClick={() => {
                  setSelectedMemberId(m.member_id);
                  setSelectedPairId(null);
                }}
                className={`group text-left space-y-2 focus:outline-none cursor-pointer transition-opacity ${
                  isSelected || (!selectedPair && !selectedMember)
                    ? 'opacity-100'
                    : 'opacity-72 hover:opacity-100'
                }`}
              >
                <div
                  className="relative aspect-[4/5] rounded-[8px] overflow-hidden bg-[#141418] transition-all"
                  style={{
                    boxShadow: isSelected
                      ? `0 0 0 2px var(--group-accent, ${memberColor}), 0 12px 26px -6px var(--group-glow, rgba(0,0,0,0.65))`
                      : `0 0 0 1px var(--group-border, rgba(255,255,255,0.08))`,
                  }}
                >
                  <MemberPortraitImg
                    groupId={groupId}
                    member={m}
                    fallbackStill={still}
                    alt={`${m.name_ko} 프로필 사진`}
                    className="w-full h-full object-cover object-top transition-transform duration-500 group-hover:scale-[1.04]"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 inset-x-0 h-[2.5px]"
                    style={{ backgroundColor: memberColor }}
                  />
                </div>
                <div className="px-0.5">
                  <div className="flex items-baseline justify-between gap-1">
                    <span className="text-[14.5px] font-extrabold text-white">{m.name_ko}</span>
                    <span className="text-[11px] text-[#7E7E88] tabular-nums">{m.birth_year}</span>
                  </div>
                  <p className="text-[11.5px] text-[#9A9AA4] truncate">{m.position_ko}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Architectural Hairline Chemistry Map + Editorial Reader */}
      <section data-testid="member-chemistry-network" className="space-y-5">
        <div
          className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b"
          style={{ borderColor: 'var(--group-border, rgba(255,255,255,0.08))' }}
        >
          <h2 className="text-[19px] sm:text-[22px] font-black text-white">
            케미 관계 ({pairs.length})
          </h2>
        </div>

        {/* Clean Typographic Pair Selector */}
        {pairs.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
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
                  style={active ? { borderColor: color, color: '#FFFFFF' } : undefined}
                  className={`px-3 py-1.5 rounded-full text-[12.5px] border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                    active
                      ? 'bg-white/[0.10] font-extrabold'
                      : 'bg-transparent border-white/[0.12] text-[#A8A8B2] hover:text-white hover:border-white/30 font-medium'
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

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start pt-2">
          {/* Photo-Backed SVG Chemistry Diagram — Real Member Face Portraits, ZERO Emojis */}
          <div
            className="lg:col-span-6 rounded-[10px] border p-4"
            style={{
              backgroundColor: 'var(--group-surface, #111114)',
              backgroundImage:
                'radial-gradient(ellipse 78% 68% at 50% 48%, var(--group-glow, rgba(229, 9, 20, 0.14)) 0%, transparent 72%)',
              borderColor: 'var(--group-border, rgba(255,255,255,0.08))',
            }}
          >
            <svg
              viewBox={`0 0 ${GRAPH_W} ${GRAPH_H}`}
              role="img"
              aria-label={`${groupMeta.short_title} 멤버 케미 관계망`}
              className="w-full h-auto max-h-[420px] select-none block"
            >
              <defs>
                {members.map((m) => {
                  const pos = nodePositions.get(m.member_id);
                  if (!pos) return null;
                  const nodeR = members.length >= 10 ? 22 : 28;
                  return (
                    <clipPath
                      key={`clip-${m.member_id}`}
                      id={`member-clip-${groupId}-${m.member_id}`}
                    >
                      <circle cx={pos.x} cy={pos.y} r={nodeR - 1.5} />
                    </clipPath>
                  );
                })}
              </defs>

              <circle
                cx={CX}
                cy={CY}
                r={members.length >= 10 ? 52 : 46}
                fill="var(--group-bg, #0B0B0D)"
                stroke="var(--group-accent-2, rgba(255,255,255,0.18))"
                strokeOpacity={0.42}
                strokeWidth={1.2}
              />
              <text
                x={CX}
                y={CY - 3}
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
                fill="#7E7E88"
                fontSize={10}
                fontWeight={600}
              >
                {members.length}인 · {pairs.length}조합
              </text>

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
                      strokeWidth={isSelectedEdge ? 3.2 : highlighted ? 2.1 : 1.2}
                      strokeOpacity={isSelectedEdge ? 1 : highlighted ? 0.78 : 0.24}
                      className="pointer-events-none transition-all"
                    />
                  </g>
                );
              })}

              {members.map((m) => {
                const pos = nodePositions.get(m.member_id);
                if (!pos) return null;
                const isSelected = selectedMember?.member_id === m.member_id && !selectedPair;
                const isActive = activeMemberIds.has(m.member_id);
                const nodeR = members.length >= 10 ? 22 : 28;
                const portraitHref = resolveMemberPortraitUrl(groupId, m);

                return (
                  <g
                    key={m.member_id}
                    data-testid={`network-member-node-${m.member_id}`}
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSelected}
                    aria-label={`${m.name_ko} 멤버 프로필 및 케미 보기`}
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
                    opacity={isActive || (!selectedMember && !selectedPair) ? 1 : 0.36}
                  >
                    {isSelected && (
                      <circle
                        cx={pos.x}
                        cy={pos.y}
                        r={nodeR + 4.5}
                        fill="none"
                        stroke="var(--group-accent, #FFFFFF)"
                        strokeOpacity={0.9}
                        strokeWidth={1.6}
                        className="pointer-events-none"
                      />
                    )}
                    <circle
                      cx={pos.x}
                      cy={pos.y}
                      r={nodeR}
                      fill="#18181D"
                      stroke={
                        isSelected
                          ? 'var(--group-accent-2, #FFFFFF)'
                          : sanitizeAccentHex(m.representative_color || accent)
                      }
                      strokeWidth={isSelected ? 2.8 : 2}
                    />
                    <image
                      href={portraitHref}
                      x={pos.x - nodeR}
                      y={pos.y - nodeR}
                      width={nodeR * 2}
                      height={nodeR * 2}
                      preserveAspectRatio="xMidYMin slice"
                      clipPath={`url(#member-clip-${groupId}-${m.member_id})`}
                      className="pointer-events-none"
                    />
                    <rect
                      x={pos.x - (members.length >= 10 ? 24 : 28)}
                      y={pos.y + nodeR - 6}
                      width={members.length >= 10 ? 48 : 56}
                      height={17}
                      rx={8.5}
                      fill={isSelected ? '#FFFFFF' : 'var(--group-bg, #0B0B0D)'}
                      stroke={
                        isSelected
                          ? 'var(--group-accent, #FFFFFF)'
                          : 'var(--group-border, rgba(255,255,255,0.24))'
                      }
                      strokeWidth={isSelected ? 1.3 : 0.9}
                      className="pointer-events-none"
                    />
                    <text
                      x={pos.x}
                      y={pos.y + nodeR + 6}
                      textAnchor="middle"
                      fill={isSelected ? '#0B0B0D' : '#F5F2EB'}
                      fontSize={members.length >= 10 ? 9.5 : 10.5}
                      fontWeight={800}
                      className="pointer-events-none"
                    >
                      {m.name_ko}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Right Editorial Story Column — Clean Hairline Typography, Zero Box Clutter */}
          <div
            data-testid="member-network-inspector"
            className="lg:col-span-6 space-y-6 lg:pl-2"
          >
            {selectedPair ? (
              <div className="space-y-5">
                <div className="space-y-2">
                  <p className="text-[12px] font-bold text-[#9A9AA4]">케미 조합</p>
                  <h3 className="text-[24px] sm:text-[28px] font-black text-white leading-tight">
                    {selectedPair.pair_name_ko}
                  </h3>
                  <p className="text-[15px] font-bold text-[#E5C76B] leading-snug break-keep">
                    {selectedPair.tagline_ko}
                  </p>
                  <p className="text-[14px] text-[#CFCFD8] leading-relaxed break-keep">
                    {selectedPair.description_ko}
                  </p>
                </div>

                {/* Participating Members */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-white/[0.08]">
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
                        className="flex items-start gap-3 text-left group cursor-pointer"
                      >
                        <MemberMiniAvatar groupId={groupId} member={m} size={40} />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[14.5px] font-extrabold text-white group-hover:underline">
                              {m.name_ko} ({m.birth_year})
                            </span>
                            <ArrowRight className="w-3.5 h-3.5 text-[#7E7E88]" />
                          </div>
                          <p className="text-[12px] text-[#9A9AA4]">{m.position_ko}</p>
                          <p className="text-[12px] text-[#C8C8D2] line-clamp-1">
                            {m.nicknames.join(' · ')}
                          </p>
                        </div>
                      </button>
                    ))}
                </div>

                {selectedPair.highlight_video_id && (
                  <div className="pt-4 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className="block text-[11px] text-[#7E7E88]">대표 케미 영상</span>
                      <p className="text-[13.5px] font-bold text-white truncate">
                        {videoTitleMap.get(selectedPair.highlight_video_id) ??
                          selectedPair.pair_name_ko}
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
                      className="h-9 px-4 rounded-full bg-white hover:bg-white/90 text-[#0B0B0D] text-[12.5px] font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>대표 영상 보기</span>
                    </button>
                  </div>
                )}
              </div>
            ) : selectedMember ? (
              <div className="space-y-5">
                <div className="flex items-start gap-4">
                  <div className="w-[88px] sm:w-[104px] aspect-[4/5] rounded-[8px] overflow-hidden bg-[#141418] shrink-0 ring-1 ring-white/15">
                    <MemberPortraitImg
                      groupId={groupId}
                      member={selectedMember}
                      fallbackStill={portraitByMemberId.get(selectedMember.member_id)}
                      alt={`${selectedMember.name_ko} 프로필 사진`}
                    />
                  </div>
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex items-baseline gap-2.5 flex-wrap">
                      <h3 className="text-[26px] sm:text-[30px] font-black text-white leading-tight">
                        {selectedMember.name_ko}
                      </h3>
                      <span className="text-[13.5px] font-semibold text-[#8A8A94] tabular-nums">
                        {selectedMember.name_en} · {selectedMember.birth_year}년생
                      </span>
                    </div>
                    <p
                      className="text-[13.5px] font-bold"
                      style={{ color: sanitizeAccentHex(selectedMember.representative_color || accent) }}
                    >
                      {selectedMember.position_ko}
                    </p>
                    <p className="text-[14px] text-[#DFDFE8] leading-relaxed break-keep">
                      {sanitizeArchivalCopy(selectedMember.signature_hook_ko)}
                    </p>
                  </div>
                </div>

                {selectedMember.nicknames.length > 0 && (
                  <div className="space-y-1.5 pt-3 border-t border-white/[0.08]">
                    <span className="text-[11.5px] font-bold text-[#7E7E88]">팬덤 애칭 · 별명</span>
                    <p className="text-[13.5px] font-semibold text-[#E5E5EE]">
                      {selectedMember.nicknames.join(' · ')}
                    </p>
                  </div>
                )}

                {memberPairs.length > 0 && (
                  <div className="space-y-2 pt-3 border-t border-white/[0.08]">
                    <span className="text-[11.5px] font-bold text-[#7E7E88]">
                      참여 케미 조합 ({memberPairs.length})
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {memberPairs.map((pair) => (
                        <button
                          key={pair.pair_id}
                          type="button"
                          onClick={() => {
                            setSelectedPairId(pair.pair_id);
                            setSelectedMemberId(null);
                          }}
                          className="px-3 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-[12.5px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <span>{pair.pair_name_ko}</span>
                          <ArrowRight className="w-3 h-3 opacity-60" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {memberGlossary.length > 0 && (
                  <div className="space-y-2.5 pt-3 border-t border-white/[0.08]">
                    <span className="text-[11.5px] font-bold text-[#7E7E88]">
                      연관 밈 · 어록 ({memberGlossary.length})
                    </span>
                    <div className="divide-y divide-white/[0.06]">
                      {memberGlossary.slice(0, 4).map((entry) => (
                      <div key={entry.entry_id} className="py-2 space-y-0.5">
                        <p className="text-[13px] font-extrabold text-white">
                          {sanitizeArchivalCopy(entry.term_ko)}
                        </p>
                        <p className="text-[12px] text-[#9A9AA4] line-clamp-2">
                          {sanitizeArchivalCopy(entry.meaning_ko)}
                        </p>
                      </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pt-3 border-t border-white/[0.08] flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    data-testid="network-member-recommend-btn"
                    onClick={() => onJumpToMemberRecommend(selectedMember.name_ko)}
                    className="h-10 px-4 rounded-full bg-white hover:bg-white/90 text-[#0B0B0D] text-[12.5px] font-black inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{selectedMember.name_ko} 맞춤 추천 보기</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onJumpToMemberTimeline(selectedMember.name_ko)}
                    className="h-10 px-4 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-white text-[12.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>출연 아카이브 보기</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* 3. Age-Line Editorial Strip (Borderless Hairline Columns) */}
      <section data-testid="member-age-line-map" className="space-y-4">
        <h2
          className="text-[19px] sm:text-[22px] font-black text-white pb-3 border-b"
          style={{ borderColor: 'var(--group-border, rgba(255,255,255,0.08))' }}
        >
          연령 · 라인
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {ageLineGroups.map(([year, lineMembers], idx) => {
            const label =
              idx === 0
                ? '맏이 라인'
                : idx === ageLineGroups.length - 1
                  ? '막내 라인'
                  : `${String(year).slice(2)}즈`;
            return (
              <div key={year} className="space-y-3">
                <div className="flex items-baseline justify-between pb-2 border-b border-white/[0.08]">
                  <span className="text-[18px] font-black text-white tabular-nums">{year}</span>
                  <span className="text-[11.5px] font-bold text-[#9A9AA4]">{label}</span>
                </div>
                <div className="space-y-2.5">
                  {lineMembers.map((m) => (
                    <button
                      key={m.member_id}
                      type="button"
                      onClick={() => {
                        setSelectedMemberId(m.member_id);
                        setSelectedPairId(null);
                      }}
                      className="w-full flex items-center gap-2.5 text-left group cursor-pointer"
                    >
                      <MemberMiniAvatar groupId={groupId} member={m} size={30} />
                      <div className="min-w-0">
                        <span className="text-[14px] font-bold text-[#F5F2EB] group-hover:underline block">
                          {m.name_ko}
                        </span>
                        <span className="text-[12px] text-[#8A8A94] block truncate">
                          {m.position_ko}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. Official Fan Communication Culture (Clean Hairline Rows) */}
      {groupMeta.platform_ecosystem.length > 0 && (
        <section data-testid="group-platform-ecosystem" className="space-y-4">
          <h2
            className="text-[19px] sm:text-[22px] font-black text-white pb-3 border-b"
            style={{ borderColor: 'var(--group-border, rgba(255,255,255,0.08))' }}
          >
            공식 채널
          </h2>

          <div className="divide-y divide-white/[0.08]">
            {groupMeta.platform_ecosystem.map((item) => {
              const cleanGuide = sanitizeUsageGuide(item.usage_guide_ko);
              return (
                <div
                  key={`${item.platform}-${item.channel_name}`}
                  className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 max-w-[760px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[14.5px] font-extrabold text-white">
                        {PLATFORM_LABELS[item.platform] ?? item.platform}
                      </span>
                      <span className="text-[12.5px] text-[#8F8F98]">{item.channel_name}</span>
                      {item.is_paid_dm && (
                        <span className="text-[11px] font-semibold text-[#E5C76B]">
                          · 유료 DM
                        </span>
                      )}
                    </div>
                    {cleanGuide && (
                      <p className="text-[13px] text-[#A2A2AC] leading-relaxed break-keep">
                        {cleanGuide}
                      </p>
                    )}
                  </div>

                  <a
                    href={item.official_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="self-start sm:self-center text-[12.5px] font-bold text-[#D6D6DF] hover:text-white inline-flex items-center gap-1 shrink-0"
                  >
                    <span>바로가기</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 5. External K-Pop Lineage Links (Opt-In Partner Room Doors) */}
      {relatedBridges.length > 0 && (
        <section data-testid="group-external-lineage" className="space-y-4">
          <h2
            className="text-[19px] sm:text-[22px] font-black text-white pb-3 border-b"
            style={{ borderColor: 'var(--group-border, rgba(255,255,255,0.08))' }}
          >
            연관 그룹
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {relatedBridges.map((bridge) => {
              const partnerShort = resolveGroupShortTitle(bridge.partnerGroupId, groups);
              return (
                <article
                  key={bridge.relationshipId}
                  className="pt-3 border-t border-white/[0.10] flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[15.5px] font-black text-white">{partnerShort}</span>
                      <span className="text-[11.5px] font-semibold text-[#9A9AA4]">
                        {sanitizeRelationCopy(bridge.labelKo)}
                      </span>
                    </div>
                    <h3 className="text-[14px] font-bold text-[#E5E5EE] break-keep">
                      {sanitizeRelationCopy(bridge.titleKo)}
                    </h3>
                    <p className="text-[12.5px] text-[#9A9AA4] leading-relaxed line-clamp-3 break-keep">
                      {sanitizeRelationCopy(bridge.meaningKo)}
                    </p>
                  </div>

                  <button
                    type="button"
                    data-testid={`enter-partner-group-${bridge.partnerGroupId}`}
                    onClick={() => onEnterPartnerGroup(bridge.partnerGroupId)}
                    className="self-start text-[12.5px] font-bold text-white hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>{partnerShort}</span>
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
