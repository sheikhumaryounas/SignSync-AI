// SignSync Connect rooms without a server. Rooms are kept in AsyncStorage and live events go through a
// BroadcastChannel, so on the web two tabs of the same browser (signed in to two accounts) really
// talk to each other. On a phone there is no channel: a room only ever has this phone in it, and
// a code from another phone is not found. With .env set, ../supabase/roomsSupabase.ts is used instead.
import { RoomsApi } from '../rooms';
import { ApiError, NewRoomMessage, Room, RoomEvents, RoomInvite, RoomMessage, RoomParticipant, RoomSide } from '../types';
import { ACCOUNTS_KEY, delay, newId, readJson, userIdFromToken, writeJson } from './store';

const ROOMS_KEY = 'signsync.mock.rooms.v1';
const INVITES_KEY = 'signsync.mock.invites.v1';

type StoredInvite = RoomInvite & { roomId: string; toUser: string };

interface StoredMember {
  userId: string;
  name: string;
  side: RoomSide;
}

interface StoredRoom {
  room: Room;
  members: StoredMember[];
  messages: RoomMessage[];
}

type BusEvent =
  | { type: 'message'; roomId: string; message: RoomMessage }
  | { type: 'deleted'; roomId: string; messageId: string }
  | { type: 'members'; roomId: string }
  | { type: 'online'; roomId: string; userId: string; online: boolean }
  | { type: 'who'; roomId: string }
  | { type: 'ended'; roomId: string }
  | { type: 'invite'; roomId: string };

// ---------- event bus: this tab's listeners, plus other tabs when the browser has a channel ----------

const listeners = new Set<(e: BusEvent) => void>();
const channel: BroadcastChannel | null =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('signsync-rooms') : null;
channel?.addEventListener('message', (e: MessageEvent<BusEvent>) => listeners.forEach((l) => l(e.data)));

function emit(event: BusEvent) {
  listeners.forEach((l) => l(event));
  channel?.postMessage(event);
}

// ---------- storage ----------

async function readRooms(): Promise<Record<string, StoredRoom>> {
  return (await readJson<Record<string, StoredRoom>>(ROOMS_KEY)) ?? {};
}

async function updateRoom(roomId: string, change: (r: StoredRoom) => void): Promise<StoredRoom> {
  const rooms = await readRooms();
  const stored = rooms[roomId];
  if (!stored) throw new ApiError('not_found', 'This conversation no longer exists.');
  change(stored);
  await writeJson(ROOMS_KEY, rooms);
  return stored;
}

async function roomFor(userId: string, roomId: string): Promise<StoredRoom> {
  const stored = (await readRooms())[roomId];
  if (!stored || !stored.members.some((m) => m.userId === userId)) {
    throw new ApiError('not_found', 'This conversation no longer exists.');
  }
  return stored;
}

// A token that carries the user's name keeps two tabs apart without asking the auth adapter.
function nameInToken(accessToken: string): string | null {
  const part = accessToken.split('.')[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const name = JSON.parse(atob(b64))?.user_metadata?.name;
    return typeof name === 'string' && name.trim() ? name.trim() : null;
  } catch {
    return null;
  }
}

function newCode(taken: Set<string>): string {
  for (;;) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    if (!taken.has(code)) return code;
  }
}

const readInvites = async () => (await readJson<StoredInvite[]>(INVITES_KEY)) ?? [];

async function addInvite(fromId: string, roomId: string, toUser: string | undefined): Promise<void> {
  const stored = await roomFor(fromId, roomId);
  if (stored.room.status === 'ended') throw new ApiError('room_ended', 'This conversation has ended.');
  if (!toUser || stored.members.some((m) => m.userId === toUser)) return;
  const me = stored.members.find((m) => m.userId === fromId)!;
  const others = (await readInvites()).filter((i) => !(i.roomId === roomId && i.toUser === toUser));
  const invite = { id: newId('inv'), roomId, toUser, fromName: me.name, fromSide: me.side, createdAt: new Date().toISOString() };
  await writeJson(INVITES_KEY, [invite, ...others]);
  emit({ type: 'invite', roomId });
}

const removeInvite = async (id: string) => writeJson(INVITES_KEY, (await readInvites()).filter((i) => i.id !== id));

