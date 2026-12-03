import type { Metadata } from 'next';
import { MyProfileRedirect } from '@/components/profile/MyProfileRedirect';

export const metadata: Metadata = { title: 'Profile' };

export default function ProfileHomePage() {
  return <MyProfileRedirect />;
}
