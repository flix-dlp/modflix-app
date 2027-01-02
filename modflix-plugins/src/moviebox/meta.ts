import type { Info, Link, ProviderContext } from '../types';
import { parseJsonSafe } from '../lib/http';
import { extractBackdrop, extractPoster, getDetailH5 } from './shared';

interface DubRef {
  subjectId: string;
  detailPath: string;
  label: string;
}

function collectDubs(subj: any): DubRef[] {
  const out: DubRef[] = [];
  const seen = new Set<string>();
  const add = (sid: any, dp: any, lbl: string) => {
    const id = String(sid || '').trim();
    const path = String(dp || '').trim();
    if (!id || !path || seen.has(id)) return;
    seen.add(id);
    out.push({ subjectId: id, detailPath: path, label: lbl });
  };
  const dubs = Array.isArray(subj?.dubs) ? subj.dubs : [];
  for (const d of dubs) {
    if (d?.subjectId && d?.detailPath) {
      add(d.subjectId, d.detailPath, String(d.lanName || d.lanCode || 'Dub'));
    }
  }
  if (subj?.subjectId && subj?.detailPath) {
    add(
      subj.subjectId,
      subj.detailPath,
      /hindi/i.test(String(subj.title || '')) ? 'Hindi' : 'Original'
    );
  }
  return out;
}

export async function getMeta({
  link,
  providerContext,
}: {
  link: string;
  providerContext: ProviderContext;
}): Promise<Info> {
  const rawLink = String(link || '').trim();
  const parsed = parseJsonSafe(rawLink);

  // Robust extraction even if URL serialization corrupted title characters inside JSON
  const subjectIdMatch = rawLink.match(/"subjectId"\s*:\s*"([^"]+)"/);
  const detailPathMatch = rawLink.match(/"detailPath"\s*:\s*"([^"]+)"/);
  const subjectTypeMatch = rawLink.match(/"subjectType"\s*:\s*(\d+)/);

  const subjectId = String(parsed?.subjectId || subjectIdMatch?.[1] || '').trim();
  const looksLikeJson = rawLink.startsWith('{') || rawLink.includes('"detailPath"');
  const detailPath = String(
    parsed?.detailPath || detailPathMatch?.[1] || (looksLikeJson ? '' : rawLink)
  ).trim();
  const fallbackTitle = String(parsed?.title || 'Untitled');

  const detail = await getDetailH5(detailPath, subjectId, providerContext);
  if (!detail?.subject) {
    throw new Error('Could not load details from MovieBox. Please retry.');
  }

  const subj = detail.subject;
  const resource = detail.resource || {};

  const title = String(subj.title || fallbackTitle);
  const effSubjectId = String(subj.subjectId || subjectId);
  const effDetailPath = String(subj.detailPath || detailPath);
  const sType = Number(subj.subjectType ?? parsed?.subjectType ?? subjectTypeMatch?.[1] ?? 1);
  const isSeries = sType === 2;
  const poster = extractPoster(subj);
  const image = extractBackdrop(subj) || poster;
  const dubs = collectDubs({ ...subj, subjectId: effSubjectId, detailPath: effDetailPath });

  const linkList: Link[] = [];
  if (isSeries) {
    const seasons = Array.isArray(resource?.seasons) ? resource.seasons : [];
    const validSeasons = seasons
      .map((s: any, idx: number) => ({
        se: Number(s?.se || s?.season || idx + 1),
        maxEp: Number(s?.maxEp || s?.episodeCount || s?.allEp || 0),
        resolutions: Array.isArray(s?.resolutions)
          ? s.resolutions.map((r: any) => String(r?.resolution || '')).filter(Boolean).join(',')
          : undefined,
      }))
      .filter((s: any) => s.se > 0 && s.maxEp > 0)
      .sort((a: any, b: any) => a.se - b.se);

    if (validSeasons.length > 0) {
      for (const s of validSeasons) {
        linkList.push({
          seasonNumber: s.se,
          title: `Season ${s.se}`,
          quality: s.resolutions ? `${s.resolutions.split(',').pop()}p` : undefined,
          episodesLink: JSON.stringify({
            subjectId: effSubjectId,
            detailPath: effDetailPath,
            title,
            season: s.se,
            maxEp: Math.min(s.maxEp, 2500),
            dubs,
          }),
        });
      }
    } else {
      linkList.push({
        seasonNumber: 1,
        title: 'Season 1',
        episodesLink: JSON.stringify({
          subjectId: effSubjectId,
          detailPath: effDetailPath,
          title,
          season: 1,
          maxEp: 1,
          dubs,
        }),
      });
    }
  } else {
    linkList.push({
      title: 'Full Movie',
      directLinks: [
        {
          title,
          type: 'movie',
          link: JSON.stringify({
            subjectId: effSubjectId,
            detailPath: effDetailPath,
            title,
            isMovie: true,
            dubs,
          }),
        },
      ],
    });
  }

  const stars = Array.isArray(detail?.stars) && detail.stars.length > 0
    ? detail.stars
    : Array.isArray(detail?.subject?.stars) && detail.subject.stars.length > 0
      ? detail.subject.stars
      : Array.isArray(detail?.subject?.staffList)
        ? detail.subject.staffList
        : [];
  const castDetails = stars
    .map((st: any) => ({
      name: String(st?.name || '').trim(),
      role: st?.character ? String(st.character).trim() : undefined,
      avatar: st?.avatarUrl || st?.avatar ? String(st.avatarUrl || st.avatar).trim() : undefined,
    }))
    .filter((st: any) => st.name.length > 0)
    .slice(0, 18);
  const cast = castDetails.map((st: any) => st.name).slice(0, 14);

  const tags = subj.genre
    ? String(subj.genre)
        .split(',')
        .map((g: string) => g.trim())
        .filter(Boolean)
    : [];
  const languages = Array.from(new Set(dubs.map((d) => d.label).filter(Boolean)));
  const durSec = Number(subj.duration || 0);
  const runtime =
    durSec > 0
      ? Math.round(durSec / 60) >= 60
        ? `${Math.floor(Math.round(durSec / 60) / 60)}h ${Math.round(durSec / 60) % 60}m`
        : `${Math.round(durSec / 60)}m`
      : undefined;
  const decodeEnt = (s: string) =>
    s
      .replace(/&apos;|&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');

  return {
    title,
    synopsis: decodeEnt(String(subj.description || '')),
    poster,
    image,
    imdbId: String(subj.imdbId || ''),
    type: isSeries ? 'series' : 'movie',
    year: subj.releaseDate ? String(subj.releaseDate).slice(0, 4) : undefined,
    releaseDate: subj.releaseDate ? String(subj.releaseDate).slice(0, 10) : undefined,
    runtime,
    rating: subj.imdbRatingValue ? String(subj.imdbRatingValue) : undefined,
    ratingCount: subj.imdbRatingCount ? String(subj.imdbRatingCount) : undefined,
    countries: subj.countryName ? [String(subj.countryName).trim()] : undefined,
    languages: languages.length ? languages : undefined,
    quality: linkList[0]?.quality || undefined,
    tags,
    cast,
    castDetails: castDetails.length ? castDetails : undefined,
    linkList,
  };
}
