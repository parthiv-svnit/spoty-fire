import axios from 'axios';

const YT_BASE = 'https://www.googleapis.com/youtube/v3';

export interface YouTubeTrack {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
  duration?: string; // ISO 8601 from contentDetails (requires extra call)
}

/** Search YouTube for music videos matching `query` */
export async function searchYouTube(query: string, maxResults = 20): Promise<YouTubeTrack[]> {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) throw new Error('YOUTUBE_API_KEY is not set');

  const searchRes = await axios.get(`${YT_BASE}/search`, {
    params: {
      part: 'snippet',
      q: query,
      type: 'video',
      videoCategoryId: '10', // Music category
      maxResults,
      key: apiKey,
    },
  });

  const items: YouTubeTrack[] = searchRes.data.items.map((item: any) => ({
    videoId: item.id.videoId,
    title: item.snippet.title,
    channelTitle: item.snippet.channelTitle,
    thumbnailUrl:
      item.snippet.thumbnails?.high?.url || item.snippet.thumbnails?.default?.url || '',
  }));

  return items;
}

/** Get the embed URL for a YouTube video */
export function getEmbedUrl(videoId: string): string {
  return `https://www.youtube.com/embed/${videoId}?enablejsapi=1&origin=${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}&autoplay=1`;
}
