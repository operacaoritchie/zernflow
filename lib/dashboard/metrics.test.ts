import { describe, expect, it } from "vitest";
import {
  afterLead, between, buildFunnel, dailySeries, dayKey, delta, deltaTone, durationParts, firstStarts, groupOrigins, isRealNewContact, labelStep, latestLeads, leadIdsIn, leadTimes,
  medianTimeToLead, originMetadata, parseLeadFilter, savedAfterStart,
  orderedFieldSlugs, parsePeriod, percent, periodWindow, prioritizeWaiting, timeLeft, windowStats,
} from "./metrics";

const NOW = new Date("2026-11-28T15:00:00Z"); // 12:00 in Brasília

describe("period", () => {
  it("defaults to 7 days and accepts only known values", () => {
    expect(parsePeriod(undefined)).toBe("7d");
    expect(parsePeriod("lixo")).toBe("7d");
    expect(parsePeriod(["today"])).toBe("today");
    expect(parsePeriod("30d")).toBe("30d");
  });
  it("today starts at Brasília midnight and the previous period has the same length", () => {
    const w = periodWindow("today", NOW);
    expect(w.from.toISOString()).toBe("2026-11-28T03:00:00.000Z");
    expect(w.prevFrom.toISOString()).toBe("2026-11-27T15:00:00.000Z");
    expect(w.prevTo.toISOString()).toBe("2026-11-28T03:00:00.000Z");
    expect(w.days).toBe(1);
  });
  it("7d covers seven Brazilian days including today", () => {
    expect(periodWindow("7d", NOW).from.toISOString()).toBe("2026-11-22T03:00:00.000Z");
  });
  it("between is half-open", () => {
    expect(between("2026-11-28T03:00:00Z", new Date("2026-11-28T03:00:00Z"), NOW)).toBe(true);
    expect(between("2026-11-28T15:00:00Z", new Date("2026-11-28T03:00:00Z"), NOW)).toBe(false);
    expect(between(null, new Date(0), NOW)).toBe(false);
  });
  it("dayKey uses Brasília time", () => {
    expect(dayKey("2026-11-28T01:30:00Z")).toBe("2026-11-27");
    expect(dayKey("2026-11-28T03:00:00Z")).toBe("2026-11-28");
  });
});

describe("people and leads", () => {
  it("tells synced old conversations from people who really arrived", () => {
    expect(isRealNewContact({ created_at: "2026-11-26T12:00:00Z", last_interaction_at: "2026-11-20T10:00:00Z" })).toBe(false);
    expect(isRealNewContact({ created_at: "2026-11-26T12:00:00Z", last_interaction_at: "2026-11-26T12:00:00Z" })).toBe(true);
    expect(isRealNewContact({ created_at: "2026-11-26T12:00:30Z", last_interaction_at: "2026-11-26T12:00:00Z" })).toBe(true);
    expect(isRealNewContact({ created_at: "2026-11-26T12:00:00Z", last_interaction_at: null })).toBe(true);
  });
  it("keeps the earliest time a phone was saved per contact", () => {
    const m = leadTimes([
      { contact_id: "a", updated_at: "2026-11-28T10:00:00Z" },
      { contact_id: "a", updated_at: "2026-11-27T10:00:00Z" },
      { contact_id: "b", updated_at: "2026-11-26T10:00:00Z" },
    ]);
    expect(m.get("a")).toBe("2026-11-27T10:00:00Z");
    expect(m.size).toBe(2);
  });
  it("delta and percent", () => {
    expect(delta(10, 5)).toEqual({ pct: 100, direction: "up" });
    expect(delta(3, 4)).toEqual({ pct: -25, direction: "down" });
    expect(delta(0, 0)).toEqual({ pct: null, direction: "flat" });
    expect(delta(4, 0)).toEqual({ pct: null, direction: "up" });
    expect(delta(5, 5)).toEqual({ pct: 0, direction: "flat" });
    expect(percent(9, 20)).toBe(45);
    expect(percent(1, 0)).toBeNull();
  });
});

describe("series", () => {
  it("buckets by Brazilian day, oldest first, ignoring days outside the range", () => {
    const s = dailySeries(["2026-11-28T10:00:00Z", "2026-11-27T10:00:00Z"], ["2026-11-28T11:00:00Z", "2026-11-01T10:00:00Z"], NOW, 3);
    expect(s.map((p) => p.day)).toEqual(["2026-11-26", "2026-11-27", "2026-11-28"]);
    expect(s.map((p) => p.leads)).toEqual([0, 1, 1]);
    expect(s.map((p) => p.people)).toEqual([0, 0, 1]);
  });
});

