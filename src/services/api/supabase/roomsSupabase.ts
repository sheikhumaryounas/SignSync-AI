// Supabase adapter for SignSync Connect (contract in ../rooms.ts): tables connect_rooms,
// connect_members and connect_messages in supabase/schema.sql. Writes go through database
// functions, changes come back over Realtime, and Realtime presence says who has the room open.
import { RealtimeChannel } from '@supabase/supabase-js';
import { RoomsApi } from '../rooms';
import { ApiError, Room, RoomMessage, RoomParticipant, RoomSide, SignToken } from '../types';
import { db, requireSession, toApiError } from './authSupabase';

interface RoomRow {
  id: string;
  code: string;
  created_by: string;
  status: Room['status'];
  created_at: string;
  ended_at: string | null;
}

interface MemberRow {
  user_id: string;
  name: string;
  side: RoomSide;
}

interface MessageRow {
  id: string;
  room_id: string;
  sender_id: string;
  sender_name: string;
  side: RoomSide;
  input_mode: RoomMessage['inputMode'];
  text_en: string;
  text_ur: string;
  sign_sequence: SignToken[] | null;
  created_at: string;
  deleted_at: string | null;
}

const toRoom = (r: RoomRow): Room => ({
  id: r.id,
  code: r.code,
  createdBy: r.created_by,
  status: r.status,
  createdAt: r.created_at,
  ...(r.ended_at ? { endedAt: r.ended_at } : {}),
});

const toMessage = (r: MessageRow): RoomMessage => ({
  id: r.id,
  roomId: r.room_id,
  senderId: r.sender_id,
  senderName: r.sender_name,
  side: r.side,
  inputMode: r.input_mode,
  textEn: r.text_en,
  textUr: r.text_ur,
  signSequence: Array.isArray(r.sign_sequence) ? r.sign_sequence : [],
  createdAt: r.created_at,
});

// The errors the database functions raise.
function roomError(e: { message?: string }): ApiError {
  switch (e.message) {
    case 'unauthorized':
      return new ApiError('unauthorized', 'Your session has expired. Please sign in again.');
    case 'room_not_found':
      return new ApiError('not_found', 'No conversation has this code.');
    case 'room_full':
      return new ApiError('room_full', 'Two people are already in this conversation.');
    case 'room_ended':
      return new ApiError('room_ended', 'This conversation has ended.');
    case 'not_sender':
      return new ApiError('forbidden', 'Only the sender can delete a message.');
  }
  return toApiError(e);
}

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  await requireSession();
  const { data, error } = await db().rpc(fn, args);
  if (error) throw roomError(error);
  return data as T;
}

/** Every message of the room, deleted ones included, oldest first. */
async function messageRows(roomId: string): Promise<MessageRow[]> {
  await requireSession();
  const { data, error } = await db()
    .from('connect_messages')
    .select('*')
    .eq('room_id', roomId)
    .order('created_at', { ascending: true });
  if (error) throw toApiError(error);
  return (data ?? []) as MessageRow[];
}

// The screen's first load of each room, so catching up after subscribing does not hand it the
// same messages again as new ones (which would speak them aloud).
const firstLoad = new Map<string, Promise<Set<string>>>();
// Channels still closing. Opening the same topic before that finishes would reuse the old channel.
const closing = new Map<string, Promise<unknown>>();

