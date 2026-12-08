import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '../../context/AuthContext';
import { api, Room, RoomInvite, RoomSide } from '../api';

/** This user's unanswered room invites, kept up to date while the app is open. */
export function useInvites() {
  const { user, accessToken } = useAuth();
  const [invites, setInvites] = useState<RoomInvite[]>([]);

  const refresh = useCallback(() => {
    if (!accessToken) return;
    // Quiet on failure: the screens that need the database say so themselves.
    api.rooms
      .invites(accessToken)
      .then(setInvites)
      .catch(() => undefined);
  }, [accessToken]);

  useEffect(() => {
    if (!accessToken) return;
    refresh();
    const stop = api.rooms.watchInvites(accessToken, refresh);
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      stop();
      app.remove();
    };
  }, [accessToken, refresh]);

  /** A Deaf user signs; anyone else takes the side the inviter did not. */
  const sideFor = (invite: RoomInvite): RoomSide =>
    user?.role === 'deaf_mute' || invite.fromSide === 'speaker' ? 'signer' : 'speaker';

  const accept = async (invite: RoomInvite): Promise<{ room: Room; side: RoomSide }> => {
    const side = sideFor(invite);
    try {
      return { room: await api.rooms.acceptInvite(accessToken!, invite.id, side), side };
    } finally {
      refresh();
    }
  };

  const decline = async (invite: RoomInvite) => {
    setInvites((list) => list.filter((i) => i.id !== invite.id));
    await api.rooms.declineInvite(accessToken!, invite.id);
  };

  return { invites, accept, decline };
}
