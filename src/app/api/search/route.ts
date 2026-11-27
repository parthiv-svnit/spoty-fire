import { NextRequest, NextResponse } from 'next/server';
import { searchYouTube } from '@/lib/youtube';
import type { Track } from '@/store/playerStore';

// Structured mock dataset — used when API key is missing or rate-limited
const MOCK_TRACKS: Record<string, Track[]> = {
  default: [
    { videoId: 'JGwWNGJdvx8', title: 'Shape of You', channelTitle: 'Ed Sheeran', thumbnailUrl: 'https://i.ytimg.com/vi/JGwWNGJdvx8/hqdefault.jpg' },
    { videoId: 'kTJczUoc26U', title: 'Senorita', channelTitle: 'Shawn Mendes, Camila Cabello', thumbnailUrl: 'https://i.ytimg.com/vi/kTJczUoc26U/hqdefault.jpg' },
    { videoId: 'hT_nvWreIhg', title: 'Counting Stars', channelTitle: 'OneRepublic', thumbnailUrl: 'https://i.ytimg.com/vi/hT_nvWreIhg/hqdefault.jpg' },
    { videoId: 'Y8a6Y5b_xXw', title: 'Levitating', channelTitle: 'Dua Lipa', thumbnailUrl: 'https://i.ytimg.com/vi/Y8a6Y5b_xXw/hqdefault.jpg' },
    { videoId: '60ItHLz5WEA', title: 'As It Was', channelTitle: 'Harry Styles', thumbnailUrl: 'https://i.ytimg.com/vi/60ItHLz5WEA/hqdefault.jpg' },
    { videoId: 'RlPNh_PBZb4', title: 'Stay', channelTitle: 'The Kid LAROI, Justin Bieber', thumbnailUrl: 'https://i.ytimg.com/vi/RlPNh_PBZb4/hqdefault.jpg' },
    { videoId: 'h--P8HzYZ74', title: 'Easy On Me', channelTitle: 'Adele', thumbnailUrl: 'https://i.ytimg.com/vi/h--P8HzYZ74/hqdefault.jpg' },
    { videoId: 'fRh_vgS2dFE', title: 'Sorry', channelTitle: 'Justin Bieber', thumbnailUrl: 'https://i.ytimg.com/vi/fRh_vgS2dFE/hqdefault.jpg' },
    { videoId: 'OPf0YbXqDm0', title: 'Mark Ronson - Uptown Funk', channelTitle: 'Mark Ronson ft. Bruno Mars', thumbnailUrl: 'https://i.ytimg.com/vi/OPf0YbXqDm0/hqdefault.jpg' },
    { videoId: 'SlPhMPnQ58k', title: 'Dynamite', channelTitle: 'BTS', thumbnailUrl: 'https://i.ytimg.com/vi/SlPhMPnQ58k/hqdefault.jpg' },
    { videoId: 'nfWlot6h_JM', title: 'Shake It Off', channelTitle: 'Taylor Swift', thumbnailUrl: 'https://i.ytimg.com/vi/nfWlot6h_JM/hqdefault.jpg' },
    { videoId: 'CevxZvSJLk8', title: 'Katy Perry - Roar', channelTitle: 'Katy Perry', thumbnailUrl: 'https://i.ytimg.com/vi/CevxZvSJLk8/hqdefault.jpg' },
  ],
};

function getMockTracks(q: string, limit: number): Track[] {
  const pool = MOCK_TRACKS.default;
  // Fuzzy-match by title/artist for a realistic feel
  const query = q.toLowerCase();
  const filtered = pool.filter(
    (t) => t.title.toLowerCase().includes(query) || t.channelTitle.toLowerCase().includes(query)
  );
  const results = filtered.length > 0 ? filtered : pool;
  return results.slice(0, limit);
}

// GET /api/search?q=billie+eilish&limit=20
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get('q');
  const limit = Math.min(parseInt(searchParams.get('limit') || '20', 10), 50);

  if (!q) return NextResponse.json({ error: 'q is required' }, { status: 400 });

  const hasApiKey = !!process.env.YOUTUBE_API_KEY;

  if (hasApiKey) {
    try {
      const tracks = await searchYouTube(q, limit);
      if (tracks.length > 0) {
        return NextResponse.json({ tracks, source: 'youtube' });
      }
      // API returned empty — fall through to mock
    } catch (err: any) {
      console.warn('[/api/search] YouTube API failed, falling back to mock:', err.message);
    }
  }

  // Graceful fallback — always returns something
  const tracks = getMockTracks(q, limit);
  return NextResponse.json({ tracks, source: 'mock' });
}
