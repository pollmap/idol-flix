export const ACTIVE_GROUP_IDS = ['kiiikiii', 'illit', 'ive', 'izone'] as const;
export type GroupId = (typeof ACTIVE_GROUP_IDS)[number];
export type AgencyId = 'starship' | 'hybe' | 'yg_premier' | string;
export type ActiveGroupFilter = 'all' | GroupId;

export type GroupRoomTab =
  | 'feed'
  | 'eras'
  | 'stages'
  | 'fancams'
  | 'photos'
  | 'members'
  | 'archive';

export type VideoCategory =
  | 'self_variety'
  | 'mv_concept'
  | 'stage_perf'
  | 'live_vocal'
  | 'guest_variety'
  | 'behind_live'
  | 'meme_viral'
  | 'shorts_challenge';

export type VideoAvailability =
  | 'official_full'
  | 'official_live_archive'
  | 'official_performance'
  | 'official_clip';

export type GlossaryCategory =
  | 'fandom_term'
  | 'legend_meme'
  | 'member_quote'
  | 'nickname_chemi'
  | 'platform_culture';

export type ProgramTag =
  | '리무진서비스'
  | '딩고'
  | '잇츠라이브'
  | 'STUDIO CHOOM'
  | '자체 예능'
  | '인기가요'
  | '뮤직뱅크'
  | '쇼! 음악중심'
  | '엠카운트다운'
  | '쇼츠'
  | '예능 · 비하인드'
  | '공식 채널';

export type FancamType = '직캠' | '페이스캠' | '입덕직캠' | '원테이크' | '풀캠';
export type BroadcastShow =
  | '인기가요'
  | '뮤직뱅크'
  | '쇼! 음악중심'
  | '엠카운트다운'
  | 'STUDIO CHOOM'
  | '기타';

export type PhotoKind = 'member' | 'group' | 'album' | 'lightstick';
export type GalleryPhotoCategory =
  | 'official_concept'
  | 'editorial_press'
  | 'stage_fancam'
  | 'behind_daily'
  | 'album_goods';
export type PhotoType =
  | 'official_concept'
  | 'editorial_magazine'
  | 'event_press'
  | 'stage_photo'
  | 'album_goods'
  | 'video_still';
export type PhotoShotScope = 'solo' | 'unit' | 'group';
export type PhotoAspect = 'portrait' | 'landscape' | 'square';
export type DurationBucket = 'all' | 'shorts' | 'medium' | 'long';

export interface ConceptSet {
  set_id: string;
  era_id?: string | null;
  title_ko: string;
  date?: string;
  source_note?: string;
  group_photo_path?: string | null;
  member_portraits: Record<string, string>;
}

export interface GroupConceptSets {
  group_id: GroupId;
  default_set_id: string;
  sets: ConceptSet[];
}

export interface GalleryPhotoItem {
  id: string;
  group_id: GroupId;
  member_ids: string[];
  shot_scope?: PhotoShotScope;
  photo_type?: PhotoType;
  category: GalleryPhotoCategory;
  era_id?: string | null;
  concept_tag?: string | null;
  title_ko: string;
  date?: string | null;
  width?: number;
  height?: number;
  aspect?: PhotoAspect;
  thumb_url: string;
  full_url: string;
  source_name: string;
  cors_download?: boolean;
  view_count?: number | null;
  popularity_score?: number | null;
  source_url?: string;
  license?: string;
  caption_ko?: string;
}

export interface GroupPhotoGallery {
  group_id: GroupId;
  updated_at?: string;
  total_count: number;
  real_photo_count?: number;
  video_still_count?: number;
  counts_by_member: Record<string, number>;
  counts_by_member_real?: Record<string, number>;
  counts_by_member_solo_real?: Record<string, number>;
  counts_by_photo_type?: Record<string, number>;
  counts_by_shot_scope?: Record<string, number>;
  counts_by_category: Record<string, number>;
  items: GalleryPhotoItem[];
}