describe("funnel", () => {
  const entrants = new Set(["a", "b", "c", "d", "e"]);
  it("counts who reached each stage, who waits and who dropped", () => {
    const f = buildFunnel({
      entrants,
      activeEntrants: new Set(["c", "d"]),
      entryLabel: "Entraram",
      stages: [
        { label: "Nome", contactsWithValue: new Set(["a", "b", "d", "zzz"]) },
        { label: "Telefone", contactsWithValue: new Set(["a"]) },
      ],
    });
    expect(f.map((s) => s.reached)).toEqual([5, 3, 1]);
    expect(f.map((s) => s.pctOfEntrants)).toEqual([100, 60, 20]);
    // c waits right after entering; d waits after giving the name
    expect(f.map((s) => s.waiting)).toEqual([1, 1, 0]);
    // entered 5, 3 gave a name, 1 waits at entry -> 1 dropped; name 3, phone 1, 1 waits -> 1 dropped
    expect(f.map((s) => s.dropped)).toEqual([1, 1, 0]);
    // share of the people who reached the stage before, and where most people are lost
    expect(f.map((s) => s.pctOfPrevious)).toEqual([null, 60, 33]);
    expect(f.map((s) => s.biggestDrop)).toEqual([false, true, false]);
  });
  it("marks the later stage when it loses more people", () => {
    const f = buildFunnel({
      entrants: new Set(["a", "b", "c", "d", "e", "f"]),
      activeEntrants: new Set(),
      entryLabel: "Entraram",
      stages: [{ label: "Nome", contactsWithValue: new Set(["a", "b", "c", "d", "e"]) }, { label: "Telefone", contactsWithValue: new Set(["a"]) }],
    });
    expect(f.map((s) => s.biggestDrop)).toEqual([false, false, true]);
  });
  it("handles an empty cohort", () => {
    const f = buildFunnel({ entrants: new Set(), activeEntrants: new Set(), entryLabel: "x", stages: [] });
    expect(f).toEqual([{ label: "x", reached: 0, pctOfEntrants: null, pctOfPrevious: null, biggestDrop: false, waiting: 0, dropped: 0 }]);
  });
  it("marks no drop when nobody is lost", () => {
    const f = buildFunnel({ entrants: new Set(["a"]), activeEntrants: new Set(), entryLabel: "x", stages: [{ label: "Nome", contactsWithValue: new Set(["a"]) }] });
    expect(f.map((s) => s.biggestDrop)).toEqual([false, false]);
  });
});

describe("a field counts only when saved after the person entered", () => {
  const sessions = [
    { contact_id: "a", flow_id: "f1", created_at: "2026-11-27T10:00:00Z" },
    { contact_id: "a", flow_id: "f1", created_at: "2026-11-28T09:00:00Z" },
    { contact_id: "b", flow_id: "f1", created_at: "2026-11-28T10:00:00Z" },
    { contact_id: "c", flow_id: "f2", created_at: "2026-11-28T11:00:00Z" },
    { contact_id: "old", flow_id: "f1", created_at: "2026-11-10T10:00:00Z" },
  ];
  const from = new Date("2026-11-22T03:00:00Z");
  it("finds when each person first entered in the window, per flow or overall", () => {
    expect(firstStarts(sessions, from, NOW)).toEqual(new Map([["a", "2026-11-27T10:00:00Z"], ["b", "2026-11-28T10:00:00Z"], ["c", "2026-11-28T11:00:00Z"]]));
    expect(firstStarts(sessions, from, NOW, "f2")).toEqual(new Map([["c", "2026-11-28T11:00:00Z"]]));
  });
  it("leaves out a value saved before the person entered", () => {
    const starts = firstStarts(sessions, from, NOW);
    const got = savedAfterStart(
      [
        { contact_id: "a", updated_at: "2026-11-27T10:05:00Z" }, // after entering
        { contact_id: "b", updated_at: "2026-11-20T08:00:00Z" }, // had the phone from an earlier visit
        { contact_id: "c", updated_at: "2026-11-28T11:00:00Z" }, // same instant counts
        { contact_id: "ghost", updated_at: "2026-11-28T12:00:00Z" }, // never entered
      ],
      starts
    );
    expect([...got].sort()).toEqual(["a", "c"]);
  });
});

