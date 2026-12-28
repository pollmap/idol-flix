import type { AgencyId, GroupId, VideoCategory } from '../types/idol';
import {
  AGENCY_META,
  GROUP_FALLBACK_META,
  VIDEO_CATEGORY_META,
} from '../lib/formatters';

export const GROUP_LOGO_PATHS: Record<GroupId, string> = {
  kiiikiii: 'brand/kiiikiii.png',
  ive: 'brand/ive.png',
  monsta_x: 'brand/monsta_x.png',
  illit: 'brand/illit.png',
  seventeen: 'brand/seventeen.png',
  bts: 'brand/bts.png',
  txt: 'brand/txt.png',
  enhypen: 'brand/enhypen.png',
  newjeans: 'brand/newjeans.png',
  boynextdoor: 'brand/boynextdoor.png',
  tws: 'brand/tws.png',
  shinee: 'brand/shinee.png',
  red_velvet: 'brand/red_velvet.png',
  nct_dream: 'brand/nct_dream.png',
  aespa: 'brand/aespa.png',
  riize: 'brand/riize.png',
  hearts2hearts: 'brand/hearts2hearts.png',
  twice: 'brand/twice.png',
  stray_kids: 'brand/stray_kids.png',
  itzy: 'brand/itzy.png',
  nmixx: 'brand/nmixx.png',
  blackpink: 'brand/blackpink.png',
  babymonster: 'brand/babymonster.png',
  izone: 'brand/izone.png',
  stayc: 'brand/stayc.png',
  idle: 'brand/idle.png',
  zb1: 'brand/zb1.png',
};

export function resolveBrandAssetUrl(relativePath: string): string {
  const base =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.BASE_URL === 'string'
      ? import.meta.env.BASE_URL
      : './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${relativePath.replace(/^\/+/, '')}`;
}

export interface IdolFlixLogoProps {
  height?: number;
  className?: string;
  title?: string;
}

export function IdolFlixLogo({
  height = 36,
  className = '',
  title = '아이돌플릭스 27그룹 통합 로고',
}: IdolFlixLogoProps) {
  const src = resolveBrandAssetUrl('brand/idolflix-logo.png');
  const hasExplicitHeightClass = /\bh-\S+/.test(className);
  return (
    <img
      src={src}
      alt={title}
      width={Math.round(height * (840 / 200))}
      height={height}
      decoding="async"
      className={`object-contain select-none shrink-0 block ${className}`}
      style={hasExplicitHeightClass ? undefined : { height: `${height}px`, width: 'auto' }}
    />
  );
}

export interface GroupLogoImgProps {
  groupId: GroupId;
  height?: number;
  className?: string;
  alt?: string;
}

export function GroupLogoImg({
  groupId,
  height = 34,
  className = '',
  alt,
}: GroupLogoImgProps) {
  const src = resolveBrandAssetUrl(GROUP_LOGO_PATHS[groupId] ?? `brand/${groupId}.png`);
  const meta = GROUP_FALLBACK_META[groupId];
  return (
    <img
      src={src}
      alt={alt ?? `${meta?.titleKo ?? groupId} 로고`}
      height={height}
      decoding="async"
      className={`object-contain select-none shrink-0 block ${className}`}
      style={{ maxHeight: `${height}px`, width: 'auto' }}
    />
  );
}

export interface GroupBadgePillProps {
  groupId: GroupId;
  label?: string;
  size?: 'sm' | 'md';
  onMedia?: boolean;
  className?: string;
}

export function GroupBadgePill({
  groupId,
  label,
  size = 'sm',
  onMedia = false,
  className = '',
}: GroupBadgePillProps) {
  const meta = GROUP_FALLBACK_META[groupId];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded font-bold whitespace-nowrap ${
        onMedia
          ? 'bg-[#141414]/90 border border-white/15 backdrop-blur-md text-[#F5F2EB]'
          : 'bg-[#232323] border border-white/12 text-[#F5F2EB]'
      } ${
        size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-[12px]'
      } ${className}`}
    >
      <span
        className="w-2 h-2 rounded-full shrink-0"
        style={{ backgroundColor: meta?.accentColor ?? '#E50914' }}
        aria-hidden="true"
      />
      <span>{label ?? meta?.shortTitle ?? groupId}</span>
    </span>
  );
}

export interface AgencyBadgePillProps {
  agencyId: AgencyId;
  label?: string;
  size?: 'sm' | 'md';
  className?: string;
}

export function AgencyBadgePill({
  agencyId,
  label,
  size = 'sm',
  className = '',
}: AgencyBadgePillProps) {
  const meta = AGENCY_META[agencyId];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[4px] bg-[#1E1E1E] border border-white/12 font-bold whitespace-nowrap text-[#F5F2EB] ${
        size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-[12px]'
      } ${className}`}
    >
      <span
        className="w-2 h-2 rounded-full shrink-0"
        style={{ backgroundColor: meta.accent_color }}
        aria-hidden="true"
      />
      <span>{label ?? meta.short_title}</span>
    </span>
  );
}

