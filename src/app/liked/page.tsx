import type { Metadata } from 'next';
import { LikedView } from '@/components/views/LikedView';

export const metadata: Metadata = { title: 'Liked songs' };

export default function LikedPage() {
  return <LikedView />;
}