describe("time until the phone is saved", () => {
  it("is the median between entering the flow and leaving the phone", () => {
    const sessions = [
      { contact_id: "a", flow_id: "f1", created_at: "2026-11-28T10:00:00Z" },
      { contact_id: "b", flow_id: "f1", created_at: "2026-11-28T10:00:00Z" },
      { contact_id: "c", flow_id: "f1", created_at: "2026-11-28T10:00:00Z" },
      { contact_id: "c", flow_id: "f1", created_at: "2026-11-28T12:00:00Z" }, // came back after becoming a lead
      { contact_id: "d", flow_id: "f2", created_at: "2026-11-28T10:00:00Z" },
    ];
    const leadAt = new Map([["a", "2026-11-28T10:02:00Z"], ["b", "2026-11-28T10:04:00Z"], ["c", "2026-11-28T10:30:00Z"], ["d", "2026-11-28T10:01:00Z"], ["x", "2026-11-28T09:00:00Z"]]);
    expect(medianTimeToLead(sessions, leadAt, "f1")).toBe(4 * 60_000);
    expect(medianTimeToLead(sessions.slice(0, 2), leadAt, "f1")).toBe(3 * 60_000);
    expect(medianTimeToLead(sessions, new Map(), "f1")).toBeNull();
  });
  it("is said in minutes, or hours and minutes", () => {
    expect(durationParts(20_000)).toEqual({ kind: "under", hours: 0, minutes: 0 });
    expect(durationParts(4.5 * 60_000)).toEqual({ kind: "minutes", hours: 0, minutes: 5 });
    expect(durationParts(130 * 60_000)).toEqual({ kind: "hours", hours: 2, minutes: 10 });
  });
});

describe("after the lead", () => {
  it("counts leads of the period nobody reached on WhatsApp yet", () => {
    const r = afterLead(["a", "b", "c", "d"], new Set(["a", "zz"]), new Set(["c"]));
    expect(r).toEqual({ total: 4, contacted: 2, uncontacted: 2 });
    expect(afterLead([], new Set(), new Set())).toEqual({ total: 0, contacted: 0, uncontacted: 0 });
  });
});

describe("origins", () => {
  it("groups comments by post, counts each lead once and says what share became a lead", () => {
    const rows = groupOrigins(
      [
        { contact_id: "a", metadata: { postId: "p1", isLive: true, dmSent: true } },
        { contact_id: "a", metadata: { postId: "p1", isLive: true, dmSent: false } },
        { contact_id: "b", metadata: { postId: "p1", dmSent: true } },
        { contact_id: "c", metadata: { postId: "p2", dmSent: true } },
        { contact_id: "d", metadata: null },
      ],
      new Set(["a", "c"])
    );
    expect(rows).toEqual([
      { postId: "p1", isLive: true, comments: 3, dms: 2, leads: 1, people: 2, leadPct: 50, caption: null, permalink: null },
      { postId: "p2", isLive: false, comments: 1, dms: 1, leads: 1, people: 1, leadPct: 100, caption: null, permalink: null },
    ]);
  });
  it("names the post with the caption and link saved with the newer events", () => {
    const rows = groupOrigins(
      [
        { contact_id: "a", metadata: { postId: "p1" } }, // event from before captions were saved
        { contact_id: "b", metadata: { postId: "p1", caption: "Curso de harmonização", permalink: "https://www.instagram.com/p/abc/" } },
      ],
      new Set()
    );
    expect(rows[0].caption).toBe("Curso de harmonização");
    expect(rows[0].permalink).toBe("https://www.instagram.com/p/abc/");
    expect(rows[0].leadPct).toBe(0);
  });
  it("keeps only a short caption and a real web link from what the webhook sends", () => {
    expect(originMetadata({ content: "  Vagas abertas!\n\nComente CURSO  ", permalink: "https://www.instagram.com/p/abc/" }))
      .toEqual({ caption: "Vagas abertas! Comente CURSO", permalink: "https://www.instagram.com/p/abc/" });
    const long = originMetadata({ content: "x".repeat(200), permalink: null });
    expect(long.caption!.length).toBe(80);
    expect(long.caption!.endsWith("…")).toBe(true);
    expect("permalink" in long).toBe(false);
    expect(originMetadata({ content: null, permalink: "javascript:alert(1)" })).toEqual({});
    expect(originMetadata(undefined)).toEqual({});
  });
});

describe("trend labels", () => {
  it("labels every day in a week and every few days in longer ranges", () => {
    expect(labelStep(7)).toBe(1);
    expect(labelStep(1)).toBe(1);
    expect(labelStep(30)).toBe(5);
    expect(labelStep(14)).toBe(2);
  });
});

