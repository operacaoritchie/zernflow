import { describe, expect, it } from "vitest";
import { channelPatch } from "./channel-sync";

const channel = { username: "clinica", display_name: "Clinica", profile_picture: null, is_active: true };
const account = { username: "clinica", displayName: "Clinica", isActive: true };

describe("channelPatch", () => {
  it("changes nothing when the channel already matches the account", () => {
    expect(channelPatch(channel, account)).toBeNull();
  });
  it("turns a channel back on when its Zernio account is connected again", () => {
    expect(channelPatch({ ...channel, is_active: false }, account)).toEqual({ is_active: true });
  });
  it("leaves it off while Zernio says the account is not working", () => {
    expect(channelPatch({ ...channel, is_active: false }, { ...account, isActive: false })).toBeNull();
    expect(channelPatch({ ...channel, is_active: false }, { ...account, needsReconnection: true })).toBeNull();
  });
  it("refreshes the name and picture", () => {
    expect(channelPatch(channel, { ...account, displayName: "Nova", profilePicture: "p.jpg" })).toEqual({
      username: "clinica",
      display_name: "Nova",
      profile_picture: "p.jpg",
    });
  });
});
