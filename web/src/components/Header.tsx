import { Heart, Search } from 'lucide-react';
import type { GroupId, GroupMeta } from '../types/idol';
import { GROUP_FALLBACK_META, ORDERED_GROUP_IDS } from '../lib/formatters';
import { BrandWordmark } from './BrandAssets';
import { MemberMiniAvatar } from './MemberPortrait';

export interface BiasQuickJumpItem {
  groupId: GroupId;
  memberId: string;
  nameKo: string;
  portraitPath?: string;
}

export interface HeaderProps {
  activeGroupId: GroupId | null;
  groups: GroupMeta[];
  pinnedBiases?: BiasQuickJumpItem[];
  onNavigateHub: () => void;
  onNavigateGroup: (groupId: GroupId) => void;
  onNavigateMember?: (groupId: GroupId, memberId: string) => void;
  onOpenSearch: () => void;
}

export function Header({
  activeGroupId,
  groups,
  pinnedBiases = [],
  onNavigateHub,
  onNavigateGroup,
  onNavigateMember,
  onOpenSearch,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-40 bg-[#0C0C0E]/92 backdrop-blur-md ed-hairline-b">
      <div className="max-w-[1320px] mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2 sm:gap-5 min-w-0 flex-1">
          <button
            type="button"
            onClick={onNavigateHub}
            data-testid="header-brand-home"
            className="shrink-0 py-1 cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-white/60 rounded"
          >
            <BrandWordmark />
          </button>

          <nav
            aria-label="아티스트 전환"
            className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0 pr-4 ed-nav-scroll-fade sm:[mask-image:none]"
          >
            {ORDERED_GROUP_IDS.map((gid) => {
              const meta = groups.find((g) => g.group_id === gid);
              const label = meta?.title_en ?? GROUP_FALLBACK_META[gid]?.titleEn ?? gid;
              const isActive = activeGroupId === gid;
              return (
                <button
                  key={gid}
                  type="button"
                  onClick={() => onNavigateGroup(gid)}
                  data-testid={`header-nav-${gid}`}
                  className={`px-2.5 sm:px-3 py-1.5 rounded-full text-[12px] sm:text-[13px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#1A1A1E] text-[#F5F5F2]'
                      : 'text-[#A4A4AE] hover:text-[#F5F5F2] hover:bg-[#131316]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {pinnedBiases.length > 0 && onNavigateMember && (
            <div data-testid="header-bias-strip" className="flex items-center gap-1 sm:gap-1.5">
              {pinnedBiases.slice(0, 2).map((bias, idx) => {
                const duplicateName =
                  pinnedBiases.filter((b) => b.nameKo === bias.nameKo).length > 1;
                const groupShort =
                  groups.find((g) => g.group_id === bias.groupId)?.short_title ??
                  GROUP_FALLBACK_META[bias.groupId]?.shortTitle ??
                  bias.groupId;

                return (
                  <button
                    key={`${bias.groupId}:${bias.memberId}`}
                    type="button"
                    onClick={() => onNavigateMember(bias.groupId, bias.memberId)}
                    data-testid={`header-bias-${bias.groupId}-${bias.memberId}`}
                    aria-label={`내 최애 ${groupShort} ${bias.nameKo}`}
                    className={`${
                      idx > 0 ? 'hidden sm:inline-flex' : 'inline-flex'
                    } items-center gap-1 sm:gap-1.5 pl-1 pr-1.5 sm:pr-2.5 py-1 rounded-full bg-[#131316] hover:bg-[#1A1A1E] border border-white/[0.08] text-[12px] font-medium text-[#F5F5F2] transition-colors cursor-pointer whitespace-nowrap shrink-0`}
                  >
                    <MemberMiniAvatar
                      groupId={bias.groupId}
                      member={{
                        member_id: bias.memberId,
                        name_ko: bias.nameKo,
                        portrait_path: bias.portraitPath,
                      }}
                      size={20}
                    />
                    <Heart className="w-3 h-3 fill-current text-[#F5F5F2] shrink-0" />
                    <span className="hidden sm:inline">
                      {bias.nameKo}
                      {duplicateName ? ` (${groupShort})` : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            onClick={onOpenSearch}
            data-testid="header-search-btn"
            aria-label="검색 열기"
            className="h-9 px-2.5 sm:px-3 rounded-full bg-[#131316] hover:bg-[#1A1A1E] text-[#A4A4AE] hover:text-[#F5F5F2] inline-flex items-center gap-1.5 text-[12.5px] font-medium transition-colors cursor-pointer shrink-0"
          >
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">검색</span>
          </button>
        </div>
      </div>
    </header>
  );
}

export default Header;