describe("lead filter of the contacts list", () => {
  it("accepts all leads or one of the panel periods", () => {
    expect(parseLeadFilter("all")).toBe("all");
    expect(parseLeadFilter("7d")).toBe("7d");
    expect(parseLeadFilter(["today"])).toBe("today");
    expect(parseLeadFilter("x")).toBeNull();
    expect(parseLeadFilter(undefined)).toBeNull();
  });
  it("lists who became a lead in the period, newest first, with the same window as the panel", () => {
    const leadAt = new Map([["old", "2026-11-18T10:05:00Z"], ["a", "2026-11-28T10:06:00Z"], ["b", "2026-11-27T09:00:00Z"], ["edge", "2026-11-22T02:59:00Z"]]);
    expect(leadIdsIn(leadAt, "7d", NOW)).toEqual({ ids: ["a", "b"], total: 2 });
    expect(leadIdsIn(leadAt, "today", NOW)).toEqual({ ids: ["a"], total: 1 });
    expect(leadIdsIn(leadAt, "all", NOW)).toEqual({ ids: ["a", "b", "edge", "old"], total: 4 });
    expect(leadIdsIn(leadAt, "all", NOW, 2)).toEqual({ ids: ["a", "b"], total: 4 });
  });
});

describe("24h window", () => {
  it("counts open windows and those closing soon, per platform", () => {
    const s = windowStats(
      [
        { platform: "instagram", last_inbound_at: "2026-11-28T14:00:00Z" },
        { platform: "instagram", last_inbound_at: "2026-11-27T20:00:00Z" }, // 19h ago: closes in 5h
        { platform: "whatsapp", last_inbound_at: "2026-11-27T14:00:00Z" }, // 25h ago: closed
        { platform: "instagram", last_inbound_at: null },
      ],
      NOW
    );
    expect(s).toEqual({ open: 2, closingSoon: 1, byPlatform: { instagram: 2 } });
  });
});

describe("act now: who is waiting and can still be reached", () => {
  const conv = (id: string, contact: string, last: string | null, channel = "ch1") => ({ id, contact_id: contact, channel_id: channel, platform: "instagram", last_inbound_at: last });
  const sess = (sessionId: string, contactId: string, since: string, channelId = "ch1") => ({ sessionId, contactId, channelId, since });

  it("puts open windows first, the one that closes soonest on top", () => {
    const r = prioritizeWaiting(
      [sess("s1", "a", "2026-11-26T16:00:00Z"), sess("s2", "b", "2026-11-28T12:00:00Z"), sess("s3", "c", "2026-11-28T10:00:00Z"), sess("s4", "d", "2026-11-27T17:00:00Z")],
      [conv("va", "a", "2026-11-26T16:00:00Z"), conv("vb", "b", "2026-11-28T12:00:00Z"), conv("vc", "c", "2026-11-27T18:00:00Z"), conv("vd", "d", "2026-11-27T20:30:00Z")],
      NOW
    );
    expect(r.reachable.map((x) => x.item.sessionId)).toEqual(["s3", "s4", "s2"]);
    expect(r.reachable.map((x) => x.closesAt)).toEqual(["2026-11-28T18:00:00.000Z", "2026-11-28T20:30:00.000Z", "2026-11-29T12:00:00.000Z"]);
    expect(r.reachable.map((x) => x.closingSoon)).toEqual([true, true, false]);
    expect(r.reachable[0].conversationId).toBe("vc");
    expect(r.closingSoon).toBe(2);
    expect(r.closed.map((x) => x.item.sessionId)).toEqual(["s1"]);
  });
  it("treats exactly 24h and a missing conversation as not reachable, most recent first", () => {
    const r = prioritizeWaiting(
      [sess("s1", "a", "2026-11-27T15:00:00Z"), sess("s2", "ghost", "2026-11-28T09:00:00Z"), sess("s3", "n", "2026-11-28T11:00:00Z")],
      [conv("va", "a", "2026-11-27T15:00:00Z"), conv("vn", "n", null)],
      NOW
    );
    expect(r.reachable).toEqual([]);
    expect(r.closed.map((x) => x.item.sessionId)).toEqual(["s3", "s2", "s1"]);
    expect(r.closed.map((x) => x.conversationId)).toEqual(["vn", null, "va"]);
  });
  it("uses the conversation of the session's channel, else the contact's most recent one", () => {
    const convs = [conv("ig", "a", "2026-11-28T14:00:00Z", "ch-ig"), conv("wa", "a", "2026-11-27T16:00:00Z", "ch-wa")];
    expect(prioritizeWaiting([sess("s1", "a", "2026-11-27T16:00:00Z", "ch-wa")], convs, NOW).reachable[0].conversationId).toBe("wa");
    expect(prioritizeWaiting([sess("s1", "a", "2026-11-27T16:00:00Z", "other")], convs, NOW).reachable[0].conversationId).toBe("ig");
  });
  it("keeps two sessions of the same contact as two rows", () => {
    const r = prioritizeWaiting([sess("s1", "a", "2026-11-28T12:00:00Z"), sess("s2", "a", "2026-11-28T13:00:00Z")], [conv("va", "a", "2026-11-28T13:00:00Z")], NOW);
    expect(r.reachable.map((x) => x.item.sessionId).sort()).toEqual(["s1", "s2"]);
  });
});