export interface CategoryBadgeProps {
  category?: VideoCategory;
  label?: string;
  size?: 'sm' | 'md';
  onMedia?: boolean;
  className?: string;
}

export function CategoryBadge({
  category,
  label,
  size = 'sm',
  onMedia = false,
  className = '',
}: CategoryBadgeProps) {
  const meta = (category && VIDEO_CATEGORY_META[category]) || {
    shortKo: '아카이브',
    color: '#B3B3B3',
    softBg: 'rgba(255, 255, 255, 0.08)',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md font-bold tracking-tight border whitespace-nowrap ${
        onMedia ? 'border-white/15 backdrop-blur-md' : 'border-white/10'
      } ${
        size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-[12px]'
      } ${className}`}
      style={{
        backgroundColor: onMedia ? 'rgba(20, 20, 20, 0.90)' : meta.softBg,
        color: meta.color,
      }}
    >
      <span
        className="w-2 h-2 rounded-full shrink-0"
        style={{ backgroundColor: meta.color }}
        aria-hidden="true"
      />
      <span>{label ?? meta.shortKo}</span>
    </span>
  );
}

export function ShortsChallengeBadge({
  onMedia = false,
  className = '',
}: {
  onMedia?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-extrabold tracking-tight border whitespace-nowrap ${
        onMedia
          ? 'bg-[#0F1F1D]/92 border-[#2DD4BF]/45 text-[#2DD4BF] backdrop-blur-md'
          : 'bg-[#2DD4BF]/15 border-[#2DD4BF]/35 text-[#2DD4BF]'
      } ${className}`}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-[#2DD4BF] shrink-0" aria-hidden="true" />
      <span>쇼츠 · 챌린지</span>
    </span>
  );
}

export interface ArchivalCoverProps {
  title: string;
  subtitle?: string;
  badge?: string;
  groupId?: GroupId;
  category?: VideoCategory;
  compact?: boolean;
  alt?: string;
  className?: string;
}

export function ArchivalCover({
  title,
  subtitle,
  badge,
  groupId = 'kiiikiii',
  category,
  compact = false,
  alt,
  className = '',
}: ArchivalCoverProps) {
  const groupMeta = GROUP_FALLBACK_META[groupId];
  const catMeta = category ? VIDEO_CATEGORY_META[category] : undefined;
  const accent = catMeta?.color ?? groupMeta?.accentColor ?? '#E50914';
  const logoSrc = resolveBrandAssetUrl(GROUP_LOGO_PATHS[groupId] ?? GROUP_LOGO_PATHS.kiiikiii);

  return (
    <div
      role="img"
      aria-label={alt ?? title}
      className={`w-full h-full bg-[#181818] text-white relative flex flex-col justify-between select-none overflow-hidden ${
        compact ? 'p-1.5' : 'p-3.5'
      } ${className}`}
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 82% 24%, rgba(229,9,20,0.18) 0%, rgba(24,24,24,0.96) 76%)',
        }}
      />
      <div
        aria-hidden="true"
        className="absolute bottom-0 left-0 right-0 h-1"
        style={{ backgroundColor: accent }}
      />
      {!compact && (
        <img
          src={logoSrc}
          alt=""
          aria-hidden="true"
          className="absolute right-2.5 bottom-2.5 max-w-[96px] max-h-[56px] object-contain opacity-25 pointer-events-none select-none"
        />
      )}

      {compact ? (
        <div className="relative z-10 w-full h-full flex flex-col items-center justify-center text-center gap-1 px-1">
          <span className="inline-block px-1.5 py-0.5 rounded bg-[#E50914] text-white text-[9px] font-extrabold leading-none tracking-tight">
            {badge ?? groupMeta?.shortTitle ?? '아이돌플릭스'}
          </span>
          <span className="text-[10px] font-bold text-white leading-tight line-clamp-2 break-keep">
            {title}
          </span>
        </div>
      ) : (
        <>
          <div className="relative z-10 flex items-center justify-between gap-2">
            <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#232323] border border-white/15 text-[#F5F2EB] text-[10px] font-black tracking-tight">
              {badge ?? groupMeta?.shortTitle ?? '아이돌플릭스'}
            </span>
            {catMeta && (
              <span
                className="text-[10px] font-bold px-1.5 py-0.5 rounded border border-white/10"
                style={{ backgroundColor: catMeta.softBg, color: catMeta.color }}
              >
                {catMeta.shortKo}
              </span>
            )}
          </div>

          <div className="relative z-10 min-w-0 pr-16">
            <p className="text-[14px] font-extrabold text-white leading-snug line-clamp-2 break-keep">
              {title}
            </p>
            {subtitle && (
              <p className="text-[11px] text-[#B3B3B3] mt-0.5 truncate tabular-nums">
                {subtitle}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
