'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import PlasmicHomepage from '../components/plasmic/blank_project/PlasmicHomepage';
import { supabase } from '../lib/supabase';
import RosterTable from '../components/RosterTable';
import Scheduler from '../components/Scheduler';
import ExamsPage from '../components/ExamsPage';

export default function Home() {
  const router = useRouter();
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [section, setSection] = useState<'menu' | 'roster' | 'scheduler' | 'exams'>('menu');

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) {
        setAvatarUrl(session.user.user_metadata.avatar_url || null);
        setLoading(false);
      } else if (!window.location.hash.includes('access_token') && !window.location.search.includes('code=')) {
        router.replace('/login');
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) {
        setAvatarUrl(session.user.user_metadata.avatar_url || null);
        setLoading(false);
      } else {
        router.replace('/login');
      }
    });

    return () => subscription.unsubscribe();
  }, [router]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.replace('/login');
  };

  if (loading) return null;

  return (
    <>
      <div className="plasmic-topbar-fix">
        <PlasmicHomepage
          userAvatar={{
            src: avatarUrl || undefined,
          }}
          logoutBtn={{
            onClick: handleLogout,
          }}
        />
      </div>

      {section === 'menu' && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            gap: '32px',
            padding: '60px 20px',
            flexWrap: 'wrap',
            fontFamily: 'sans-serif',
          }}
        >
          <button
            onClick={() => setSection('roster')}
            style={{
              width: '220px',
              height: '220px',
              border: '3px solid #111',
              borderRadius: '16px',
              background: '#8fce84',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '12px',
              fontSize: '20px',
              fontWeight: 700,
            }}
          >
            <span style={{ fontSize: '56px' }}>📋</span>
            <span>Roster</span>
          </button>

          <button
            onClick={() => setSection('scheduler')}
            style={{
              width: '220px',
              height: '220px',
              border: '3px solid #111',
              borderRadius: '16px',
              background: '#8e7cc3',
              color: '#fff',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '12px',
              fontSize: '20px',
              fontWeight: 700,
            }}
          >
            <span style={{ fontSize: '56px' }}>📅</span>
            <span>Scheduler</span>
          </button>

          <button
            onClick={() => setSection('exams')}
            style={{
              width: '220px',
              height: '220px',
              border: '3px solid #111',
              borderRadius: '16px',
              background: '#f6b26b',
              color: '#111',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '12px',
              fontSize: '20px',
              fontWeight: 700,
            }}
          >
            <span style={{ fontSize: '56px' }}>📝</span>
            <span>Exams</span>
          </button>
        </div>
      )}

      {section === 'roster' && <RosterTable onBack={() => setSection('menu')} />}

      {section === 'scheduler' && <Scheduler onBack={() => setSection('menu')} />}

      {section === 'exams' && <ExamsPage onBack={() => setSection('menu')} />}
    </>
  );
}