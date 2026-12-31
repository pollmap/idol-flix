import { useMemo, useState, type ReactNode } from 'react';
import type {
  GroupArchive,
  GroupBundle,
  GroupId,
  GroupMeta,
  GroupPhotoGallery,
  GroupRoomTab,
  PhotoItem,
  SelfVarietySeries,
  SyncMeta,
} from '../types/idol';
import { useBiasStore } from '../lib/biasStore';
import { resolveActiveConceptSet } from '../lib/visualResolver';
import { GroupFeedView } from './GroupFeedView';
import { EraDiscographyView } from './EraDiscographyView';
import { StageProgramView } from './StageProgramView';
import { FancamArchiveView } from './FancamArchiveView';
import { PhotoGalleryView } from './PhotoGalleryView';
import { MembersOverviewView } from './MembersOverviewView';
import { ArchiveTermsView } from './ArchiveTermsView';

export interface GroupRoomProps {
  groupId: GroupId;
  groupMeta: GroupMeta;
  bundle: GroupBundle;
  archive: GroupArchive | null;
  loadingArchive: boolean;
  photoGallery?: GroupPhotoGallery | null;
  loadingPhotoGallery?: boolean;
  selectedConceptSetId?: string | null;
  onSelectConceptSet?: (setId: string) => void;
  groups: GroupMeta[];
  syncMeta: SyncMeta | null;
  activeTab: GroupRoomTab;
  initialStageProgram?: string;
  initialStageEra?: string;
  initialStageMember?: string;
  initialStageQuery?: string;
  initialPhotoQuery?: string;
  initialArchiveQuery?: string;
  onTabChange: (tab: GroupRoomTab) => void;
  onNavigateMember: (memberId: string) => void;
  onNavigateCrossGroupMember?: (groupId: GroupId, memberId: string) => void;
  onOpenPhoto: (photos: PhotoItem[], index: number) => void;
  onOpenEpisodeDrawer: (series: SelfVarietySeries) => void;
  onJumpToStagesWithFilter: (opts: {
    program?: string;
    eraId?: string;
    member?: string;
    query?: string;
  }) => void;
  renderMemberActionSlot?: (memberId: string) => ReactNode;
  renderFancamsSlot?: () => ReactNode;
  renderMembersSlot?: () => ReactNode;
}

const ROOM_TABS: ReadonlyArray<{ id: GroupRoomTab; label: string }> = [
  { id: 'feed', label: '피드' },
  { id: 'eras', label: '활동기' },
  { id: 'stages', label: '무대 · 프로그램' },
  { id: 'fancams', label: '직캠' },
  { id: 'photos', label: '포토' },
  { id: 'members', label: '멤버' },
  { id: 'archive', label: '아카이브' },
];

