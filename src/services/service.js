const isValidGeoString = (s) => typeof s === "string" && /[a-zA-Z]/.test(s) && s.length > 1;

export const getUserLocation = async () => {
  try {
    const resp = await fetch("https://get.geojs.io/v1/ip/geo.json");
    const data = await resp.json();
    const city   = data.city;
    const region = data.region || data.country;  // fall back to country if no region
    if (isValidGeoString(city) && isValidGeoString(region)) {
      return { success: true, location: { city, region } };
    }
    return { success: false };
  } catch {
    return { success: false };
  }
};


// ListenBrainz: free, open and key-free for public listen data. Last.fm now
// requires a paid Pro account on the API key owner, so it was dropped.
// Returns a normalized song: { title, artist, albumArt, nowPlaying, playedAt, url }
// where playedAt is a UTC epoch in seconds (null while playing now).
const LB_API = "https://api.listenbrainz.org/1/user";

const lbJson = async (url) => {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`ListenBrainz ${resp.status}`);
  return resp.json();
};

const songUrl = (meta) => {
  const info = meta.additional_info ?? {};
  const link = info.origin_url || info.spotify_id;
  if (typeof link === "string" && link.startsWith("http")) return link;
  const query = `${meta.artist_name ?? ""} ${meta.track_name ?? ""}`.trim();
  return query ? `https://open.spotify.com/search/${encodeURIComponent(query)}` : "";
};

const coverArt = (meta) => {
  const release = meta.mbid_mapping?.caa_release_mbid;
  return release ? `https://coverartarchive.org/release/${release}/front-250` : "";
};

const toSong = (listen, nowPlaying) => {
  const meta = listen.track_metadata ?? {};
  return {
    title: meta.track_name ?? "",
    artist: meta.artist_name ?? "",
    albumArt: coverArt(meta),
    nowPlaying,
    playedAt: nowPlaying ? null : listen.listened_at ?? null,
    url: songUrl(meta),
  };
};

// Listens that ListenBrainz hasn't mapped to MusicBrainz yet (always the case
// for "playing now") have no cover; Spotify's public oEmbed has one, key-free.
// Cached per track, since the widget re-checks every 30s.
const spotifyCovers = new Map();
const withSpotifyCover = async (song) => {
  if (song.albumArt || !song.url.startsWith("https://open.spotify.com/track/")) return song;
  if (spotifyCovers.has(song.url)) {
    song.albumArt = spotifyCovers.get(song.url);
    return song;
  }
  try {
    const resp = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(song.url)}`);
    if (resp.ok) {
      song.albumArt = (await resp.json()).thumbnail_url ?? "";
      spotifyCovers.set(song.url, song.albumArt);
    }
  } catch {
    // no cover is fine; the widget shows a plain disc
  }
  return song;
};

export const getLastSong = async () => {
  const user = import.meta.env.VITE_LISTENBRAINZ_USER;
  if (!user) return { success: false };
  const base = `${LB_API}/${encodeURIComponent(user)}`;
  try {
    const [playing, recent] = await Promise.allSettled([
      lbJson(`${base}/playing-now`),
      lbJson(`${base}/listens?count=1`),
    ]);
    const current = playing.status === "fulfilled" ? playing.value.payload?.listens?.[0] : null;
    const last = recent.status === "fulfilled" ? recent.value.payload?.listens?.[0] : null;

    if (current) {
      const song = toSong(current, true);
      // playing-now listens aren't mapped to MusicBrainz yet, so borrow the
      // cover from the last listen when it's the same track.
      if (!song.albumArt && last && toSong(last, false).title === song.title) {
        song.albumArt = coverArt(last.track_metadata ?? {});
      }
      return { success: true, song: await withSpotifyCover(song) };
    }
    if (last) return { success: true, song: await withSpotifyCover(toSong(last, false)) };
    return { success: false };
  } catch {
    return { success: false };
  }
};


// GitHub contribution calendar. jogruber's mirror is public and token-free —
// GitHub's own contributions data is GraphQL-only and needs a PAT, which a
// static frontend can't hold.
export const getContributions = async (user) => {
  try {
    const resp = await fetch(
      `https://github-contributions-api.jogruber.de/v4/${user}?y=last`,
    );
    const data = await resp.json();
    if (!Array.isArray(data.contributions)) return { success: false };
    return {
      success: true,
      total: data.total?.lastYear ?? 0,
      days: data.contributions,
    };
  } catch {
    return { success: false };
  }
};
