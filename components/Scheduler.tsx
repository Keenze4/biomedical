'use client';

import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

type SlotData = {
  slot_index: number;
  attendees: string[];
  event_name: string;
  event_updated_by?: string;
};

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const HOURS = Array.from({ length: 24 }, (_, i) => i);

if (containsSlur(eventName)) {
  alert('Event name contains prohibited language and was blocked.');
  return;
}

// 0 = white, 1 = grey, 2 -> 7+ = progressively more blue (caps at 7)
function getTileColor(count: number): string {
  if (count <= 0) return '#ffffff';
  if (count === 1) return '#d1d5db'; // Grey
  if (count === 2) return '#c5d6ea'; // Grey-blue
  if (count === 3) return '#a3c6f1'; // Light blue
  if (count === 4) return '#78aef2'; // Soft blue
  if (count === 5) return '#4e93ee'; // Medium blue
  if (count === 6) return '#2b76e5'; // Strong blue
  return '#1d4ed8';                  // Max blue (7+)
}

function formatHourRange(hour: number): string {
  const start = String(hour).padStart(2, '0');
  const end = String(hour + 1).padStart(2, '0');
  return `${start}:00 - ${end}:00`;
}

// Converts a user's local (day 0..6, hour 0..23) into a universal weekly UTC slot (0..167)
function localToUtcSlot(localDay: number, localHour: number, offsetHours: number): number {
  const localSlot = localDay * 24 + localHour;
  return (((localSlot + offsetHours) % 168) + 168) % 168;
}

