/**
 * YouTube's share (`youtu.be/…`), watch, shorts and live URLs send
 * `X-Frame-Options: SAMEORIGIN`, so an `<iframe>` pointing at them stays blank.
 * Editors paste those into CMS content, so rewrite them to the `/embed/` URL.
 * Anything else (including URLs that already are embeds) is returned as-is.
 */
export function youTubeEmbedUrl(src: string): string {
  // Not `URL.canParse`: it needs Chrome 120 / Safari 17, and this runs in the
  // browser when rendering CMS content.
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return src;
  }
  const host = url.hostname.replace(/^(www|m)\./, '');
  const path = url.pathname.split('/');

  let id: string | null | undefined;
  if (host === 'youtu.be') {
    id = path[1];
  } else if (host === 'youtube.com') {
    if (path[1] === 'watch') {
      id = url.searchParams.get('v');
    } else if (path[1] === 'shorts' || path[1] === 'live') {
      id = path[2];
    }
  }
  if (!id) {
    return src;
  }

  const embed = new URL(`https://www.youtube.com/embed/${id}`);
  const start = url.searchParams.get('t')?.match(/^(\d+)s?$/)?.[1];
  if (start) {
    embed.searchParams.set('start', start);
  }
  return embed.toString();
}
