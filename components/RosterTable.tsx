'use client';

import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { containsSlur } from '../lib/profanity';

type RosterTabId = 'rd_lr' | 'bcu_lr' | 'roster_3' | 'roster_4' | 'roster_5';

type RosterMember = {
  id: string;
  roster_tab: RosterTabId;
  discord_id?: string;
  avatar_url: string;
  discord_username: string;
  roblox_username: string;
  rank: string;
  points: number | string;
  grade_a: string;
  grade_b: string;
  grade_c: string;
  grade_d: string;
  grade_f: string;
  strikes: string;
  hazard_training: string;
  breach_training: string;
  transport_training: string;
  rd_guarding_points: string;
  events_hosted: string;
  assignments_hosted: string;
  tryouts_hosted: string;
  notes: string;
  cell_timestamps: Record<string, string>;
};

type EditLog = {
  id: string;
  member_id?: string | null;
  target_discord_username: string;
  column_name: string;
  old_value: string;
  new_value: string;
  edited_by: string;
  edited_at: string;
};

type BackupRow = {
  id: string;
  created_by: string;
  created_at: string;
  expires_at: string;
  snapshot: RosterMember[];
};

type UndoAction = {
  memberId: string;
  targetDiscord: string;
  col: string;
  oldValue: string;
  newValue: string;
  oldTimestamps: Record<string, string>;
};

const BOT_SYNC_URL = 'https://bm-bot-cloud.onrender.com/sync-user';
const SHEET_SYNC_INTERVAL_MS = 12 * 60 * 60 * 1000; // Once every 12 hours per user

const ROSTER_TABS: { id: RosterTabId; label: string; ready: boolean; accent: string }[] = [
  { id: 'rd_lr', label: 'R&D LRs', ready: true, accent: '#8fce84' },
  { id: 'bcu_lr', label: 'BCU LRs', ready: true, accent: '#8e7cc3' },
  { id: 'roster_3', label: 'R&D HRs', ready: true, accent: '#6aa84f' },
  { id: 'roster_4', label: 'BCU HRs', ready: true, accent: '#674ea7' },
  { id: 'roster_5', label: 'Who are you? 😂😂', ready: true, accent: '#9ca3af' },
];

// Lower number = higher rank (displayed first)
const RANK_ORDER: Record<string, number> = {
  // Command / HRs
  director: 1,
  'deputy director': 2,
  supervisor: 3,
  'senior instructor': 4,
  instructor: 5,
  'trial instructor': 6,

  // R&D LRs
  'principal researcher': 7,
  'senior researcher': 8,
  researcher: 9,
  'junior researcher': 10,
  'research intern': 11,

  // BCU LRs
  'elite operative': 7,
  'senior operative': 8,
  operative: 9,
  'junior operative': 10,
  cadet: 11,

  // Outsider statuses (roster_5)
  overseer: 1,
  guest: 2,
  'non-bm member': 3,
  'checking roles...': 4,
  'not in server': 5,
};

function getRankWeight(rank?: string): number {
  const clean = (rank || '').trim().toLowerCase();
  return RANK_ORDER[clean] ?? 99;
}

function compareMembers(a: RosterMember, b: RosterMember): number {
  const rankDiff = getRankWeight(a.rank) - getRankWeight(b.rank);
  if (rankDiff !== 0) return rankDiff;

  // ASCII/Unicode code-point order on lowercase puts numbers (0-9) first, then a -> z
  const nameA = (a.discord_username || '').trim().toLowerCase();
  const nameB = (b.discord_username || '').trim().toLowerCase();
  if (nameA < nameB) return -1;
  if (nameA > nameB) return 1;

  const rbxA = (a.roblox_username || '').trim().toLowerCase();
  const rbxB = (b.roblox_username || '').trim().toLowerCase();
  if (rbxA < rbxB) return -1;
  if (rbxA > rbxB) return 1;

  return a.id.localeCompare(b.id);
}

