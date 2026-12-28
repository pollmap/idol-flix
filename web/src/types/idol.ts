export type GroupId =
  | 'kiiikiii'
  | 'ive'
  | 'monsta_x'
  | 'illit'
  | 'seventeen'
  | 'bts'
  | 'txt'
  | 'enhypen'
  | 'newjeans'
  | 'boynextdoor'
  | 'tws'
  | 'shinee'
  | 'red_velvet'
  | 'nct_dream'
  | 'aespa'
  | 'riize'
  | 'hearts2hearts'
  | 'twice'
  | 'stray_kids'
  | 'itzy'
  | 'nmixx'
  | 'blackpink'
  | 'babymonster'
  | 'izone'
  | 'stayc'
  | 'idle'
  | 'zb1';

export type AgencyId = 'starship' | 'hybe' | 'sm' | 'jyp' | 'yg_premier';
export type GenerationId = '2nd' | '3rd' | '4th' | '5th';
export type ActiveGroupFilter = 'all' | GroupId;
export type ActiveAgencyFilter = 'all' | AgencyId;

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

export type RelationshipType =
  | 'agency_sibling'
  | 'direct_lineage'
  | 'gen_peer'
  | 'variety_crossover'
  | 'concept_twin'
  | 'survival_alumni'
  | 'producer_creative'
  | 'challenge_collab';

export type NavTab = 'home' | 'onboarding' | 'timeline' | 'glossary' | 'random';

export type HubTab = 'gate' | 'atlas';
export type GroupRoomTab = 'home' | 'network' | 'course' | 'glossary' | 'recommend';

export type DurationBucket = 'all' | 'shorts' | 'medium' | 'long';
export type GroupRecommendMood =
  | 'balanced'
  | 'variety_laugh'
  | 'stage_live'
  | 'shorts_binge'
  | 'behind_daily'
  | 'hidden_gems';

export type YouTubeUrlMode = 'https' | 'android_intent';

export interface MemberProfile {
  member_id: string;
  name_ko: string;
  name_en: string;
  birth_year: number;
  position_ko: string;
  emoji: string;
  representative_color: string;
  nicknames: string[];
  signature_hook_ko: string;
  portrait_path?: string;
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
  generation: GenerationId;
  is_anchor: boolean;
  debut_date: string;
  years_label: string;
  title_ko: string;
  short_title: string;
  title_en: string;
  fandom_name: string;
  lightstick_name: string;
  accent_color: string;
  logo_path: string;
  summary_ko: string;
  members: MemberProfile[];
  platform_ecosystem: PlatformEcosystemItem[];
  video_count: number;
  archive_video_count?: number;
  era_count: number;
  glossary_count: number;
  roadmap_step_count: number;
  self_variety_series_count: number;
  category_counts: Record<VideoCategory, number>;
}

