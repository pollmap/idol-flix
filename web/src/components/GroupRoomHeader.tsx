import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CalendarRange,
  ChevronDown,
  Home,
  Network,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
} from 'lucide-react';
import type {
  GroupId,
  GroupMeta,
  GroupRoomTab,
  RelationshipCatalog,
  YouTubeUrlMode,
} from '../types/idol';
import {
  GROUP_FALLBACK_META,
  ORDERED_AGENCY_IDS,
  getGroupIdsInAgency,
  resolveAgencyMeta,
} from '../lib/formatters';
import { GroupLogoImg } from './BrandAssets';

export interface GroupRoomHeaderProps {
  groupId: GroupId;
  groupMeta?: GroupMeta;
  groups: GroupMeta[];
  relationships?: RelationshipCatalog | null;
  activeTab: GroupRoomTab;
  isPinned: boolean;
  urlMode: YouTubeUrlMode;
  onBackToHub: () => void;
  onSwitchGroup: (groupId: GroupId) => void;
  onTabChange: (tab: GroupRoomTab) => void;
  onTogglePin: (groupId: GroupId) => void;
  onOpenSearch: () => void;
  onOpenYouTubeGuide: () => void;
}

const ROOM_TABS: ReadonlyArray<{
  id: GroupRoomTab;
  label: string;
  mobileLabel: string;
  icon: typeof Home;
}> = [
  { id: 'home', label: '홈', mobileLabel: '홈', icon: Home },
  { id: 'network', label: '멤버 · 관계', mobileLabel: '멤버·관계', icon: Network },
  { id: 'course', label: '입덕 · 연대기', mobileLabel: '입덕·연대기', icon: CalendarRange },
  { id: 'glossary', label: '덕질 사전', mobileLabel: '덕질사전', icon: BookOpen },
  { id: 'recommend', label: '맞춤 추천', mobileLabel: '맞춤추천', icon: Sparkles },
];

