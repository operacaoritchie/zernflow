interface ChannelState {
  username: string | null;
  display_name: string | null;
  profile_picture: string | null;
  is_active: boolean;
}

interface AccountState {
  username?: string | null;
  displayName?: string | null;
  profilePicture?: string | null;
  isActive?: boolean;
  needsReconnection?: boolean;
}

export type ChannelPatch = Partial<ChannelState>;

/**
 * What a sync has to change on a channel whose Zernio account still exists, or
 * null when nothing does. Only a sync ever turns a channel off (its account was
 * missing from the list), so a sync has to turn it back on once the account
 * returns: while it is off the webhook refuses every message sent to it.
 */
export function channelPatch(channel: ChannelState, account: AccountState): ChannelPatch | null {
  const patch: ChannelPatch = {};

  const profile = {
    username: account.username || null,
    display_name: account.displayName || account.username || null,
    profile_picture: account.profilePicture || null,
  };
  if (
    channel.username !== profile.username ||
    channel.display_name !== profile.display_name ||
    channel.profile_picture !== profile.profile_picture
  ) {
    Object.assign(patch, profile);
  }

  const working = account.isActive !== false && account.needsReconnection !== true;
  if (!channel.is_active && working) patch.is_active = true;

  return Object.keys(patch).length > 0 ? patch : null;
}
