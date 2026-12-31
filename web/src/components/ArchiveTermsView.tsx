import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Play, Search } from 'lucide-react';
import type { GlossaryCategory, GroupBundle, GroupId, GroupMeta, PhotoItem } from '../types/idol';
import {
  GLOSSARY_CATEGORY_META,
  ORDERED_GLOSSARY_CATEGORIES,
  formatDurationClock,
  sanitizeEditorialCopy,
} from '../lib/formatters';
import {
  resolveAssetUrl,
  resolveEraCoverUrl,
  resolveGroupHeroPhotoUrl,
} from '../lib/visualResolver';
import { buildWatchHttpsUrl } from '../lib/youtubeLink';
import { ResilientPhotoImg } from './ResilientPhotoImg';

export interface ArchiveTermsViewProps {
  groupId: GroupId;
  groupMeta: GroupMeta;
  bundle: GroupBundle;
  initialQuery?: string;
  onOpenPhoto: (photos: PhotoItem[], index: number) => void;
}

export function ArchiveTermsView({
  groupId,
  groupMeta,
  bundle,
  initialQuery = '',
  onOpenPhoto,
}: ArchiveTermsViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<'all' | GlossaryCategory>('all');
  const [query, setQuery] = useState(initialQuery);
  const [lightstickImgFailed, setLightstickImgFailed] = useState(false);

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    setLightstickImgFailed(false);
  }, [groupId]);

  const lightstickPhotos = useMemo(
    () => bundle.photos.items.filter((p) => p.kind === 'lightstick'),
    [bundle.photos.items]
  );

  const photosById = useMemo(
    () => new Map(bundle.photos.items.map((p) => [p.photo_id, p])),
    [bundle.photos.items]
  );

  const erasById = useMemo(
    () => new Map(bundle.eras.map((e) => [e.era_id, e])),
    [bundle.eras]
  );

  const groupHeroFallback = useMemo(
    () => resolveGroupHeroPhotoUrl(groupId, groupMeta, bundle),
    [bundle, groupId, groupMeta]
  );

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return bundle.glossary.filter((entry) => {
      if (categoryFilter !== 'all' && entry.category !== categoryFilter) return false;
      if (!needle) return true;
      const hay = `${entry.term_ko} ${entry.reading_or_alias ?? ''} ${entry.meaning_ko} ${entry.context_ko} ${entry.featured_members.join(' ')}`.toLowerCase();
      return hay.includes(needle);
    });
  }, [bundle.glossary, categoryFilter, query]);

  return (
    <div data-testid={`archive-view-${groupId}`} className="max-w-[1320px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-12">
      {/* Official Lightstick Showcase */}
      <section data-testid="lightstick-showcase" className="grid grid-cols-1 md:grid-cols-12 gap-6 lg:gap-10 pb-10 ed-hairline-b items-center">
        <div className="md:col-span-5">
          {lightstickPhotos.length > 0 ? (
            <button
              type="button"
              onClick={() => onOpenPhoto(lightstickPhotos, 0)}
              className="group block w-full aspect-[4/3] rounded-xl overflow-hidden bg-[#131316] cursor-pointer"
            >
              <img
                src={resolveAssetUrl(lightstickPhotos[0].src)}
                alt={lightstickPhotos[0].title_ko || groupMeta.lightstick_name}
                className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
              />
            </button>
          ) : !lightstickImgFailed ? (
            <div className="w-full aspect-[4/3] rounded-xl overflow-hidden bg-[#131316]">
              <img
                src={resolveAssetUrl(`media/${groupId}/lightstick/lightstick.jpg`)}
                alt={groupMeta.lightstick_name}
                onError={() => setLightstickImgFailed(true)}
                className="w-full h-full object-cover"
              />
            </div>
          ) : (
            <div className="w-full aspect-[4/3] rounded-xl overflow-hidden bg-[#131316] flex flex-col items-center justify-center p-6 text-center">
              <span className="text-[11px] uppercase tracking-wider text-[#767680]">
                {groupMeta.title_en}
              </span>
              <span className="text-[18px] font-bold text-[#F5F5F2] mt-1">
                {groupMeta.lightstick_name}
              </span>
            </div>
          )}
        </div>

        <div className="md:col-span-7 space-y-3">
          <p className="text-[12px] font-medium text-[#767680] uppercase tracking-wider">
            공식 응원봉 · 팬덤
          </p>
          <h1 className="ed-display text-[24px] sm:text-[28px] font-bold text-[#F5F5F2]">
            {groupMeta.lightstick_name}
          </h1>
          <p className="text-[14px] text-[#A4A4AE]">
            팬덤명: <span className="text-[#F5F5F2] font-medium">{groupMeta.fandom_name}</span>
          </p>
          {lightstickPhotos[0]?.caption_ko && (
            <p className="text-[13.5px] text-[#A4A4AE] leading-relaxed break-keep">
              {lightstickPhotos[0].caption_ko}
            </p>
          )}
        </div>
      </section>

      {/* Searchable Glossary & Fandom Archive */}
      <section className="space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="ed-display text-[20px] sm:text-[22px] font-bold text-[#F5F5F2]">
              아카이브 · 키워드 ({filteredEntries.length})
            </h2>
          </div>

          <div className="relative w-full md:w-[340px]">
            <Search className="w-4 h-4 text-[#767680] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="팬덤 용어, 세계관, 별명 검색..."
              className="w-full h-10 pl-10 pr-4 rounded-full bg-[#131316] text-[13.5px] text-[#F5F5F2] placeholder-[#767680] focus:outline-none focus:ring-1 focus:ring-white/30"
            />
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`px-3.5 py-1.5 rounded-full text-[12.5px] font-medium whitespace-nowrap cursor-pointer ${
              categoryFilter === 'all'
                ? 'bg-white text-[#0C0C0E]'
                : 'bg-[#131316] text-[#A4A4AE] hover:text-[#F5F5F2]'
            }`}
          >
            전체
          </button>
          {ORDERED_GLOSSARY_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3.5 py-1.5 rounded-full text-[12.5px] font-medium whitespace-nowrap cursor-pointer ${
                categoryFilter === cat
                  ? 'bg-white text-[#0C0C0E]'
                  : 'bg-[#131316] text-[#A4A4AE] hover:text-[#F5F5F2]'
              }`}
            >
              {GLOSSARY_CATEGORY_META[cat].shortKo}
            </button>
          ))}
        </div>

        {filteredEntries.length === 0 ? (
          <div className="py-12 text-center text-[14px] text-[#767680]">
            검색어와 일치하는 항목이 없습니다.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.08]">
            {filteredEntries.map((entry) => {
              const linkedPhoto =
                (entry.photo_id ? photosById.get(entry.photo_id) : undefined) ??
                (entry.term_ko.includes('응원봉') ? lightstickPhotos[0] : undefined);
              const matchedEra = entry.era_id ? erasById.get(entry.era_id) : undefined;
              const ytThumb = entry.origin_video_id
                ? `https://i.ytimg.com/vi/${encodeURIComponent(entry.origin_video_id)}/hqdefault.jpg`
                : null;
              const thumbSrc =
                entry.photo_path ||
                linkedPhoto?.src ||
                (matchedEra ? resolveEraCoverUrl(matchedEra) : null) ||
                ytThumb ||
                groupHeroFallback;
              const timestampLabel =
                typeof entry.origin_timestamp_sec === 'number' &&
                entry.origin_timestamp_sec > 0
                  ? formatDurationClock(entry.origin_timestamp_sec)
                  : '';

              return (
                <article
                  key={entry.entry_id}
                  data-testid={`archive-term-${entry.entry_id}`}
                  className="py-5 flex flex-col sm:flex-row sm:items-start gap-4 sm:gap-6"
                >
                  {linkedPhoto ? (
                    <button
                      type="button"
                      onClick={() => onOpenPhoto([linkedPhoto], 0)}
                      aria-label={`${entry.term_ko} 사진 크게 보기`}
                      className="w-full sm:w-[140px] aspect-[4/3] rounded-lg overflow-hidden bg-[#131316] shrink-0 cursor-pointer"
                    >
                      <ResilientPhotoImg
                        primaryUrl={thumbSrc}
                        secondaryUrl={ytThumb ?? groupHeroFallback}
                        alt={entry.term_ko}
                        groupId={groupId}
                        compactFallback
                        className="w-full h-full object-cover object-center"
                      />
                    </button>
                  ) : (
                    <div className="w-full sm:w-[140px] aspect-[4/3] rounded-lg overflow-hidden bg-[#131316] shrink-0">
                      <ResilientPhotoImg
                        primaryUrl={thumbSrc}
                        secondaryUrl={ytThumb ?? groupHeroFallback}
                        alt={entry.term_ko}
                        groupId={groupId}
                        compactFallback
                        className="w-full h-full object-cover object-center"
                      />
                    </div>
                  )}

                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <h3 className="text-[16px] font-bold text-[#F5F5F2] break-keep">
                        {entry.term_ko}
                      </h3>
                      {entry.reading_or_alias && (
                        <span className="text-[12.5px] text-[#767680]">
                          {entry.reading_or_alias}
                        </span>
                      )}
                      <span className="text-[11.5px] text-[#767680]">
                        · {GLOSSARY_CATEGORY_META[entry.category]?.shortKo}
                      </span>
                    </div>

                    <p className="text-[14px] text-[#F5F5F2]/90 leading-relaxed break-keep">
                      {sanitizeEditorialCopy(entry.meaning_ko)}
                    </p>
                    <p className="text-[13px] text-[#A4A4AE] leading-relaxed break-keep">
                      {sanitizeEditorialCopy(entry.context_ko)}
                    </p>

                    <div className="pt-1 flex flex-wrap items-center gap-3 text-[12px] text-[#767680]">
                      {entry.era_title_ko && <span>{entry.era_title_ko}</span>}
                      {entry.origin_video_id && (
                        <a
                          href={buildWatchHttpsUrl(
                            entry.origin_video_id,
                            entry.origin_timestamp_sec
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid={`archive-term-video-${entry.entry_id}`}
                          className="inline-flex items-center gap-1 text-[#F5F5F2] hover:underline font-medium tabular-nums"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          <span>
                            {timestampLabel
                              ? `YouTube ${timestampLabel} 지점 재생`
                              : 'YouTube에서 보기'}
                          </span>
                        </a>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Official Channels */}
      {groupMeta.platform_ecosystem.length > 0 && (
        <section className="space-y-4 pt-6 ed-hairline-t">
          <h2 className="ed-display text-[18px] font-bold text-[#F5F5F2]">
            공식 채널
          </h2>
          <div className="divide-y divide-white/[0.08]">
            {groupMeta.platform_ecosystem.map((ch) => (
              <a
                key={`${ch.platform}-${ch.channel_name}`}
                href={ch.official_url}
                target="_blank"
                rel="noopener noreferrer"
                className="py-3.5 flex items-center justify-between gap-4 group"
              >
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-[#F5F5F2] group-hover:text-white">
                    {ch.channel_name}
                  </p>
                  <p className="text-[12.5px] text-[#767680] mt-0.5 line-clamp-1">
                    {sanitizeEditorialCopy(ch.usage_guide_ko)}
                  </p>
                </div>
                <ExternalLink className="w-4 h-4 text-[#767680] group-hover:text-white shrink-0" />
              </a>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export default ArchiveTermsView;
