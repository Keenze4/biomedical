'use client';

import PlasmicLogin from '../../components/plasmic/blank_project/PlasmicLogin';
import { supabase } from '../../lib/supabase';

export default function Login() {
  const handleDiscordLogin = async () => {
    await supabase.auth.signInWithOAuth({
      provider: 'discord',
      options: {
        scopes: 'identify',
        redirectTo: `${window.location.origin}/`,
      },
    });
  };

  return (
    <PlasmicLogin
      discordLoginBtn={{
        onClick: handleDiscordLogin,
      }}
    />
  );
}