export interface ArchiveVideoItem {
  video_id: string;
  group_id: GroupId;
  era_id?: string | null;
  category: VideoCategory;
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
  title_ko: string;
  channel_id: string;
  channel_name: string;
  published_at: string;
  duration_sec: number;
  series_id?: string | null;
  series_title_ko?: string | null;
  episode_index?: number | null;
  featured_members: string[];
  tags: string[];
  summary_ko: string;
  stanning_hook_ko: string;
  thumbnail_url: string;
  hq_thumbnail_url: string;
  is_recommended_entry: boolean;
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

export interface IdolEra {
  era_id: string;
  group_id: GroupId;
  title_ko: string;
  title_track: string;
  release_date: string;
  era_type: 'debut' | 'single' | 'mini_album' | 'full_album' | 'special' | 'unit';
  concept_summary_ko: string;
  highlight_note_ko: string;
  key_video_ids: string[];
}

export interface RoadmapStep {
  step_number: 1 | 2 | 3 | 4;
  step_key: 'open_door' | 'self_variety' | 'live_stage' | 'deep_dive';
  title_ko: string;
  subtitle_ko: string;
  goal_ko: string;
  recommended_video_ids: string[];
  tip_ko: string;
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
  steps: RoadmapStep[];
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
}

export interface CategoryMeta {
  id: VideoCategory;
  label_ko: string;
  short_ko: string;
  color: string;
  description_ko: string;
}

export interface HubVideoUnit {
  id: string;
  video_id: string;
  group_id: GroupId;
  agency_id: AgencyId;
  generation: GenerationId;
  era_id: string;
  category: VideoCategory;
  availability: VideoAvailability;
  title_ko: string;
  summary_ko: string;
  stanning_hook_ko: string;
  channel_name: string;
  published_at: string;
  duration_sec: number;
  featured_members: string[];
  series_title_ko?: string | null;
  thumbnail_url: string;
  hq_thumbnail_url: string;
  is_recommended_entry: boolean;
  rank_reason_ko?: string;
}

export interface RankedTop10Item {
  unit: HubVideoUnit | IdolVideo;
  rank: number;
  score: number;
  rank_reason_ko: string;
}

export interface HubThemedRail {
  rail_id: string;
  title_ko: string;
  subtitle_ko: string;
  category_filter?: VideoCategory | null;
  group_filter?: GroupId | null;
  items: HubVideoUnit[];
}

export interface GenerationYearCell {
  year: number;
  group_id: GroupId;
  generation: GenerationId;
  video_count: number;
  era_count: number;
  category_counts: Record<VideoCategory, number>;
}

export interface GroupDnaAxis {
  axis_id: VideoCategory;
  label_ko: string;
  score: number;
  count: number;
}

export interface GroupDnaProfile {
  group_id: GroupId;
  axes: GroupDnaAxis[];
  representative_video_id: string;
}

export interface HubAtlasOverview {
  generation_year_matrix: GenerationYearCell[];
  group_dna_profiles: GroupDnaProfile[];
  contact_sheet: HubVideoUnit[];
}

export interface HubIndex {
  generated_at: string;
  categories: CategoryMeta[];
  hero_candidates: HubVideoUnit[];
  top10_pool: HubVideoUnit[];
  themed_rails: HubThemedRail[];
  random_pool: HubVideoUnit[];
  atlas_overview: HubAtlasOverview;
}

export interface AgencyMeta {
  agency_id: AgencyId;
  title_ko: string;
  short_title: string;
  accent_color: string;
  group_ids: GroupId[];
  meaning_ko: string;
  core_dna: string;
  signature_traits: string[];
}

export interface BridgeVideoRef {
  group_id: GroupId;
  video_id: string;
  title_ko: string;
  role_ko: string;
}

export interface GroupRelationship {
  id: string;
  source_group_id: GroupId;
  target_group_id: GroupId;
  relationship_type: RelationshipType;
  label_ko: string;
  bidirectional: boolean;
  strength: number;
  title_ko: string;
  meaning_ko: string;
  shared_context: string[];
  bridge_videos: BridgeVideoRef[];
}

export interface RelationshipCatalog {
  generated_at: string;
  agencies: AgencyMeta[];
  relationships: GroupRelationship[];
}

export interface SearchIndexEntry {
  id: string;
  kind: 'video';
  group_id: GroupId;
  agency_id: AgencyId;
  generation: GenerationId;
  era_id: string;
  category: VideoCategory;
  availability: VideoAvailability;
  title_ko: string;
  channel_name: string;
  summary_ko: string;
  published_at: string;
  duration_sec: number;
  featured_members: string[];
  tags: string[];
  series_title_ko?: string | null;
  thumbnail_url: string;
  hq_thumbnail_url: string;
  glossary_terms: string[];
}

export interface ThumbnailProbeStats {
  verified_live_count: number;
  optimistic_fallback_count: number;
  maxres_count: number;
  sd_count: number;
  hq_count: number;
  mq_count: number;
  rejected_count: number;
}

export interface CoverageReport {
  group_id: GroupId;
  generated_at: string;
  total_videos: number;
  archive_video_count?: number;
  playable_videos: number;
  era_count: number;
  glossary_count: number;
  roadmap_step_count: number;
  self_variety_series_count: number;
  category_counts: Record<VideoCategory, number>;
  thumbnail_probe_stats: ThumbnailProbeStats;
}

export interface UnifiedCoverageReport {
  generated_at: string;
  total_groups: number;
  total_videos: number;
  total_archive_videos?: number;
  total_eras: number;
  total_glossary_entries: number;
  groups: Record<GroupId, CoverageReport>;
  overall_thumbnail_probe: ThumbnailProbeStats;
}

export interface GroupBundle {
  group_id: GroupId;
  meta?: GroupMeta;
  catalog: GroupCatalog;
  eras: IdolEra[];
  roadmap: GroupRoadmap;
  glossary: GlossaryEntry[];
  coverageReport?: CoverageReport;
}

export interface InitialHubData {
  groups: GroupMeta[];
  hub: HubIndex;
  relationships: RelationshipCatalog;
}

export interface YouTubeExportBundle {
  videoIds: string[];
  idsNewline: string;
  idsComma: string;
  urlsNewline: string;
  watchVideosUrls: string[];
}

export interface YouTubeQueueBatch {
  batchIndex: number;
  label: string;
  videoIds: string[];
  httpsUrl: string;
  url: string;
  videos: Array<{
    videoId: string;
    title: string;
    groupId: GroupId;
    durationSec: number;
    httpsUrl: string;
    url: string;
  }>;
}

export interface YouTubeLinkPlan {
  isAvailable: boolean;
  level: 1 | 2 | 3 | null;
  strategyLabel: string;
  primaryUrl: string | null;
  primaryHttpsUrl: string | null;
  shortShareUrl: string | null;
  playlistId: string | null;
  batches: YouTubeQueueBatch[];
  totalVideos: number;
  exportBundle: YouTubeExportBundle;
  noteKo: string;
}