export default function Scheduler({ onBack }: { onBack: () => void }) {
  const [slots, setSlots] = useState<Record<number, SlotData>>({});
  const [currentUser, setCurrentUser] = useState('');
  const [isMod, setIsMod] = useState(false);
  const [timezoneName, setTimezoneName] = useState('');
  const [offsetHours, setOffsetHours] = useState(0);
  const [editingSlot, setEditingSlot] = useState<{ slotIndex: number; value: string } | null>(null);
  const [modEventMode, setModEventMode] = useState(false); // Helpful for mods on mobile

  const loadData = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    const meta = session?.user.user_metadata || {};
    const discordId = meta.provider_id || '';
    const rawName = meta.preferred_username || meta.user_name || meta.name || meta.full_name || '';
    const cleanName = rawName.split('#')[0];
    setCurrentUser(cleanName);

    const { data: modRows } = await supabase.from('mods').select('discord_username, discord_id');
    const modCheck = (modRows || []).some(
      (m) =>
        (m.discord_id && m.discord_id === discordId) ||
        m.discord_username.toLowerCase() === cleanName.toLowerCase()
    );
    setIsMod(modCheck);

    const { data: slotRows } = await supabase.from('scheduler_slots').select('*');
    const map: Record<number, SlotData> = {};
    for (const row of (slotRows as SlotData[]) || []) {
      map[row.slot_index] = {
        slot_index: row.slot_index,
        attendees: row.attendees || [],
        event_name: row.event_name || '',
        event_updated_by: row.event_updated_by || '',
      };
    }
    setSlots(map);
  };

  useEffect(() => {
    // Auto-detect user's PC/phone timezone on the client
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local Time';
    const offset = Math.round(new Date().getTimezoneOffset() / 60);
    setTimezoneName(tz);
    setOffsetHours(offset);
    loadData();
  }, []);

  const toggleAvailability = async (slotIndex: number) => {
    if (!currentUser) return;

    const existing = slots[slotIndex] || {
      slot_index: slotIndex,
      attendees: [],
      event_name: '',
      event_updated_by: '',
    };

    const alreadyIn = existing.attendees.some(
      (u) => u.toLowerCase() === currentUser.toLowerCase()
    );

    const nextAttendees = alreadyIn
      ? existing.attendees.filter((u) => u.toLowerCase() !== currentUser.toLowerCase())
      : [...existing.attendees, currentUser];

    const updatedSlot: SlotData = {
      ...existing,
      attendees: nextAttendees,
    };

    // Optimistic UI update
    setSlots((prev) => ({ ...prev, [slotIndex]: updatedSlot }));

    const { error } = await supabase.from('scheduler_slots').upsert(
      {
        slot_index: slotIndex,
        attendees: nextAttendees,
        event_name: existing.event_name,
        event_updated_by: existing.event_updated_by || '',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'slot_index' }
    );

    if (error) {
      alert(`Failed to update slot: ${error.message}`);
      await loadData();
    }
  };

  const openEventEditor = (slotIndex: number) => {
    if (!isMod) return;
    const existing = slots[slotIndex];
    setEditingSlot({ slotIndex, value: existing?.event_name || '' });
  };

  const saveEventName = async () => {
    if (!editingSlot || !isMod) return;
    const { slotIndex, value } = editingSlot;
    const trimmed = value.trim();

    const existing = slots[slotIndex] || {
      slot_index: slotIndex,
      attendees: [],
      event_name: '',
      event_updated_by: '',
    };

    const updatedSlot: SlotData = {
      ...existing,
      event_name: trimmed,
      event_updated_by: currentUser,
    };

    setSlots((prev) => ({ ...prev, [slotIndex]: updatedSlot }));
    setEditingSlot(null);

    const { error } = await supabase.from('scheduler_slots').upsert(
      {
        slot_index: slotIndex,
        attendees: existing.attendees,
        event_name: trimmed,
        event_updated_by: currentUser,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'slot_index' }
    );

    if (error) {
      alert(`Failed to save event: ${error.message}`);
      await loadData();
    }
  };

  const utcLabel =
    offsetHours === 0
      ? 'UTC'
      : `UTC${offsetHours < 0 ? `+${Math.abs(offsetHours)}` : `-${offsetHours}`}`;

  return (
    <div style={{ padding: '16px', fontFamily: 'sans-serif' }}>
      {/* Top Bar */}
      <div
        style={{
          display: 'flex',
          gap: '10px',
          alignItems: 'center',
          flexWrap: 'wrap',
          marginBottom: '12px',
        }}
      >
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

        <h2 style={{ margin: 0, fontSize: '18px' }}>Weekly Availability Scheduler</h2>

        <span
          style={{
            fontSize: '12px',
            background: '#f3f4f6',
            border: '1px solid #d1d5db',
            padding: '4px 8px',
            borderRadius: '4px',
          }}
        >
          Timezone: <strong>{timezoneName || 'Detecting...'}</strong> ({utcLabel})
        </span>

        {isMod && (
          <button
            onClick={() => setModEventMode((v) => !v)}
            style={{
              padding: '6px 10px',
              border: modEventMode ? '2px solid #16a34a' : '1px solid #999',
              background: modEventMode ? '#dcfce7' : '#fff',
              cursor: 'pointer',
              fontSize: '12px',
              fontWeight: 600,
            }}
            title="On PC you can right-click any tile. Toggle this on phone to tap-edit events."
          >
            {modEventMode ? '✓ Mod Event Mode (Tap to edit event)' : 'Mod: Right-click tile to set event'}
          </button>
        )}

        <button
          onClick={loadData}
          style={{
            padding: '6px 10px',
            border: '1px solid #999',
            background: '#fff',
            cursor: 'pointer',
            fontSize: '12px',
          }}
        >
          ↻ Refresh
        </button>

        <span style={{ marginLeft: 'auto', fontSize: '13px', color: '#444' }}>
          Signed in as <strong>{currentUser}</strong> {isMod ? '(Mod)' : '(Member)'}
        </span>
      </div>

      {/* Legend */}
      <div
        style={{
          display: 'flex',
          gap: '12px',
          alignItems: 'center',
          flexWrap: 'wrap',
          fontSize: '12px',
          marginBottom: '10px',
          color: '#374151',
        }}
      >
        <span>Left-click a tile to toggle your availability.</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
          Scale:
          {[1, 2, 3, 4, 5, 6, 7].map((n) => (
            <span
              key={n}
              style={{
                width: '18px',
                height: '18px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: getTileColor(n),
                color: n >= 5 ? '#fff' : '#111',
                border: '1px solid #9ca3af',
                fontSize: '10px',
                fontWeight: 700,
              }}
            >
              {n === 7 ? '7+' : n}
            </span>
          ))}
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
          <span
            style={{
              width: '14px',
              height: '14px',
              display: 'inline-block',
              border: '3px solid #16a34a',
              background: '#fff',
            }}
          />
          Scheduled Event (Mod right-click)
        </span>
      </div>

      {/* 7x24 Grid */}
      <div style={{ overflowX: 'auto', border: '2px solid #000', background: '#fff' }}>
        <table
          style={{
            width: '100%',
            minWidth: '820px',
            borderCollapse: 'collapse',
            tableLayout: 'fixed',
            fontSize: '12px',
          }}
        >
          <thead>
            <tr style={{ background: '#1f2937', color: '#fff' }}>
              <th
                style={{
                  width: '105px',
                  padding: '10px 6px',
                  border: '1px solid #4b5563',
                  position: 'sticky',
                  top: 0,
                  background: '#1f2937',
                  zIndex: 2,
                }}
              >
                Local Time
              </th>
              {DAYS.map((day) => (
                <th
                  key={day}
                  style={{
                    padding: '10px 6px',
                    border: '1px solid #4b5563',
                    position: 'sticky',
                    top: 0,
                    background: '#1f2937',
                    zIndex: 2,
                  }}
                >
                  {day}
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {HOURS.map((hour) => (
              <tr key={hour}>
                <td
                  style={{
                    border: '1px solid #d1d5db',
                    padding: '6px',
                    background: '#f9fafb',
                    fontWeight: 600,
                    textAlign: 'center',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {formatHourRange(hour)}
                </td>

                {DAYS.map((_, dayIndex) => {
                  const slotIndex = localToUtcSlot(dayIndex, hour, offsetHours);
                  const slot = slots[slotIndex];
                  const attendees = slot?.attendees || [];
                  const count = attendees.length;
                  const eventName = slot?.event_name || '';
                  const isEditingThis = editingSlot?.slotIndex === slotIndex;
                  const hasEvent = eventName.length > 0 || isEditingThis;
                  const isUserSignedUp = attendees.some(
                    (u) => u.toLowerCase() === currentUser.toLowerCase()
                  );

                  const tooltipLines = [
                    `${DAYS[dayIndex]} ${formatHourRange(hour)}`,
                    count > 0 ? `Available (${count}): ${attendees.join(', ')}` : 'No one signed up yet',
                    eventName ? `Event: ${eventName}` : isMod ? 'Right-click to add event' : '',
                  ].filter(Boolean);

                  return (
                    <td
                      key={dayIndex}
                      onClick={() => {
                        if (isEditingThis) return;
                        if (isMod && modEventMode) {
                          openEventEditor(slotIndex);
                        } else {
                          toggleAvailability(slotIndex);
                        }
                      }}
                      onContextMenu={(e) => {
                        if (!isMod) return;
                        e.preventDefault();
                        openEventEditor(slotIndex);
                      }}
                      title={tooltipLines.join('\n')}
                      style={{
                        border: '1px solid #d1d5db',
                        boxShadow: hasEvent ? 'inset 0 0 0 3px #16a34a' : undefined,
                        backgroundColor: getTileColor(count),
                        height: '58px',
                        padding: '4px',
                        cursor: 'pointer',
                        verticalAlign: 'middle',
                        position: 'relative',
                        userSelect: 'none',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          height: '100%',
                          minHeight: '48px',
                        }}
                      >
                        {/* Middle: Circle with count */}
                        <div
                          style={{
                            flex: 1,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {count > 0 && (
                            <span
                              style={{
                                width: '24px',
                                height: '24px',
                                borderRadius: '50%',
                                background: '#ffffff',
                                border: isUserSignedUp ? '2px solid #000000' : '1px solid #4b5563',
                                color: '#111827',
                                fontWeight: 700,
                                fontSize: '12px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              {count}
                            </span>
                          )}
                        </div>

                        {/* Bottom: Event name or mod editor */}
                        {isEditingThis ? (
                          <input
                            autoFocus
                            placeholder="Event name..."
                            value={editingSlot.value}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              setEditingSlot({ ...editingSlot, value: e.target.value })
                            }
                            onBlur={saveEventName}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') saveEventName();
                              if (e.key === 'Escape') setEditingSlot(null);
                            }}
                            style={{
                              width: '96%',
                              fontSize: '11px',
                              padding: '2px 3px',
                              border: '1px solid #16a34a',
                              background: '#fff',
                              color: '#111',
                            }}
                          />
                        ) : (
                          eventName && (
                            <div
                              style={{
                                width: '100%',
                                textAlign: 'center',
                                fontSize: '11px',
                                fontWeight: 700,
                                lineHeight: '13px',
                                color: '#14532d',
                                background: 'rgba(255, 255, 255, 0.88)',
                                borderRadius: '2px',
                                padding: '1px 3px',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {eventName}
                            </div>
                          )
                        )}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}