export interface SyncMeta {
  synced_at: string;
  synced_at_kst: string;
  groups: GroupId[];
  sources?: string[];
  total_photos?: number;
  total_videos?: number;
  total_fancams?: number;
}

export interface CrossGroupMemberLink {
  group_id: GroupId;
  member_id: string;
  label_ko: string;
}

export interface MemberProfile {
  member_id: string;
  name_ko: string;
  name_en: string;
  birth_year: number;
  position_ko: string;
  representative_color?: string;
  nicknames: string[];
  signature_hook_ko: string;
  portrait_path?: string;
  hero_photo_path?: string;
  real_photo_count?: number;
  solo_photo_count?: number;
  fancam_count?: number;
  cross_group_link?: CrossGroupMemberLink | null;
}

export interface MemberSoloHighlight {
  video_id: string;
  title_ko: string;
  note_ko?: string;
  category?: string;
  published_at?: string;
}

export interface MemberCareerMilestone {
  date: string;
  title_ko: string;
  detail_ko?: string;
  note_ko?: string;
}

export interface MemberSourceRef {
  label: string;
  url: string;
}

export interface MemberDetailProfile {
  member_id: string;
  name_ko: string;
  name_en: string;
  full_name_ko: string;
  full_name_hanja?: string | null;
  birth_date: string;
  birth_year: number;
  birth_place: string;
  nationality: string;
  height_cm?: number | null;
  blood_type?: string | null;
  mbti?: string | null;
  position_ko: string;
  education?: string | null;
  agency_role_note?: string | null;
  portrait_path: string;
  hero_photo_path: string;
  real_photo_count?: number;
  solo_photo_count?: number;
  fancam_count?: number;
  cross_group_link?: CrossGroupMemberLink | null;
  nicknames: string[];
  signature_hook_ko: string;
  vocal_performance_note_ko: string;
  variety_character_note_ko: string;
  solo_highlights: MemberSoloHighlight[];
  career_milestones: MemberCareerMilestone[];
  sources: MemberSourceRef[];
}

export interface PlatformEcosystemItem {
  platform: 'weverse' | 'bubble' | 'fromm' | 'youtube' | 'instagram' | 'tiktok' | 'x';
  channel_name: string;
  official_url: string;
  usage_guide_ko: string;
  is_paid_dm: boolean;
}

export interface GroupMeta {
  group_id: GroupId;
  agency_id: AgencyId;
  generation: '5th' | '4th' | string;
  is_anchor?: boolean;
  debut_date: string;
  years_label: string;
  title_ko: string;
  short_title: string;
  title_en: string;
  fandom_name: string;
  lightstick_name: string;
  accent_color: string;
  logo_path: string;
  hero_photo_path?: string;
  latest_era_id?: string;
  summary_ko: string;
  members: MemberProfile[];
  platform_ecosystem: PlatformEcosystemItem[];
  video_count: number;
  archive_video_count?: number;
  fancam_count?: number;
  photo_count?: number;
  era_count: number;
  glossary_count: number;
  roadmap_step_count?: number;
  self_variety_series_count: number;
  category_counts: Record<VideoCategory, number>;
}

export interface ArchiveVideoItem {
  video_id: string;
  group_id: GroupId;
  era_id?: string | null;
  category: VideoCategory;
  program_tag?: ProgramTag | string;
  title_ko: string;
  channel_id: string;
  channel_name: string;
  published_at?: string | null;
  duration_sec: number;
  view_count?: number | null;
  featured_members: string[];
  tags: string[];
  is_short: boolean;
  thumbnail_url: string;
  hq_thumbnail_url: string;
}

export interface GroupArchive {
  group_id: GroupId;
  total_count: number;
  category_counts: Record<VideoCategory, number>;
  items: ArchiveVideoItem[];
}

