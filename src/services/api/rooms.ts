import { NewRoomMessage, OpenRoom, Room, RoomEvents, RoomInvite, RoomPartner, RoomMessage, RoomSide } from './types';

/**
 * SignSync Connect: two-phone conversation (SRS extension: each person talks from their own phone).
 *
 * One person creates a room and reads its six-digit code to the other, who joins with it. A room
 * holds two people. Every message goes through the server to the other phone straight away, and
 * each phone turns it into its own output: speech and text for a hearing person, the sign avatar
 * and a vibration for a Deaf person. Either person can end the room, which ends it for both.
 *
 * Adapters: supabase/roomsSupabase.ts, and mock/roomsMock.ts without .env. Both follow these rules:
 * - create: a new open room with a code no other open room uses; the caller joins it on `side`.
 * - join: by code. 'not_found' if no open room has it, 'room_ended' if it has ended, 'room_full'
 *   if two other people are in it. Joining a room you are already in just returns it.
 * - listOpen: the caller's rooms that have not ended, newest first, to continue one later.
 * - messages: the whole conversation so far, oldest first, so a phone that reconnects catches up.
 * - send: stores the message and delivers it to both phones through `subscribe` (the sender
 *   gets its own message back too, which is how it shows up in the sender's thread).
 * - deleteMessage: only the sender may delete a message ('forbidden' otherwise), and only while the
 *   room is open ('room_ended'). It goes from both phones through `onMessageDeleted`.
 * - subscribe: realtime messages, deletions, participants with online presence, and the end of the room.
 *   Returns a function that stops listening and marks this phone offline.
 * - end: closes the room for both. Each phone saves the conversation to its own history; one that
 *   was away then saves it on its next visit to the lobby (services/rooms/unsavedRooms.ts).
 * Invites, for reaching someone without sending the code:
 * - inviteEmail / inviteUser: asks one person into the caller's open room. An email with no account
 *   succeeds silently, so the app never reveals who is registered. inviteUser is for recent partners.
 * - invites: the caller's unanswered invites to rooms still open with a free place.
 * - watchInvites: calls back when an invite arrives or changes; returns a function that stops it.
 * Only the room's participants may read or write it (row-level security).
 */
export interface RoomsApi {
  create(accessToken: string, side: RoomSide): Promise<Room>;
  join(accessToken: string, code: string, side: RoomSide): Promise<Room>;
  listOpen(accessToken: string): Promise<OpenRoom[]>;
  messages(accessToken: string, roomId: string): Promise<RoomMessage[]>;
  send(accessToken: string, roomId: string, message: NewRoomMessage): Promise<RoomMessage>;
  deleteMessage(accessToken: string, roomId: string, messageId: string): Promise<void>;
  subscribe(accessToken: string, roomId: string, events: RoomEvents): () => void;
  end(accessToken: string, roomId: string): Promise<void>;
  recentPartners(accessToken: string): Promise<RoomPartner[]>;
  inviteUser(accessToken: string, roomId: string, userId: string): Promise<void>;
  inviteEmail(accessToken: string, roomId: string, email: string): Promise<void>;
  invites(accessToken: string): Promise<RoomInvite[]>;
  acceptInvite(accessToken: string, inviteId: string, side: RoomSide): Promise<Room>;
  declineInvite(accessToken: string, inviteId: string): Promise<void>;
  watchInvites(accessToken: string, onChange: () => void): () => void;
}

export const ROOM_CODE_LENGTH = 6;

/** What a room's QR code holds. */
export const roomQrText = (code: string) => `signsync:join:${code}`;
/** The room code in a scanned QR, or null when it is some other QR code. */
export const codeFromQr = (text: string) => /^signsync:join:(\d{6})$/.exec(text.trim())?.[1] ?? null;

/** Keeps the digits of what was typed, up to six: "482 913" and "482-913" both give "482913". */
export const normalizeRoomCode = (input: string) => input.replace(/\D/g, '').slice(0, ROOM_CODE_LENGTH);

/** "482913" → "482 913", easier to read aloud. */
export const formatRoomCode = (code: string) => (code.length > 3 ? `${code.slice(0, 3)} ${code.slice(3)}` : code);