export const supabaseRooms: RoomsApi = {
  async create(_token, side) {
    return toRoom(await call<RoomRow>('connect_create_room', { p_side: side }));
  },

  async join(_token, code, side) {
    return toRoom(await call<RoomRow>('connect_join_room', { p_code: code, p_side: side }));
  },

  async listOpen() {
    const me = (await requireSession()).user.id;
    // Row level security returns only the rooms this user is in.
    const { data, error } = await db()
      .from('connect_rooms')
      .select('*, connect_members(user_id, name, side)')
      .eq('status', 'open')
      .order('created_at', { ascending: false });
    if (error) throw toApiError(error);
    return ((data ?? []) as (RoomRow & { connect_members: MemberRow[] })[]).flatMap((row) => {
      const mine = row.connect_members.find((m) => m.user_id === me);
      if (!mine) return [];
      const partnerName = row.connect_members.find((m) => m.user_id !== me)?.name;
      return [{ room: toRoom(row), side: mine.side, ...(partnerName ? { partnerName } : {}) }];
    });
  },

  async messages(_token, roomId) {
    const load = messageRows(roomId).then((rows) => rows.filter((r) => !r.deleted_at).map(toMessage));
    firstLoad.set(
      roomId,
      load.then(
        (list) => new Set(list.map((m) => m.id)),
        () => new Set<string>()
      )
    );
    return load;
  },

  async send(_token, roomId, message) {
    return toMessage(await call<MessageRow>('connect_send_message', { p_room: roomId, p_message: message }));
  },

  async deleteMessage(_token, roomId, messageId) {
    await call('connect_delete_message', { p_room: roomId, p_message: messageId });
  },

  subscribe(_token, roomId, events) {
    const client = db();
    const topic = `connect:${roomId}`;
    let channel: RealtimeChannel | null = null;
    let closed = false;
    let me = '';
    let members: MemberRow[] = [];
    const delivered = new Set<string>();

    const report = () => {
      if (closed) return;
      const present = channel?.presenceState() ?? {};
      const list: RoomParticipant[] = members.map((m) => ({
        userId: m.user_id,
        name: m.name,
        side: m.side,
        online: m.user_id === me || !!present[m.user_id],
      }));
      events.onParticipants(list);
    };

    const loadMembers = async () => {
      const { data, error } = await client.from('connect_members').select('user_id, name, side').eq('room_id', roomId);
      if (error || closed) return;
      members = (data ?? []) as MemberRow[];
      report();
    };

    const receive = (row: MessageRow) => {
      if (closed) return;
      if (row.deleted_at) {
        events.onMessageDeleted(row.id);
        return;
      }
      if (delivered.has(row.id)) return;
      delivered.add(row.id);
      events.onMessage(toMessage(row));
    };

    // Whatever happened while this phone was not listening: joins, messages, deletions, the end.
    const catchUp = async () => {
      try {
        (await firstLoad.get(roomId))?.forEach((id) => delivered.add(id));
        await loadMembers();
        (await messageRows(roomId)).forEach(receive);
        const { data } = await client.from('connect_rooms').select('status').eq('id', roomId).maybeSingle<{ status: Room['status'] }>();
        if (!closed && data?.status === 'ended') events.onEnded();
      } catch {
        // Still offline: the next reconnect tries again.
      }
    };

    const start = async () => {
      await closing.get(topic);
      me = (await requireSession()).user.id;
      if (closed) return;
      const inRoom = `room_id=eq.${roomId}`;
      const opened = client.channel(topic, { config: { presence: { key: me } } });
      channel = opened;
      opened
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'connect_messages', filter: inRoom }, (p) =>
          receive(p.new as MessageRow)
        )
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'connect_messages', filter: inRoom }, (p) =>
          receive(p.new as MessageRow)
        )
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'connect_members', filter: inRoom }, () => {
          loadMembers();
        })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'connect_rooms', filter: `id=eq.${roomId}` }, (p) => {
          if (!closed && (p.new as RoomRow).status === 'ended') events.onEnded();
        })
        .on('presence', { event: 'sync' }, () => {
          // Someone may have come online before their join reached this phone.
          if (Object.keys(opened.presenceState()).some((id) => !members.some((m) => m.user_id === id))) loadMembers();
          else report();
        })
        // Database changes start flowing a moment after the channel itself is joined.
        .on('system', {}, (p: { extension?: string; status?: string }) => {
          if (p.extension === 'postgres_changes' && p.status === 'ok') catchUp();
        })
        .subscribe((status) => {
          if (closed) return;
          if (status === 'SUBSCRIBED') {
            events.onConnection?.('live');
            opened.track({ at: new Date().toISOString() });
            catchUp();
          } else {
            // The client rejoins by itself and reports SUBSCRIBED again.
            events.onConnection?.('offline');
          }
        });
    };

    events.onConnection?.('connecting');
    start().catch(() => {
      if (!closed) events.onConnection?.('offline');
    });

    return () => {
      closed = true;
      firstLoad.delete(roomId);
      if (channel) closing.set(topic, client.removeChannel(channel));
    };
  },

  async end(_token, roomId) {
    await call('connect_end_room', { p_room: roomId });
  },

  async recentPartners() {
    const rows = await call<{ user_id: string; name: string }[] | null>('connect_recent_partners', {});
    return (rows ?? []).map((r) => ({ userId: r.user_id, name: r.name }));
  },

  async inviteUser(_token, roomId, userId) {
    await call('connect_invite_user', { p_room: roomId, p_user: userId });
  },

  async inviteEmail(_token, roomId, email) {
    await call('connect_invite_email', { p_room: roomId, p_email: email });
  },

  async invites() {
    const rows = await call<{ id: string; from_name: string; from_side: RoomSide; created_at: string }[] | null>('connect_my_invites', {});
    return (rows ?? []).map((r) => ({ id: r.id, fromName: r.from_name, fromSide: r.from_side, createdAt: r.created_at }));
  },

  async acceptInvite(_token, inviteId, side) {
    return toRoom(await call<RoomRow>('connect_accept_invite', { p_invite: inviteId, p_side: side }));
  },

  async declineInvite(_token, inviteId) {
    await call('connect_decline_invite', { p_invite: inviteId });
  },

  watchInvites(_token, onChange) {
    const client = db();
    let channel: RealtimeChannel | null = null;
    let closed = false;
    const start = async () => {
      const me = (await requireSession()).user.id;
      if (closed) return;
      const mine = { schema: 'public', table: 'connect_invites', filter: `to_user=eq.${me}` };
      // A new name each time, so a channel that is still closing is never reused.
      channel = client
        .channel(`invites:${me}:${Date.now()}`)
        .on('postgres_changes', { event: 'INSERT', ...mine }, onChange)
        .on('postgres_changes', { event: 'UPDATE', ...mine }, onChange);
      channel.subscribe((status) => {
        // Also catches invites sent while this phone was not connected.
        if (status === 'SUBSCRIBED') onChange();
      });
    };
    start().catch(() => undefined);
    return () => {
      closed = true;
      if (channel) client.removeChannel(channel);
    };
  },
};