export interface IdolVideo {
  video_id: string;
  group_id: GroupId;
  era_id: string;
  category: VideoCategory;
  availability: VideoAvailability;
  program_tag?: ProgramTag | string;
  title_ko: string;
  channel_id: string;
  channel_name: string;
  published_at: string;
  duration_sec: number;
  view_count?: number | null;
  series_id?: string | null;
  series_title_ko?: string | null;
  episode_index?: number | null;
  featured_members: string[];
  tags: string[];
  summary_ko: string;
  stanning_hook_ko?: string;
  thumbnail_url: string;
  hq_thumbnail_url: string;
  is_recommended_entry?: boolean;
}

export interface SelfVarietySeries {
  series_id: string;
  group_id: GroupId;
  title_ko: string;
  summary_ko: string;
  official_playlist_id?: string | null;
  starter_video_id: string;
  episode_video_ids: string[];
}

export interface GroupCatalog {
  group_id: GroupId;
  videos: IdolVideo[];
  self_variety_series: SelfVarietySeries[];
}

export interface EraTrack {
  track_number?: number;
  title: string;
  is_title_track?: boolean;
  duration_label?: string;
}

export interface IdolEra {
  era_id: string;
  group_id: GroupId;
  title_ko: string;
  title_track: string;
  release_date: string;
  era_type:
    | 'debut'
    | 'single'
    | 'mini_album'
    | 'full_album'
    | 'special'
    | 'unit'
    | 'japan_release'
    | string;
  region?: 'kr' | 'jp' | 'global' | string;
  cover_path?: string;
  tracks?: Array<EraTrack | string>;
  concept_summary_ko: string;
  highlight_note_ko: string;
  key_video_ids: string[];
  music_show_wins_count?: number;
  encore_video_id?: string | null;
  fanchant_video_id?: string | null;
  special_stage_video_ids?: string[];
  milestone_badges_ko?: string[];
  real_photo_count?: number;
}

export interface ChemistryPair {
  pair_id: string;
  pair_name_ko: string;
  member_ids: string[];
  tagline_ko: string;
  description_ko: string;
  highlight_video_id?: string | null;
}

export interface GroupRoadmap {
  group_id: GroupId;
  steps?: unknown[];
  chemistry_pairs: ChemistryPair[];
}

export interface GlossaryEntry {
  entry_id: string;
  group_id: GroupId;
  category: GlossaryCategory;
  term_ko: string;
  reading_or_alias?: string | null;
  meaning_ko: string;
  context_ko: string;
  era_id?: string | null;
  era_title_ko?: string | null;
  featured_members: string[];
  origin_video_id?: string | null;
  origin_timestamp_sec?: number | null;
  photo_id?: string | null;
  photo_path?: string | null;
}

export interface FancamItem {
  video_id: string;
  group_id: GroupId;
  member_id: string;
  fancam_type: FancamType | string;
  broadcast_show: BroadcastShow | string;
  program_tag: ProgramTag | string;
  song_title?: string;
  era_id?: string | null;
  title_ko: string;
  channel_name: string;
  published_at?: string | null;
  duration_sec: number;
  view_count?: number | null;
  thumbnail_url: string;
  hq_thumbnail_url: string;
}

export interface GroupFancams {
  group_id: GroupId;
  total_count: number;
  items: FancamItem[];
}

export interface PhotoItem {
  photo_id: string;
  group_id: GroupId;
  kind: PhotoKind;
  member_ids: string[];
  era_id?: string | null;
  concept_tag?: string | null;
  category?: GalleryPhotoCategory;
  photo_type?: PhotoType;
  shot_scope?: PhotoShotScope;
  aspect?: PhotoAspect;
  title_ko: string;
  caption_ko?: string;
  date_label: string;
  width: number;
  height: number;
  src: string;
  thumb_src?: string;
  download_filename: string;
  source_name: string;
  source_url?: string;
  license?: string;
  cors_download?: boolean;
  view_count?: number | null;
  popularity_score?: number | null;
}

