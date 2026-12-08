// A room can be left open and continued later, and the other person may end it while this phone is
// away. So each room this phone enters is noted here until its conversation is in History.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, RoomMessage } from '../api';

const key = (userId: string) => `signsync.connect.unsaved.${userId}`;

async function read(userId: string): Promise<string[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(key(userId))) ?? '[]');
  } catch {
    return [];
  }
}

export async function trackRoom(userId: string, roomId: string): Promise<void> {
  const ids = await read(userId);
  if (!ids.includes(roomId)) await AsyncStorage.setItem(key(userId), JSON.stringify([...ids, roomId]));
}

export async function untrackRoom(userId: string, roomId: string): Promise<void> {
  const ids = await read(userId);
  await AsyncStorage.setItem(key(userId), JSON.stringify(ids.filter((id) => id !== roomId)));
}

/** One room's messages as the history entry of this user. */
export const roomHistory = (list: RoomMessage[], me: string, title: string) => ({
  title,
  modality: 'bidirectional' as const,
  startedAt: list[0].createdAt,
  endedAt: new Date().toISOString(),
  records: list.map((m) => ({
    speaker: m.senderId === me ? ('self' as const) : ('other' as const),
    speakerName: m.senderName,
    inputMode: m.inputMode,
    outputEn: m.textEn,
    outputUr: m.textUr,
    signSequence: m.signSequence,
    createdAt: m.createdAt,
  })),
});

/**
 * Saves the rooms that ended while this phone was away. `openIds` are the rooms still open.
 * Returns how many were saved; a room that could not be saved is tried again next time.
 */
export async function saveEndedRooms(
  accessToken: string,
  userId: string,
  openIds: string[],
  titleFor: (otherName?: string) => string
): Promise<number> {
  let count = 0;
  for (const roomId of await read(userId)) {
    if (openIds.includes(roomId)) continue;
    try {
      const list = await api.rooms.messages(accessToken, roomId);
      if (list.length > 0) {
        const other = list.find((m) => m.senderId !== userId)?.senderName;
        await api.history.create(accessToken, roomHistory(list, userId, titleFor(other)));
        count += 1;
      }
      await untrackRoom(userId, roomId);
    } catch {
      // Offline, or the room is gone: leave it for the next visit.
    }
  }
  return count;
}
