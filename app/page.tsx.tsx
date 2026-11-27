'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import PlasmicHomepage from '../components/plasmic/blank_project/PlasmicHomepage';
import { supabase } from '../lib/supabase';

export default function Home() {
  const router = useRouter();
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session) {
        router.replace('/login');
      } else {
        setAvatarUrl(session.user.user_metadata.avatar_url);
        setLoading(false);
      }
    });
  }, [router]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.replace('/login');
  };

  if (loading) return null;

  return (
    <PlasmicHomepage
      userAvatar={{
        src: avatarUrl || '',
      }}
      logoutBtn={{
        onClick: handleLogout,
      }}
    />
  );
}