export function GroupRoomHeader({
  groupId,
  groupMeta,
  groups,
  relationships = null,
  activeTab,
  isPinned,
  urlMode,
  onBackToHub,
  onSwitchGroup,
  onTabChange,
  onTogglePin,
  onOpenSearch,
  onOpenYouTubeGuide,
}: GroupRoomHeaderProps) {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const fb = GROUP_FALLBACK_META[groupId];
  const accent = groupMeta?.accent_color ?? fb.accentColor;
  const shortTitle = groupMeta?.short_title ?? fb.shortTitle;

  useEffect(() => {
    setSwitcherOpen(false);
  }, [groupId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenSearch();
      } else if (e.key === 'Escape' && switcherOpen) {
        setSwitcherOpen(false);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (
        switcherOpen &&
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setSwitcherOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onMouseDown);
    };
  }, [onOpenSearch, switcherOpen]);

  return (
    <>
      <header
        data-testid="group-room-header"
        className="sticky top-0 z-40 bg-[#141414]/95 backdrop-blur-md border-b border-white/10"
      >
        <div
          aria-hidden="true"
          className="h-[2.5px] w-full"
          style={{ backgroundColor: accent }}
        />

        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10 h-14 md:h-[64px] flex items-center justify-between gap-2 lg:gap-4">
          <div className="flex items-center gap-2 lg:gap-3.5 min-w-0">
            <button
              type="button"
              data-testid="back-to-hub-btn"
              onClick={onBackToHub}
              aria-label="아이돌플릭스 전체 허브로 돌아가기"
              className="h-8 px-2.5 rounded-[4px] bg-[#202020] hover:bg-[#2C2C2C] border border-white/10 text-[12px] font-bold text-[#D2D2D2] hover:text-white inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">허브</span>
            </button>

            {/* Dedicated Group Logo + Quick Switcher */}
            <div ref={dropdownRef} className="relative flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                data-testid="group-room-logo-btn"
                onClick={() => onTabChange('home')}
                className="flex items-center gap-2 min-w-0 focus:outline-none cursor-pointer"
                aria-label={`${shortTitle} 전용관 홈`}
              >
                <GroupLogoImg
                  groupId={groupId}
                  height={30}
                  className="h-6 sm:h-7 w-auto max-w-[100px] sm:max-w-[126px] object-contain shrink-0"
                />
                <span className="hidden xl:inline text-[12px] font-extrabold text-[#B3B3B3] whitespace-nowrap">
                  전용관
                </span>
              </button>

              <button
                type="button"
                data-testid="group-switcher-toggle"
                onClick={() => setSwitcherOpen((prev) => !prev)}
                aria-expanded={switcherOpen}
                aria-label="다른 그룹 전용관으로 전환"
                className="w-7 h-7 rounded-[4px] bg-white/6 hover:bg-white/14 text-[#B3B3B3] hover:text-white inline-flex items-center justify-center shrink-0 cursor-pointer"
              >
                <ChevronDown
                  className={`w-4 h-4 transition-transform ${switcherOpen ? 'rotate-180' : ''}`}
                />
              </button>

              <button
                type="button"
                data-testid="group-pin-toggle"
                onClick={() => onTogglePin(groupId)}
                aria-pressed={isPinned}
                aria-label={isPinned ? `${shortTitle} 최애관 고정 해제` : `${shortTitle} 최애관 상단 고정`}
                title={isPinned ? '허브 최애관 고정됨' : '허브 최애관 상단 고정'}
                className={`w-7 h-7 rounded-full inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                  isPinned
                    ? 'text-[#F5C518] bg-[#F5C518]/15'
                    : 'text-[#777] hover:text-[#F5C518] hover:bg-white/10'
                }`}
              >
                <Star className={`w-3.5 h-3.5 ${isPinned ? 'fill-current' : ''}`} />
              </button>

              {switcherOpen && (
                <div
                  data-testid="group-switcher-menu"
                  className="absolute left-0 top-full mt-2 w-[310px] sm:w-[420px] max-h-[70vh] overflow-y-auto rounded-[8px] bg-[#1A1A1A] border border-white/15 shadow-[0_20px_50px_rgba(0,0,0,0.85)] p-3.5 space-y-3 z-50"
                >
                  <div className="flex items-center justify-between pb-2 border-b border-white/10">
                    <span className="text-[11.5px] font-extrabold text-[#F5F2EB]">
                      다른 그룹 전용관으로 이동
                    </span>
                    <button
                      type="button"
                      onClick={onBackToHub}
                      className="text-[11px] font-bold text-[#F5C518] hover:underline cursor-pointer"
                    >
                      전체 허브 보기 →
                    </button>
                  </div>

                  {ORDERED_AGENCY_IDS.map((aId) => {
                    const aMeta = resolveAgencyMeta(aId, relationships);
                    const gIds = getGroupIdsInAgency(aId, groups, relationships);
                    return (
                      <div key={aId} className="space-y-1.5">
                        <p
                          className="text-[10.5px] font-extrabold uppercase tracking-wider"
                          style={{ color: aMeta.accent_color }}
                        >
                          {aMeta.short_title}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {gIds.map((gid) => {
                            const m = groups.find((g) => g.group_id === gid);
                            const active = gid === groupId;
                            return (
                              <button
                                key={gid}
                                type="button"
                                onClick={() => onSwitchGroup(gid)}
                                className={`px-2.5 py-1 rounded-[4px] text-[11.5px] font-bold border cursor-pointer transition-colors ${
                                  active
                                    ? 'bg-[#F5F2EB] border-[#F5F2EB] text-[#141414]'
                                    : 'bg-[#141414] border-white/10 text-[#CFCFCF] hover:bg-[#252525] hover:text-white'
                                }`}
                              >
                                {m?.short_title ?? GROUP_FALLBACK_META[gid].shortTitle}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <span aria-hidden="true" className="hidden md:block h-4 w-px bg-white/15 shrink-0" />

            {/* Desktop 5 Group-Exclusive Tabs */}
            <nav aria-label={`${shortTitle} 전용관 메뉴`} className="hidden md:flex items-center gap-0.5 lg:gap-1">
              {ROOM_TABS.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-testid={`room-tab-${tab.id}`}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => onTabChange(tab.id)}
                    style={isActive ? { borderBottomColor: accent } : undefined}
                    className={`px-2.5 lg:px-3 py-1.5 text-[13px] lg:text-[13.5px] whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                      isActive
                        ? 'text-[#F5F2EB] font-extrabold'
                        : 'border-transparent text-[#A8A8A8] hover:text-white font-medium'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              data-testid="header-search-btn"
              onClick={onOpenSearch}
              aria-label={`${shortTitle} 전용관 검색 열기 (Ctrl+K)`}
              className="h-9 px-2.5 xl:px-3 rounded-[4px] bg-[#1D1D1D] hover:bg-[#2A2A2A] border border-white/15 text-white text-[12.5px] font-medium flex items-center gap-1.5 xl:gap-2 shrink-0 cursor-pointer"
            >
              <Search className="w-4 h-4 text-[#D2D2D2] shrink-0" />
              <span className="hidden lg:inline text-[#B3B3B3] max-w-[140px] truncate">
                {shortTitle} 내 검색
              </span>
              <kbd className="hidden xl:inline-flex items-center px-1.5 py-0.5 rounded bg-[#2B2B2B] text-[10px] font-mono text-[#9A9A9A] border border-white/10">
                Ctrl+K
              </kbd>
            </button>

            <button
              type="button"
              data-testid="open-youtube-guide-btn"
              onClick={onOpenYouTubeGuide}
              aria-label="YouTube 재생 안내 열기"
              className="h-9 px-2.5 lg:px-3 rounded-[4px] bg-[#232323] hover:bg-[#333333] border border-white/15 text-white text-[12px] font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#E50914] shrink-0" />
              <span className="hidden lg:inline whitespace-nowrap">
                {urlMode === 'android_intent' ? 'Intent' : 'YouTube 안내'}
              </span>
              <span className="lg:hidden whitespace-nowrap">안내</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile 5-Tab Bottom Nav inside Group Room */}
      <nav
        aria-label={`${shortTitle} 모바일 메뉴`}
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 grid grid-cols-5 bg-[#141414]/95 backdrop-blur-md border-t border-white/10 safe-bottom-nav"
      >
        {ROOM_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`mobile-room-tab-${tab.id}`}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onTabChange(tab.id)}
              className={`min-h-[52px] min-w-0 flex flex-col items-center justify-center gap-1 px-1 relative cursor-pointer ${
                isActive ? 'text-white font-bold' : 'text-[#808080] font-medium'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[2px] rounded-b-full"
                  style={{ backgroundColor: accent }}
                />
              )}
              <Icon className={`w-[18px] h-[18px] ${isActive ? 'stroke-[2.3]' : 'stroke-[1.8]'}`} />
              <span className="text-[10px] leading-none truncate max-w-full">
                {tab.mobileLabel}
              </span>
            </button>
          );
        })}
      </nav>
    </>
  );
}

export default GroupRoomHeader;
