import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CalendarRange,
  ChevronDown,
  Compass,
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
  icon: typeof Compass;
}> = [
  { id: 'home', label: '입덕 맛보기', mobileLabel: '맛보기', icon: Compass },
  { id: 'network', label: '멤버 · 관계', mobileLabel: '멤버·관계', icon: Network },
  { id: 'course', label: '연대기 · 아카이브', mobileLabel: '연대기', icon: CalendarRange },
  { id: 'glossary', label: '덕질 사전', mobileLabel: '사전', icon: BookOpen },
  { id: 'recommend', label: '맞춤 추천', mobileLabel: '추천', icon: Sparkles },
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
        className="sticky top-0 z-40 bg-[#0B0B0D]/92 backdrop-blur-md border-b border-white/[0.08]"
      >
        <div
          aria-hidden="true"
          className="h-[2px] w-full"
          style={{ backgroundColor: accent }}
        />

        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 h-14 md:h-[62px] flex items-center justify-between gap-2 lg:gap-4">
          <div className="flex items-center gap-2.5 lg:gap-4 min-w-0">
            <button
              type="button"
              data-testid="back-to-hub-btn"
              onClick={onBackToHub}
              aria-label="아이돌플릭스 전체 허브로 돌아가기"
              className="h-8 px-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[12px] font-semibold text-[#C8C8D0] hover:text-white inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">허브</span>
            </button>

            <div ref={dropdownRef} className="relative flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                data-testid="group-room-logo-btn"
                onClick={() => onTabChange('home')}
                className="flex items-center gap-2 min-w-0 focus:outline-none cursor-pointer"
                aria-label={`${shortTitle} 전용관 입덕 맛보기`}
              >
                <GroupLogoImg
                  groupId={groupId}
                  height={28}
                  className="h-6 sm:h-7 w-auto max-w-[96px] sm:max-w-[118px] object-contain shrink-0"
                />
              </button>

              <button
                type="button"
                data-testid="group-switcher-toggle"
                onClick={() => setSwitcherOpen((prev) => !prev)}
                aria-expanded={switcherOpen}
                aria-label="다른 그룹 전용관으로 전환"
                className="w-7 h-7 rounded-full hover:bg-white/[0.10] text-[#9A9AA3] hover:text-white inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors"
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
                    ? 'text-[#F5C518]'
                    : 'text-[#666670] hover:text-[#F5C518]'
                }`}
              >
                <Star className={`w-3.5 h-3.5 ${isPinned ? 'fill-current' : ''}`} />
              </button>

              {switcherOpen && (
                <div
                  data-testid="group-switcher-menu"
                  className="absolute left-0 top-full mt-2.5 w-[300px] sm:w-[400px] max-h-[70vh] overflow-y-auto rounded-[10px] bg-[#141417] border border-white/[0.12] shadow-[0_24px_60px_rgba(0,0,0,0.9)] p-4 space-y-3.5 z-50"
                >
                  <div className="flex items-center justify-between pb-2.5 border-b border-white/[0.08]">
                    <span className="text-[12px] font-bold text-white">그룹 전용관 이동</span>
                    <button
                      type="button"
                      onClick={onBackToHub}
                      className="text-[11.5px] font-semibold text-[#B5B5BE] hover:text-white cursor-pointer"
                    >
                      전체 27그룹 허브 →
                    </button>
                  </div>

                  {ORDERED_AGENCY_IDS.map((aId) => {
                    const aMeta = resolveAgencyMeta(aId, relationships);
                    const gIds = getGroupIdsInAgency(aId, groups, relationships);
                    return (
                      <div key={aId} className="space-y-1.5">
                        <p className="text-[11px] font-bold text-[#7F7F8A]">{aMeta.short_title}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {gIds.map((gid) => {
                            const m = groups.find((g) => g.group_id === gid);
                            const active = gid === groupId;
                            return (
                              <button
                                key={gid}
                                type="button"
                                onClick={() => onSwitchGroup(gid)}
                                className={`px-2.5 py-1 rounded-full text-[11.5px] font-semibold cursor-pointer transition-colors ${
                                  active
                                    ? 'bg-white text-[#0B0B0D] font-extrabold'
                                    : 'bg-white/[0.05] text-[#CFCFD6] hover:bg-white/[0.12] hover:text-white'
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

            <span aria-hidden="true" className="hidden md:block h-4 w-px bg-white/[0.12] shrink-0" />

            <nav aria-label={`${shortTitle} 전용관 메뉴`} className="hidden md:flex items-center gap-4 lg:gap-5">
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
                    className={`py-1.5 text-[13.5px] whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                      isActive
                        ? 'text-white font-extrabold'
                        : 'border-transparent text-[#8F8F99] hover:text-white font-medium'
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
              className="h-9 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[#D8D8DF] hover:text-white text-[12.5px] font-medium flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline max-w-[130px] truncate">{shortTitle} 검색</span>
              <kbd className="hidden xl:inline text-[10px] font-mono text-[#8A8A93]">Ctrl+K</kbd>
            </button>

            <button
              type="button"
              data-testid="open-youtube-guide-btn"
              onClick={onOpenYouTubeGuide}
              aria-label="YouTube 재생 안내 열기"
              className="h-9 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[#D8D8DF] hover:text-white text-[12px] font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline whitespace-nowrap">
                {urlMode === 'android_intent' ? 'Intent' : '재생 안내'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile 5-Tab Bottom Nav */}
      <nav
        aria-label={`${shortTitle} 모바일 메뉴`}
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 grid grid-cols-5 bg-[#0B0B0D]/95 backdrop-blur-md border-t border-white/[0.08] safe-bottom-nav"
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
                isActive ? 'text-white font-bold' : 'text-[#7F7F8A] font-medium'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-7 h-[2px] rounded-b-full"
                  style={{ backgroundColor: accent }}
                />
              )}
              <Icon className={`w-[18px] h-[18px] ${isActive ? 'stroke-[2.2]' : 'stroke-[1.7]'}`} />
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