export function GroupRoom({
  groupId,
  groupMeta,
  bundle,
  archive,
  loadingArchive,
  photoGallery = null,
  loadingPhotoGallery = false,
  selectedConceptSetId = null,
  onSelectConceptSet,
  groups,
  syncMeta,
  activeTab,
  initialStageProgram,
  initialStageEra,
  initialStageMember,
  initialStageQuery,
  initialPhotoQuery,
  initialArchiveQuery,
  onTabChange,
  onNavigateMember,
  onNavigateCrossGroupMember,
  onOpenPhoto,
  onOpenEpisodeDrawer,
  onJumpToStagesWithFilter,
  renderMemberActionSlot,
  renderFancamsSlot,
  renderMembersSlot,
}: GroupRoomProps) {
  const { isBias, toggleBias } = useBiasStore();
  const [localConceptSetId, setLocalConceptSetId] = useState<string | null>(null);
  const activeConceptSet = useMemo(
    () =>
      resolveActiveConceptSet(
        bundle.conceptSets,
        selectedConceptSetId ?? localConceptSetId
      ),
    [bundle.conceptSets, localConceptSetId, selectedConceptSetId]
  );
  const handleSelectConceptSet = onSelectConceptSet ?? setLocalConceptSetId;

  return (
    <div
      data-testid={`group-room-${groupId}`}
      data-group={groupId}
      className="ed-group-ambient min-h-screen"
    >
      {/* Sub-navigation bar */}
      <div className="sticky top-14 z-30 bg-[#0C0C0E]/92 backdrop-blur-md ed-hairline-b">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-5 sm:gap-7 overflow-x-auto no-scrollbar ed-nav-scroll-fade pr-3">
            {ROOM_TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onTabChange(tab.id)}
                  data-testid={`group-tab-${tab.id}`}
                  className={`relative py-3.5 text-[13.5px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    isActive
                      ? 'text-[#F5F5F2]'
                      : 'text-[#767680] hover:text-[#A4A4AE]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#F5F5F2]"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <span className="hidden md:inline text-[12px] text-[#767680] shrink-0 tabular-nums">
            {groupMeta.title_ko} · {groupMeta.fandom_name.split('(')[0].trim()}
          </span>
        </div>
      </div>

      {activeTab === 'feed' && (
        <GroupFeedView
          groupId={groupId}
          groupMeta={groupMeta}
          bundle={bundle}
          archive={archive}
          photoGallery={photoGallery}
          groups={groups}
          syncMeta={syncMeta}
          activeConceptSet={activeConceptSet}
          onSelectConceptSet={handleSelectConceptSet}
          onSwitchTab={onTabChange}
          onNavigateMember={onNavigateMember}
          onOpenPhoto={onOpenPhoto}
          onOpenEpisodeDrawer={onOpenEpisodeDrawer}
          onKeywordJump={(kw) => onJumpToStagesWithFilter({ query: kw })}
          renderMemberActionSlot={renderMemberActionSlot}
        />
      )}

      {activeTab === 'eras' && (
        <EraDiscographyView
          groupId={groupId}
          bundle={bundle}
          archive={archive}
          photoGallery={photoGallery}
          groups={groups}
          onOpenPhoto={onOpenPhoto}
          onJumpToStagesForEra={(eraId, trackQuery) =>
            onJumpToStagesWithFilter({ eraId, query: trackQuery })
          }
        />
      )}

      {activeTab === 'stages' && (
        <StageProgramView
          groupId={groupId}
          groupMeta={groupMeta}
          bundle={bundle}
          archive={archive}
          loadingArchive={loadingArchive}
          groups={groups}
          initialProgramFilter={initialStageProgram}
          initialEraId={initialStageEra}
          initialMember={initialStageMember}
          initialQuery={initialStageQuery}
          onOpenEpisodeDrawer={onOpenEpisodeDrawer}
        />
      )}

      {activeTab === 'fancams' &&
        (renderFancamsSlot ? (
          renderFancamsSlot()
        ) : (
          <FancamArchiveView
            groupId={groupId}
            groupMeta={groupMeta}
            bundle={bundle}
            groups={groups}
            activeConceptSet={activeConceptSet}
          />
        ))}

      {activeTab === 'photos' && (
        <PhotoGalleryView
          groupId={groupId}
          groupMeta={groupMeta}
          bundle={bundle}
          photoGallery={photoGallery}
          loadingGallery={loadingPhotoGallery}
          activeConceptSet={activeConceptSet}
          initialQuery={initialPhotoQuery}
          onOpenLightbox={onOpenPhoto}
        />
      )}

      {activeTab === 'members' &&
        (renderMembersSlot ? (
          renderMembersSlot()
        ) : (
          <MembersOverviewView
            groupId={groupId}
            groupMeta={groupMeta}
            bundle={bundle}
            archive={archive}
            groups={groups}
            photoGallery={photoGallery}
            activeConceptSet={activeConceptSet}
            onSelectConceptSet={handleSelectConceptSet}
            isBias={isBias}
            onToggleBias={toggleBias}
            onNavigateMember={onNavigateMember}
            onNavigateCrossGroupMember={onNavigateCrossGroupMember}
            onOpenPhoto={onOpenPhoto}
          />
        ))}

      {activeTab === 'archive' && (
        <ArchiveTermsView
          groupId={groupId}
          groupMeta={groupMeta}
          bundle={bundle}
          initialQuery={initialArchiveQuery}
          onOpenPhoto={onOpenPhoto}
        />
      )}
    </div>
  );
}

export default GroupRoom;