/** `nameOf` asks the active auth adapter for the signed-in user's name. */
export function createMockRooms(lookUpName: (accessToken: string) => Promise<string>): RoomsApi {
  const nameOf = async (accessToken: string) => nameInToken(accessToken) ?? (await lookUpName(accessToken));
  return {
    async create(accessToken, side) {
      const userId = userIdFromToken(accessToken);
      const name = await nameOf(accessToken);
      await delay(250);
      const rooms = await readRooms();
      const taken = new Set(Object.values(rooms).filter((r) => r.room.status === 'open').map((r) => r.room.code));
      const room: Room = {
        id: newId('room'),
        code: newCode(taken),
        createdBy: userId,
        status: 'open',
        createdAt: new Date().toISOString(),
      };
      rooms[room.id] = { room, members: [{ userId, name, side }], messages: [] };
      await writeJson(ROOMS_KEY, rooms);
      return room;
    },

    async join(accessToken, code, side) {
      const userId = userIdFromToken(accessToken);
      const name = await nameOf(accessToken);
      await delay(250);
      const matches = Object.values(await readRooms())
        .filter((r) => r.room.code === code)
        .sort((a, b) => b.room.createdAt.localeCompare(a.room.createdAt));
      const found = matches.find((r) => r.room.status === 'open') ?? matches[0];
      if (!found) throw new ApiError('not_found', 'No conversation has this code.');
      if (found.room.status === 'ended') throw new ApiError('room_ended', 'This conversation has ended.');
      if (found.members.some((m) => m.userId === userId)) return found.room;
      if (found.members.length >= 2) throw new ApiError('room_full', 'Two people are already in this conversation.');
      const updated = await updateRoom(found.room.id, (r) => {
        r.members.push({ userId, name, side });
      });
      emit({ type: 'members', roomId: found.room.id });
      return updated.room;
    },

    async listOpen(accessToken) {
      const userId = userIdFromToken(accessToken);
      return Object.values(await readRooms())
        .filter((r) => r.room.status === 'open')
        .sort((a, b) => b.room.createdAt.localeCompare(a.room.createdAt))
        .flatMap((r) => {
          const mine = r.members.find((m) => m.userId === userId);
          if (!mine) return [];
          const partnerName = r.members.find((m) => m.userId !== userId)?.name;
          return [{ room: r.room, side: mine.side, ...(partnerName ? { partnerName } : {}) }];
        });
    },

    async messages(accessToken, roomId) {
      const userId = userIdFromToken(accessToken);
      return (await roomFor(userId, roomId)).messages;
    },

    async send(accessToken, roomId, input: NewRoomMessage) {
      const userId = userIdFromToken(accessToken);
      const stored = await roomFor(userId, roomId);
      if (stored.room.status === 'ended') throw new ApiError('room_ended', 'This conversation has ended.');
      const me = stored.members.find((m) => m.userId === userId)!;
      const message: RoomMessage = {
        ...input,
        id: newId('msg'),
        roomId,
        senderId: userId,
        senderName: me.name,
        side: me.side,
        createdAt: new Date().toISOString(),
      };
      await updateRoom(roomId, (r) => {
        r.messages.push(message);
      });
      emit({ type: 'message', roomId, message });
      return message;
    },

    async deleteMessage(accessToken, roomId, messageId) {
      const userId = userIdFromToken(accessToken);
      const stored = await roomFor(userId, roomId);
      if (stored.room.status === 'ended') throw new ApiError('room_ended', 'This conversation has ended.');
      const message = stored.messages.find((m) => m.id === messageId);
      if (!message) return;
      if (message.senderId !== userId) throw new ApiError('forbidden', 'Only the sender can delete a message.');
      await updateRoom(roomId, (r) => {
        r.messages = r.messages.filter((m) => m.id !== messageId);
      });
      emit({ type: 'deleted', roomId, messageId });
    },

    subscribe(accessToken, roomId, events: RoomEvents) {
      const userId = userIdFromToken(accessToken);
      // Who has the room open right now, as other tabs report it. This tab is always online.
      const online = new Set<string>([userId]);
      let members: StoredMember[] = [];
      let closed = false;

      const report = () => {
        const list: RoomParticipant[] = members.map((m) => ({ ...m, online: online.has(m.userId) }));
        events.onParticipants(list);
      };
      const reload = async () => {
        const stored = (await readRooms())[roomId];
        if (closed || !stored) return;
        members = stored.members;
        report();
        if (stored.room.status === 'ended') events.onEnded();
      };

      const listener = (e: BusEvent) => {
        if (closed || e.roomId !== roomId) return;
        switch (e.type) {
          case 'message':
            events.onMessage(e.message);
            break;
          case 'deleted':
            events.onMessageDeleted(e.messageId);
            break;
          case 'members':
            reload();
            break;
          case 'online':
            if (e.userId === userId) break;
            if (e.online) online.add(e.userId);
            else online.delete(e.userId);
            report();
            break;
          case 'who':
            // Another tab opened the room and asks who is here.
            emit({ type: 'online', roomId, userId, online: true });
            break;
          case 'ended':
            events.onEnded();
            break;
        }
      };
      listeners.add(listener);

      const goOffline = () => emit({ type: 'online', roomId, userId, online: false });
      const onPageHide = () => goOffline();
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('pagehide', onPageHide);
      }

      events.onConnection?.('connecting');
      reload().then(() => {
        if (closed) return;
        events.onConnection?.('live');
        emit({ type: 'online', roomId, userId, online: true });
        emit({ type: 'who', roomId });
      });

      return () => {
        closed = true;
        listeners.delete(listener);
        if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
          window.removeEventListener('pagehide', onPageHide);
        }
        goOffline();
      };
    },

    async recentPartners(accessToken) {
      const userId = userIdFromToken(accessToken);
      const partners = new Map<string, string>();
      Object.values(await readRooms())
        .filter((r) => r.members.some((m) => m.userId === userId))
        .sort((a, b) => b.room.createdAt.localeCompare(a.room.createdAt))
        .forEach((r) => r.members.forEach((m) => m.userId !== userId && partners.set(m.userId, m.name)));
      return [...partners].slice(0, 10).map(([id, name]) => ({ userId: id, name }));
    },

    async inviteUser(accessToken, roomId, toUser) {
      await addInvite(userIdFromToken(accessToken), roomId, toUser);
    },

    async inviteEmail(accessToken, roomId, email) {
      const userId = userIdFromToken(accessToken);
      const accounts = (await readJson<Record<string, { user: { id: string; email: string } }>>(ACCOUNTS_KEY)) ?? {};
      const found = Object.values(accounts).find((a) => a.user.email.toLowerCase() === email.trim().toLowerCase());
      await addInvite(userId, roomId, found && found.user.id !== userId ? found.user.id : undefined);
    },

    async invites(accessToken) {
      const userId = userIdFromToken(accessToken);
      const rooms = await readRooms();
      return (await readInvites()).filter((i) => {
        const stored = rooms[i.roomId];
        return i.toUser === userId && stored?.room.status === 'open' && stored.members.length < 2;
      });
    },

    async acceptInvite(accessToken, inviteId, side) {
      const userId = userIdFromToken(accessToken);
      const invite = (await readInvites()).find((i) => i.id === inviteId && i.toUser === userId);
      if (!invite) throw new ApiError('not_found', 'This conversation no longer exists.');
      const stored = (await readRooms())[invite.roomId];
      if (!stored) throw new ApiError('not_found', 'This conversation no longer exists.');
      const room = await this.join(accessToken, stored.room.code, side);
      await removeInvite(inviteId);
      return room;
    },

    async declineInvite(accessToken, inviteId) {
      userIdFromToken(accessToken);
      await removeInvite(inviteId);
    },

    watchInvites(_accessToken, onChange) {
      const listener = (e: BusEvent) => {
        if (e.type === 'invite') onChange();
      };
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async end(accessToken, roomId) {
      const userId = userIdFromToken(accessToken);
      await roomFor(userId, roomId);
      await updateRoom(roomId, (r) => {
        if (r.room.status === 'ended') return;
        r.room.status = 'ended';
        r.room.endedAt = new Date().toISOString();
      });
      emit({ type: 'ended', roomId });
    },
  };
}