export interface GroupPhotos {
  group_id: GroupId;
  total_count: number;
  items: PhotoItem[];
}

export interface LiveFeedVideoItem {
  video_id: string;
  group_id: GroupId;
  title_ko: string;
  channel_name: string;
  published_at: string;
  duration_sec: number;
  view_count?: number | null;
  views_per_day?: number | null;
  program_tag?: ProgramTag | string;
  category?: VideoCategory;
  era_id?: string | null;
  featured_members?: string[];
  is_short?: boolean;
  thumbnail_url: string;
  hq_thumbnail_url: string;
}

export interface TrendingKeyword {
  keyword: string;
  count: number;
  kind?: string;
  sample_video_id?: string | null;
}

export interface GroupLiveFeed {
  group_id: GroupId;
  synced_at: string;
  latest_uploads: LiveFeedVideoItem[];
  trending_velocity: LiveFeedVideoItem[];
  top_viewed: LiveFeedVideoItem[];
  trending_keywords: TrendingKeyword[];
}

export interface HubVideoUnit {
  id: string;
  video_id: string;
  group_id: GroupId;
  era_id?: string;
  category: VideoCategory;
  availability?: VideoAvailability;
  program_tag?: ProgramTag | string;
  title_ko: string;
  summary_ko?: string;
  channel_name: string;
  published_at: string;
  duration_sec: number;
  view_count?: number | null;
  views_per_day?: number | null;
  featured_members: string[];
  series_title_ko?: string | null;
  is_short?: boolean;
  thumbnail_url: string;
  hq_thumbnail_url: string;
}

export interface HubIndex {
  generated_at: string;
  synced_at?: string;
  synced_at_kst?: string;
  hero_candidates?: HubVideoUnit[];
  latest_uploads?: HubVideoUnit[];
  trending_velocity?: HubVideoUnit[];
  featured_photos?: PhotoItem[];
  themed_rails?: Array<{
    rail_id: string;
    title_ko: string;
    subtitle_ko: string;
    items: HubVideoUnit[];
  }>;
}

export interface SearchIndexEntry {
  id: string;
  kind: 'video' | 'fancam' | 'photo' | 'member' | 'era' | 'term';
  group_id: GroupId;
  video_id?: string;
  era_id?: string;
  member_id?: string;
  photo_id?: string;
  entry_id?: string;
  category?: VideoCategory;
  program_tag?: string;
  title_ko: string;
  subtitle_ko?: string;
  channel_name?: string;
  summary_ko?: string;
  published_at?: string;
  duration_sec?: number;
  view_count?: number | null;
  featured_members?: string[];
  tags?: string[];
  series_title_ko?: string | null;
  thumbnail_url?: string;
  hq_thumbnail_url?: string;
  src?: string;
  glossary_terms?: string[];
}

export interface CoverageReport {
  group_id: GroupId;
  generated_at: string;
  total_videos: number;
  archive_video_count?: number;
  era_count: number;
  glossary_count: number;
  fancam_count?: number;
  photo_count?: number;
}

export interface GroupBundle {
  group_id: GroupId;
  meta?: GroupMeta;
  catalog: GroupCatalog;
  eras: IdolEra[];
  members: MemberDetailProfile[];
  fancams: GroupFancams;
  photos: GroupPhotos;
  photosPreview?: GroupPhotoGallery | null;
  conceptSets?: GroupConceptSets | null;
  liveFeed: GroupLiveFeed | null;
  roadmap: GroupRoadmap;
  glossary: GlossaryEntry[];
  coverageReport?: CoverageReport;
}

export interface InitialHubData {
  groups: GroupMeta[];
  hub: HubIndex;
  syncMeta: SyncMeta | null;
}

export interface VideoLinkPlan {
  isAvailable: boolean;
  primaryUrl: string | null;
  shortShareUrl: string | null;
  playlistId: string | null;
  watchListUrls: string[];
  totalVideos: number;
}