function getCellDecayColor(isoTimestamp?: string): string | undefined {
  if (!isoTimestamp) return undefined;
  const diffDays = Math.floor((Date.now() - new Date(isoTimestamp).getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays <= 0) return '#86efac'; // Today
  if (diffDays === 1) return '#bbf7d0'; // 1 day ago
  if (diffDays === 2) return '#fef08a'; // 2 days ago
  if (diffDays === 3) return '#fed7aa'; // 3 days ago
  if (diffDays === 4) return '#fecaca'; // 4 days ago
  return undefined;                     // 5+ days ago
}

function getDaysAgo(isoTimestamp?: string): number | null {
  if (!isoTimestamp) return null;
  const diffDays = Math.floor((Date.now() - new Date(isoTimestamp).getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDays);
}

function isToday(isoTimestamp: string): boolean {
  return new Date(isoTimestamp).toDateString() === new Date().toDateString();
}

function getRankBg(tab: RosterTabId, rank: string): string {
  if (tab === 'roster_5') return '#fecaca';
  if (tab === 'bcu_lr' || tab === 'roster_4') return '#d9d2e9';
  const r = (rank || '').toLowerCase();
  if (r.includes('junior')) return '#34a853';
  if (r.includes('intern')) return '#0f9d58';
  return '#137333';
}

export default function RosterTable({ onBack }: { onBack: () => void }) {
  const [activeRoster, setActiveRoster] = useState<RosterTabId>('rd_lr');
  const [subView, setSubView] = useState<'sheet' | 'logs' | 'backups'>('sheet');
  const [members, setMembers] = useState<RosterMember[]>([]);
  const [logs, setLogs] = useState<EditLog[]>([]);
  const [backups, setBackups] = useState<BackupRow[]>([]);
  const [currentUser, setCurrentUser] = useState('');
  const [currentDiscordId, setCurrentDiscordId] = useState('');
  const [currentAvatarUrl, setCurrentAvatarUrl] = useState('');
  const [isMod, setIsMod] = useState(false);
  const [editing, setEditing] = useState<{ id: string; col: string; value: string } | null>(null);
  const [undoStack, setUndoStack] = useState<UndoAction[]>([]);
  const [createdRowIds, setCreatedRowIds] = useState<string[]>([]);
  const isAutoRegistering = useRef(false);

  const storageKey = currentDiscordId || currentUser ? `bm_created_rows_${currentDiscordId || currentUser}` : '';

  const rememberCreatedRow = (rowId: string) => {
    setCreatedRowIds((prev) => {
      const next = Array.from(new Set([...prev, rowId]));
      if (storageKey && typeof window !== 'undefined') {
        localStorage.setItem(storageKey, JSON.stringify(next));
      }
      return next;
    });
  };

  const forgetCreatedRow = (rowId: string) => {
    setCreatedRowIds((prev) => {
      const next = prev.filter((id) => id !== rowId);
      if (storageKey && typeof window !== 'undefined') {
        localStorage.setItem(storageKey, JSON.stringify(next));
      }
      return next;
    });
  };

  const findKnownProfile = (
    discordUsername: string,
    rosterList: RosterMember[],
    sessionUser: string,
    sessionDiscordId: string,
    sessionAvatar: string
  ) => {
    const clean = discordUsername.trim().toLowerCase();
    if (!clean) return { avatar_url: '', discord_id: '' };

    if (sessionUser && clean === sessionUser.toLowerCase()) {
      return { avatar_url: sessionAvatar, discord_id: sessionDiscordId };
    }

    const match = rosterList.find(
      (m) =>
        m.discord_username.trim().toLowerCase() === clean &&
        Boolean(m.avatar_url || m.discord_id)
    );

    return {
      avatar_url: match?.avatar_url || '',
      discord_id: match?.discord_id || '',
    };
  };

  const syncUserFromSheet = async (discordId: string, discordUsername: string, force = false) => {
    if ((!discordId && !discordUsername) || typeof window === 'undefined') return;

    const syncKey = `bm_sheet_sync_${discordId || discordUsername.toLowerCase()}`;
    if (!force) {
      const lastSync = Number(localStorage.getItem(syncKey) || 0);
      if (Date.now() - lastSync < SHEET_SYNC_INTERVAL_MS) return;
    }

    try {
      const res = await fetch(BOT_SYNC_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          discord_id: discordId,
          discord_username: discordUsername,
        }),
      });
      const data = await res.json();
      if (data?.ok) {
        localStorage.setItem(syncKey, String(Date.now()));
        if (data.updated) {
          await loadData(true);
          if (data.roster_tab) {
            setActiveRoster(data.roster_tab as RosterTabId);
          }
        }
      }
    } catch {
      // If Render is waking up, the bot's 60s background task will still catch new logins
    }
  };

  const loadData = async (skipSheetSync = false) => {
    const { data: { session } } = await supabase.auth.getSession();
    const meta = session?.user.user_metadata || {};
    const discordId = meta.provider_id || '';
    const avatarUrl = meta.avatar_url || '';
    const rawName = meta.preferred_username || meta.user_name || meta.name || meta.full_name || '';
    const cleanName = rawName.split('#')[0];

    setCurrentUser(cleanName);
    setCurrentDiscordId(discordId);
    setCurrentAvatarUrl(avatarUrl);

    const key = discordId || cleanName ? `bm_created_rows_${discordId || cleanName}` : '';
    if (key && typeof window !== 'undefined') {
      try {
        const saved = JSON.parse(localStorage.getItem(key) || '[]');
        if (Array.isArray(saved)) setCreatedRowIds(saved);
      } catch {
        // Ignore malformed localStorage
      }
    }

    const { data: modRows } = await supabase.from('mods').select('discord_username, discord_id');
    const modCheck = (modRows || []).some(
      (m) =>
        (m.discord_id && m.discord_id === discordId) ||
        (cleanName && m.discord_username.toLowerCase() === cleanName.toLowerCase())
    );
    setIsMod(modCheck);

    const { data: rosterData } = await supabase
      .from('roster_members')
      .select('*');

    let currentRoster = ((rosterData as RosterMember[]) || []).sort(compareMembers);

    // Sync avatar_url and discord_id across all rows belonging to the signed-in user
    if (cleanName && (avatarUrl || discordId)) {
      const rowsToSync = currentRoster.filter(
        (m) =>
          ((discordId && m.discord_id === discordId) ||
            m.discord_username.toLowerCase() === cleanName.toLowerCase()) &&
          ((avatarUrl && m.avatar_url !== avatarUrl) || (discordId && !m.discord_id))
      );

      for (const row of rowsToSync) {
        const { data: synced } = await supabase
          .from('roster_members')
          .update({
            discord_id: discordId || row.discord_id,
            avatar_url: avatarUrl || row.avatar_url,
          })
          .eq('id', row.id)
          .select()
          .single();

        if (synced) {
          currentRoster = currentRoster.map((m) => (m.id === row.id ? (synced as RosterMember) : m));
        }
      }
    }

    const existingMember = currentRoster.find(
      (m) =>
        (discordId && m.discord_id === discordId) ||
        (cleanName && m.discord_username.toLowerCase() === cleanName.toLowerCase()) ||
        (cleanName && m.roblox_username && m.roblox_username.toLowerCase() === cleanName.toLowerCase())
    );

    if (existingMember && discordId && !existingMember.discord_id) {
      const { data: updatedRow } = await supabase
        .from('roster_members')
        .update({
          discord_id: discordId,
          discord_username: cleanName,
          avatar_url: avatarUrl || existingMember.avatar_url,
        })
        .eq('id', existingMember.id)
        .select()
        .single();

      if (updatedRow) {
        currentRoster = currentRoster.map((m) =>
          m.id === existingMember.id ? (updatedRow as RosterMember) : m
        );
      }
    }

    // First-time website login: place in roster_5 ("Who are you? 😂😂") until bot verifies BM roles
    if (!existingMember && cleanName && !isAutoRegistering.current) {
      isAutoRegistering.current = true;
      const { data: insertedRow } = await supabase
        .from('roster_members')
        .insert({
          roster_tab: 'roster_5',
          division: 'NONE',
          discord_username: cleanName,
          discord_id: discordId || null,
          avatar_url: avatarUrl || '',
          roblox_username: '',
          rank: 'Checking roles...',
          strikes: '0',
          points: 0,
          events_hosted: '0',
          assignments_hosted: '0',
          tryouts_hosted: '0',
          notes: '',
        })
        .select()
        .single();

      if (insertedRow) {
        currentRoster = [...currentRoster, insertedRow as RosterMember].sort(compareMembers);
        setActiveRoster('roster_5');
        void syncUserFromSheet(discordId, cleanName, true);
      }
    } else if (existingMember && !skipSheetSync) {
      if (existingMember.roster_tab === 'roster_5') {
        setActiveRoster('roster_5');
      }
      // Force check if still waiting on role verification; otherwise check at most once every 12h
      const needsRoleCheck =
        existingMember.roster_tab === 'roster_5' && existingMember.rank === 'Checking roles...';
      void syncUserFromSheet(discordId, cleanName, needsRoleCheck);
    }

    setMembers([...currentRoster].sort(compareMembers));

    const { data: logData } = await supabase
      .from('edit_logs')
      .select('*')
      .order('edited_at', { ascending: false })
      .limit(500);
    setLogs((logData as EditLog[]) || []);

    if (modCheck) {
      await supabase.from('roster_backups').delete().lt('expires_at', new Date().toISOString());
      const { data: backupData } = await supabase
        .from('roster_backups')
        .select('*')
        .order('created_at', { ascending: false });
      setBackups((backupData as BackupRow[]) || []);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Users in roster_5 ("Who are you? 😂😂") get zero permissions unless they are a Mod
  const canEditRow = (row: RosterMember) => {
    if (row.roster_tab === 'roster_5') return isMod;
    return (
      isMod ||
      (currentDiscordId !== '' && row.discord_id === currentDiscordId) ||
      (currentUser !== '' && row.discord_username.toLowerCase() === currentUser.toLowerCase())
    );
  };

  const canDeleteRow = (row: RosterMember) => {
    if (row.roster_tab === 'roster_5') return isMod;
    return canEditRow(row) || createdRowIds.includes(row.id);
  };

  const deleteRow = async (row: RosterMember) => {
    if (!canDeleteRow(row)) return;
    const label = row.discord_username || row.roblox_username || 'this empty row';
    if (!confirm(`Delete row for "${label}"?`)) return;

    await supabase.from('edit_logs').update({ member_id: null }).eq('member_id', row.id);

    const { error } = await supabase.from('roster_members').delete().eq('id', row.id);
    if (error) {
      alert(`Delete failed: ${error.message}`);
      return;
    }

    await supabase.from('edit_logs').insert({
      target_discord_username: row.discord_username || '(empty row)',
      column_name: 'ROW DELETED',
      old_value: row.discord_username || '(empty)',
      new_value: 'Deleted',
      edited_by: currentUser,
    });

    forgetCreatedRow(row.id);
    await loadData(true);
  };

  const saveEdit = async () => {
    if (!editing) return;
    const row = members.find((m) => m.id === editing.id);
    if (!row || !canEditRow(row)) return setEditing(null);

    const oldValue = String(row[editing.col as keyof RosterMember] ?? '');
    if (oldValue === editing.value) return setEditing(null);

    if (containsSlur(editing.value)) {
      alert('Your edit contains prohibited language and was blocked.');
      return;
    }

    const oldTimestamps = { ...(row.cell_timestamps || {}) };
    const updatedTimestamps = { ...oldTimestamps, [editing.col]: new Date().toISOString() };
    const newValue =
      editing.col === 'points' ? (editing.value === '' ? 0 : Number(editing.value)) : editing.value;

    const updatePayload: Record<string, unknown> = {
      [editing.col]: newValue,
      cell_timestamps: updatedTimestamps,
    };

    if (editing.col === 'discord_username') {
      const profile = findKnownProfile(
        String(newValue),
        members.filter((m) => m.id !== row.id),
        currentUser,
        currentDiscordId,
        currentAvatarUrl
      );
      if (profile.avatar_url) updatePayload.avatar_url = profile.avatar_url;
      if (profile.discord_id) updatePayload.discord_id = profile.discord_id;
    }

    const { error } = await supabase
      .from('roster_members')
      .update(updatePayload)
      .eq('id', row.id);

    if (error) {
      alert(`Save failed: ${error.message}`);
    } else {
      setUndoStack((prev) => [
        ...prev,
        {
          memberId: row.id,
          targetDiscord: row.discord_username,
          col: editing.col,
          oldValue,
          newValue: String(newValue),
          oldTimestamps,
        },
      ]);
      await supabase.from('edit_logs').insert({
        member_id: row.id,
        target_discord_username:
          editing.col === 'discord_username' ? String(newValue) : row.discord_username,
        column_name: editing.col,
        old_value: oldValue,
        new_value: String(newValue),
        edited_by: currentUser,
      });
      await loadData(true);
    }
    setEditing(null);
  };

  const handleUndo = async () => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    const revertVal = last.col === 'points' ? Number(last.oldValue) || 0 : last.oldValue;

    const { error } = await supabase
      .from('roster_members')
      .update({ [last.col]: revertVal, cell_timestamps: last.oldTimestamps })
      .eq('id', last.memberId);

    if (!error) {
      setUndoStack((prev) => prev.slice(0, -1));
      await supabase.from('edit_logs').insert({
        member_id: last.memberId,
        target_discord_username: last.targetDiscord,
        column_name: `${last.col} (UNDO)`,
        old_value: last.newValue,
        new_value: last.oldValue,
        edited_by: currentUser,
      });
      await loadData(true);
    }
  };

  const addMember = async () => {
    const discord = prompt('Discord Username:');
    if (!discord) return;
    const roblox = prompt('Roblox Username (e.g. @username, or leave blank):') ?? '';

    if (containsSlur(discord) || containsSlur(roblox)) {
      alert('Username contains prohibited language and was blocked.');
      return;
    }

    const isBcu = activeRoster === 'bcu_lr' || activeRoster === 'roster_4';
    const isOutsiderTab = activeRoster === 'roster_5';
    const profile = findKnownProfile(
      discord,
      members,
      currentUser,
      currentDiscordId,
      currentAvatarUrl
    );

    const { data: inserted, error } = await supabase
      .from('roster_members')
      .insert({
        roster_tab: activeRoster,
        division: isOutsiderTab ? 'NONE' : isBcu ? 'BCU' : 'BM',
        discord_username: discord.trim(),
        discord_id: profile.discord_id || null,
        avatar_url: profile.avatar_url || '',
        roblox_username: roblox.trim(),
        rank: isOutsiderTab ? 'Guest' : isBcu ? 'Cadet' : 'Research Intern',
        strikes: '0',
        points: 0,
        events_hosted: '0',
        assignments_hosted: '0',
        tryouts_hosted: '0',
        notes: '',
      })
      .select()
      .single();

    if (error) {
      alert(`Failed to add member: ${error.message}`);
      return;
    }

    if (inserted) {
      rememberCreatedRow(inserted.id);
    }
    await loadData(true);
  };

  const createBackup = async () => {
    await supabase.from('roster_backups').insert({
      created_by: currentUser,
      snapshot: [...members].sort(compareMembers),
    });
    await loadData(true);
  };

  const restoreBackup = async (backup: BackupRow) => {
    if (!confirm('Restore roster to this backup?')) return;
    await supabase.from('roster_members').upsert(backup.snapshot);
    await loadData(true);
    setSubView('sheet');
  };

  const isHrTab = activeRoster === 'roster_3' || activeRoster === 'roster_4';
  const filteredMembers = members
    .filter((m) => (m.roster_tab || 'rd_lr') === activeRoster)
    .sort(compareMembers);
  const currentTabMeta = ROSTER_TABS.find((t) => t.id === activeRoster)!;

  const renderCell = (
    row: RosterMember,
    col: keyof RosterMember,
    defaultBg = '#ffffff',
    extraStyle: React.CSSProperties = {}
  ) => {
    const editable = canEditRow(row);
    const isEditingThis = editing?.id === row.id && editing?.col === col;
    const timestamp = row.cell_timestamps?.[col];
    const decayBg = getCellDecayColor(timestamp);
    const daysAgo = getDaysAgo(timestamp);
    const value = String(row[col] ?? '');

    const todayEdits = logs.filter(
      (l) =>
        (l.member_id === row.id ||
          l.target_discord_username.toLowerCase() === row.discord_username.toLowerCase()) &&
        l.column_name === col &&
        isToday(l.edited_at)
    ).length;

    return (
      <td
        key={col}
        onClick={() => {
          if (editable && !isEditingThis) {
            setEditing({ id: row.id, col, value });
          }
        }}
        style={{
          position: 'relative',
          border: '1px solid #d1d5db',
          padding: '15px 8px 6px 8px',
          backgroundColor: decayBg || defaultBg,
          cursor: editable ? 'pointer' : 'default',
          wordBreak: 'break-word',
          ...extraStyle,
        }}
        title={
          timestamp
            ? `Last edited: ${new Date(timestamp).toLocaleString()} (${todayEdits}x today)`
            : editable
            ? 'Click to edit'
            : 'Locked (No permissions)'
        }
      >
        {daysAgo !== null && (
          <span
            style={{
              position: 'absolute',
              top: '2px',
              left: '3px',
              fontSize: '10px',
              lineHeight: '12px',
              fontWeight: 600,
              color: '#374151',
              pointerEvents: 'none',
            }}
          >
            {daysAgo}d
          </span>
        )}

        {todayEdits > 0 && (
          <span
            style={{
              position: 'absolute',
              top: '2px',
              right: '2px',
              fontSize: '10px',
              lineHeight: '12px',
              fontWeight: 700,
              color: '#111',
              background: '#fff',
              border: '1px solid #374151',
              borderRadius: '3px',
              padding: '0 3px',
              pointerEvents: 'none',
            }}
          >
            {todayEdits}
          </span>
        )}

        {isEditingThis ? (
          <input
            autoFocus
            value={editing.value}
            onChange={(e) => setEditing({ ...editing, value: e.target.value })}
            onBlur={saveEdit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') saveEdit();
              if (e.key === 'Escape') setEditing(null);
            }}
            style={{ width: '100%', padding: '2px', fontSize: '13px' }}
          />
        ) : (
          value
        )}
      </td>
    );
  };

  return (
    <div style={{ padding: '16px', fontFamily: 'sans-serif' }}>
      {/* Top Row: 5 Small Wide Roster Selector Boxes */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '14px', flexWrap: 'wrap' }}>
        <button
          onClick={onBack}
          style={{
            padding: '8px 14px',
            border: '1px solid #333',
            background: '#fff',
            cursor: 'pointer',
            fontWeight: 600,
          }}
        >
          ← Menu
        </button>
        {ROSTER_TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => {
              setActiveRoster(t.id);
              setSubView('sheet');
            }}
            style={{
              flex: '1 1 140px',
              padding: '8px 12px',
              border: activeRoster === t.id ? '2px solid #000' : '1px solid #999',
              background: activeRoster === t.id ? t.accent : '#f3f4f6',
              fontWeight: activeRoster === t.id ? 700 : 500,
              cursor: 'pointer',
              opacity: t.ready ? 1 : 0.65,
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Action Bar */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
        <button onClick={() => setSubView('sheet')}>Sheet</button>
        <button onClick={() => setSubView('logs')}>Edit Logs ({logs.length})</button>
        {isMod && <button onClick={() => setSubView('backups')}>48h Backups ({backups.length})</button>}
        <button onClick={handleUndo} disabled={undoStack.length === 0}>
          ↩ Undo ({undoStack.length})
        </button>
        {isMod && currentTabMeta.ready && subView === 'sheet' && (
          <button onClick={addMember}>+ Add Member</button>
        )}
        <span style={{ marginLeft: 'auto', fontSize: '13px', color: '#444' }}>
          Signed in as <strong>{currentUser}</strong> {isMod ? '(Mod)' : '(Member)'}
        </span>
      </div>

      {/* Main Sheet View */}
      {subView === 'sheet' && !currentTabMeta.ready && (
        <div style={{ padding: '40px', textAlign: 'center', border: '2px dashed #ccc' }}>
          {currentTabMeta.label} — Coming soon.
        </div>
      )}

      {subView === 'sheet' && currentTabMeta.ready && (
        <div
          style={{
            backgroundColor: currentTabMeta.accent,
            padding: '14px',
            overflowX: 'auto',
          }}
        >
          <div style={{ border: '6px solid #000', background: '#fff' }}>
            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                fontSize: '13px',
                tableLayout: isHrTab ? 'fixed' : 'auto',
              }}
            >
              <thead>
                {activeRoster === 'rd_lr' && (
                  <>
                    <tr style={{ background: '#f6b26b', color: '#fff', fontWeight: 700 }}>
                      <th rowSpan={2} style={{ border: '1px solid #d1d5db', width: '28px' }}></th>
                      <th rowSpan={2} style={{ border: '1px solid #d1d5db', width: '36px' }}></th>
                      <th rowSpan={2} style={{ border: '1px solid #d1d5db', padding: '8px' }}>discord username</th>
                      <th rowSpan={2} style={{ border: '1px solid #d1d5db', padding: '8px' }}>roblox username</th>
                      <th rowSpan={2} style={{ border: '1px solid #d1d5db', padding: '8px' }}>Rank</th>
                      <th rowSpan={2} style={{ border: '1px solid #d1d5db', padding: '8px' }}>Points</th>
                      <th colSpan={5} style={{ border: '1px solid #d1d5db', padding: '6px' }}>Grades</th>
                      <th rowSpan={2} style={{ border: '1px solid #d1d5db', padding: '8px' }}>Strikes</th>
                    </tr>
                    <tr style={{ background: '#fff', color: '#000', fontWeight: 600 }}>
                      <th style={{ border: '1px solid #d1d5db', padding: '4px' }}>A</th>
                      <th style={{ border: '1px solid #d1d5db', padding: '4px' }}>B</th>
                      <th style={{ border: '1px solid #d1d5db', padding: '4px' }}>C</th>
                      <th style={{ border: '1px solid #d1d5db', padding: '4px' }}>D</th>
                      <th style={{ border: '1px solid #d1d5db', padding: '4px' }}>F</th>
                    </tr>
                  </>
                )}

                {activeRoster === 'bcu_lr' && (
                  <>
                    <tr style={{ background: '#f6b26b', color: '#fff', fontWeight: 700 }}>
                      <th rowSpan={2} style={{ border: '1px solid #d1d5db', width: '28px' }}></th>
                      <th rowSpan={2} style={{ border: '1px solid #d1d5db', width: '36px' }}></th>
                      <th rowSpan={2} style={{ border: '1px solid #d1d5db', padding: '8px' }}>discord username</th>
                      <th rowSpan={2} style={{ border: '1px solid #d1d5db', padding: '8px' }}>roblox username</th>
                      <th rowSpan={2} style={{ border: '1px solid #d1d5db', padding: '8px' }}>Rank</th>
                      <th rowSpan={2} style={{ border: '1px solid #d1d5db', padding: '8px' }}>Points</th>
                      <th colSpan={4} style={{ border: '1px solid #d1d5db', padding: '6px' }}>Events</th>
                      <th rowSpan={2} style={{ border: '1px solid #d1d5db', padding: '8px' }}>Strikes</th>
                    </tr>
                    <tr style={{ background: '#fff', color: '#000', fontWeight: 600, fontSize: '12px' }}>
                      <th style={{ border: '1px solid #d1d5db', padding: '4px' }}>Hazard Training</th>
                      <th style={{ border: '1px solid #d1d5db', padding: '4px' }}>Breach Training</th>
                      <th style={{ border: '1px solid #d1d5db', padding: '4px' }}>Transport Training</th>
                      <th style={{ border: '1px solid #d1d5db', padding: '4px' }}>R&amp;D guarding points</th>
                    </tr>
                  </>
                )}

                {activeRoster === 'roster_3' && (
                  <tr style={{ background: '#f6b26b', color: '#fff', fontWeight: 700 }}>
                    <th style={{ border: '1px solid #d1d5db', width: '28px' }}></th>
                    <th style={{ border: '1px solid #d1d5db', width: '36px' }}></th>
                    <th style={{ border: '1px solid #d1d5db', padding: '8px', width: '12%' }}>discord username</th>
                    <th style={{ border: '1px solid #d1d5db', padding: '8px', width: '12%' }}>roblox username</th>
                    <th style={{ border: '1px solid #d1d5db', padding: '8px', width: '14%' }}>Rank</th>
                    <th style={{ border: '1px solid #d1d5db', padding: '8px', width: '11%' }}>Events Hosted</th>
                    <th style={{ border: '1px solid #d1d5db', padding: '8px', width: '13%' }}>Assignments Hosted</th>
                    <th style={{ border: '1px solid #d1d5db', padding: '8px', width: '33%' }}>Notes</th>
                  </tr>
                )}

                {activeRoster === 'roster_4' && (
                  <tr style={{ background: '#f6b26b', color: '#fff', fontWeight: 700 }}>
                    <th style={{ border: '1px solid #d1d5db', width: '28px' }}></th>
                    <th style={{ border: '1px solid #d1d5db', width: '36px' }}></th>
                    <th style={{ border: '1px solid #d1d5db', padding: '8px', width: '12%' }}>discord username</th>
                    <th style={{ border: '1px solid #d1d5db', padding: '8px', width: '12%' }}>roblox username</th>
                    <th style={{ border: '1px solid #d1d5db', padding: '8px', width: '14%' }}>Rank</th>
                    <th style={{ border: '1px solid #d1d5db', padding: '8px', width: '11%' }}>Events Hosted</th>
                    <th style={{ border: '1px solid #d1d5db', padding: '8px', width: '13%' }}>Tryouts Hosted</th>
                    <th style={{ border: '1px solid #d1d5db', padding: '8px', width: '33%' }}>Notes</th>
                  </tr>
                )}

                {activeRoster === 'roster_5' && (
                  <tr style={{ background: '#4b5563', color: '#fff', fontWeight: 700 }}>
                    <th style={{ border: '1px solid #d1d5db', width: '28px' }}></th>
                    <th style={{ border: '1px solid #d1d5db', width: '36px' }}></th>
                    <th style={{ border: '1px solid #d1d5db', padding: '8px' }}>discord username</th>
                    <th style={{ border: '1px solid #d1d5db', padding: '8px' }}>roblox username</th>
                    <th style={{ border: '1px solid #d1d5db', padding: '8px' }}>Status</th>
                    <th style={{ border: '1px solid #d1d5db', padding: '8px' }}>Notes</th>
                  </tr>
                )}
              </thead>

              <tbody>
                {filteredMembers.map((row) => (
                  <tr key={row.id}>
                    <td
                      style={{
                        border: '1px solid #d1d5db',
                        padding: '2px',
                        textAlign: 'center',
                        width: '28px',
                      }}
                    >
                      {canDeleteRow(row) && (
                        <button
                          onClick={() => deleteRow(row)}
                          title="Delete row"
                          style={{
                            border: 'none',
                            background: 'transparent',
                            color: '#dc2626',
                            fontWeight: 700,
                            fontSize: '13px',
                            cursor: 'pointer',
                            padding: '2px 5px',
                            lineHeight: 1,
                          }}
                        >
                          ✕
                        </button>
                      )}
                    </td>
                    <td style={{ border: '1px solid #d1d5db', padding: '2px', textAlign: 'center' }}>
                      {row.avatar_url ? (
                        <img
                          src={row.avatar_url}
                          alt=""
                          style={{ width: '24px', height: '24px', objectFit: 'cover', display: 'block', margin: 'auto' }}
                        />
                      ) : (
                        <div style={{ width: '24px', height: '24px', background: '#e5e7eb', margin: 'auto' }} />
                      )}
                    </td>
                    {renderCell(row, 'discord_username')}
                    {renderCell(row, 'roblox_username', '#ffffff', { color: '#1155cc', textDecoration: 'underline' })}
                    {renderCell(row, 'rank', getRankBg(activeRoster, row.rank), {
                      textAlign: 'center',
                      fontWeight: 600,
                    })}

                    {activeRoster === 'rd_lr' && (
                      <>
                        {renderCell(row, 'points', '#ffffff', { textAlign: 'center' })}
                        {renderCell(row, 'grade_a', '#ffffff', { textAlign: 'center' })}
                        {renderCell(row, 'grade_b', '#ffffff', { textAlign: 'center' })}
                        {renderCell(row, 'grade_c', '#ffffff', { textAlign: 'center' })}
                        {renderCell(row, 'grade_d', '#ffffff', { textAlign: 'center' })}
                        {renderCell(row, 'grade_f', '#ffffff', { textAlign: 'center' })}
                        {renderCell(row, 'strikes', '#1e8e3e', { textAlign: 'center', fontWeight: 600 })}
                      </>
                    )}

                    {activeRoster === 'bcu_lr' && (
                      <>
                        {renderCell(row, 'points', '#ffffff', { textAlign: 'center' })}
                        {renderCell(row, 'hazard_training', '#ffffff', { textAlign: 'center' })}
                        {renderCell(row, 'breach_training', '#ffffff', { textAlign: 'center' })}
                        {renderCell(row, 'transport_training', '#ffffff', { textAlign: 'center' })}
                        {renderCell(row, 'rd_guarding_points', '#ffffff', { textAlign: 'center' })}
                        {renderCell(row, 'strikes', '#d9d2e9', { textAlign: 'center', fontWeight: 600 })}
                      </>
                    )}

                    {activeRoster === 'roster_3' && (
                      <>
                        {renderCell(row, 'events_hosted', '#ffffff', { textAlign: 'center' })}
                        {renderCell(row, 'assignments_hosted', '#ffffff', { textAlign: 'center' })}
                        {renderCell(row, 'notes', '#ffffff', { textAlign: 'left' })}
                      </>
                    )}

                    {activeRoster === 'roster_4' && (
                      <>
                        {renderCell(row, 'events_hosted', '#ffffff', { textAlign: 'center' })}
                        {renderCell(row, 'tryouts_hosted', '#ffffff', { textAlign: 'center' })}
                        {renderCell(row, 'notes', '#ffffff', { textAlign: 'left' })}
                      </>
                    )}

                    {activeRoster === 'roster_5' && (
                      <>
                        {renderCell(row, 'notes', '#ffffff', { textAlign: 'left' })}
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Edit Logs View */}
      {subView === 'logs' && (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
          <thead>
            <tr style={{ background: '#f3f4f6' }}>
              <th style={{ border: '1px solid #d1d5db', padding: '6px' }}>Time</th>
              <th style={{ border: '1px solid #d1d5db', padding: '6px' }}>Edited By</th>
              <th style={{ border: '1px solid #d1d5db', padding: '6px' }}>Member</th>
              <th style={{ border: '1px solid #d1d5db', padding: '6px' }}>Column</th>
              <th style={{ border: '1px solid #d1d5db', padding: '6px' }}>Change</th>
            </tr>
          </thead>
          <tbody>
            {logs.map((l) => (
              <tr key={l.id}>
                <td style={{ border: '1px solid #d1d5db', padding: '6px' }}>
                  {new Date(l.edited_at).toLocaleString()}
                </td>
                <td style={{ border: '1px solid #d1d5db', padding: '6px' }}>{l.edited_by}</td>
                <td style={{ border: '1px solid #d1d5db', padding: '6px' }}>{l.target_discord_username}</td>
                <td style={{ border: '1px solid #d1d5db', padding: '6px' }}>{l.column_name}</td>
                <td style={{ border: '1px solid #d1d5db', padding: '6px' }}>
                  {l.old_value} → <strong>{l.new_value}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {/* 48h Backups View */}
      {subView === 'backups' && isMod && (
        <div>
          <button onClick={createBackup} style={{ marginBottom: '12px' }}>
            Create Backup Now (kept for 48h)
          </button>
          {backups.map((b) => (
            <div
              key={b.id}
              style={{
                border: '1px solid #d1d5db',
                padding: '10px',
                marginBottom: '8px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div>
                <strong>{new Date(b.created_at).toLocaleString()}</strong> by {b.created_by} (
                {b.snapshot.length} rows)
              </div>
              <button onClick={() => restoreBackup(b)}>Restore</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}