describe("time left in a window", () => {
  it("speaks in whole hours, and in minutes in the last hour", () => {
    expect(timeLeft("2026-11-28T18:00:00Z", NOW)).toEqual({ unit: "hours", value: 3 });
    expect(timeLeft("2026-11-28T18:59:00Z", NOW)).toEqual({ unit: "hours", value: 3 });
    expect(timeLeft("2026-11-28T15:40:00Z", NOW)).toEqual({ unit: "minutes", value: 40 });
    expect(timeLeft("2026-11-28T15:00:20Z", NOW)).toEqual({ unit: "minutes", value: 1 });
    expect(timeLeft("2026-11-28T14:00:00Z", NOW)).toEqual({ unit: "minutes", value: 0 });
  });
});

describe("latest leads", () => {
  it("lists the most recent leads with the flow they were in when they left the phone", () => {
    const leadAt = new Map([["a", "2026-11-28T10:06:00Z"], ["b", "2026-11-27T09:00:00Z"], ["c", "2026-11-20T09:00:00Z"]]);
    const sessions = [
      { contact_id: "a", flow_id: "f1", created_at: "2026-11-28T10:00:00Z" },
      { contact_id: "a", flow_id: "f2", created_at: "2026-11-28T11:00:00Z" }, // started after the phone was saved
      { contact_id: "b", flow_id: "f1", created_at: "2026-11-26T09:00:00Z" },
      { contact_id: "b", flow_id: "f3", created_at: "2026-11-27T08:00:00Z" },
    ];
    expect(latestLeads(leadAt, sessions, 2)).toEqual([
      { contactId: "a", at: "2026-11-28T10:06:00Z", flowId: "f1" },
      { contactId: "b", at: "2026-11-27T09:00:00Z", flowId: "f3" },
    ]);
    expect(latestLeads(leadAt, sessions, 8)[2]).toEqual({ contactId: "c", at: "2026-11-20T09:00:00Z", flowId: null });
  });
});

describe("comparison without a base", () => {
  it("is neutral when the previous period had nothing", () => {
    expect(deltaTone(delta(4, 0), 0)).toBe("none");
    expect(deltaTone(delta(0, 0), 0)).toBe("none");
    expect(deltaTone(delta(10, 5), 5)).toBe("up");
    expect(deltaTone(delta(3, 4), 4)).toBe("down");
    expect(deltaTone(delta(5, 5), 5)).toBe("flat");
  });
});

describe("flow stages", () => {
  const nodes = [
    { id: "t", type: "trigger" },
    { id: "m", type: "sendMessage" },
    { id: "n", type: "setCustomField", data: { fieldSlug: "nome_vaga" } },
    { id: "p", type: "action", data: { actionType: "setCustomField", fieldSlug: "telefone_vaga" } },
    { id: "r", type: "setCustomField", data: { fieldSlug: "telefone_vaga" } },
    { id: "orphan", type: "setCustomField", data: { fieldSlug: "cpf" } },
  ];
  const edges = [
    { source: "t", target: "m" },
    { source: "m", target: "n" },
    { source: "n", target: "p" },
    { source: "p", target: "r" },
  ];
  it("lists asked fields in the order people meet them, once each, ignoring unreachable nodes", () => {
    expect(orderedFieldSlugs(nodes, edges)).toEqual(["nome_vaga", "telefone_vaga"]);
  });
  it("copes with missing or malformed graphs", () => {
    expect(orderedFieldSlugs(null, null)).toEqual([]);
    expect(orderedFieldSlugs([{ id: "a", type: "sendMessage" }], [])).toEqual([]);
  });
});
