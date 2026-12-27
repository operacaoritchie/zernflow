import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "@/test/fake-db";
import { validateFlow } from "@/lib/flow-validate";
import { executeFlow, expectsMessage, resumeSession } from "./engine";
import { optionPayload } from "./message-block";
import { simulateFlow } from "./simulator";

type Row = Record<string, unknown>;

const { generateText, zernio } = vi.hoisted(() => ({
  generateText: vi.fn(),
  zernio: {
    messages: { sendInboxMessage: vi.fn(), getInboxConversationMessages: vi.fn(), sendTypingIndicator: vi.fn() },
    comments: { sendPrivateReplyToComment: vi.fn() },
  },
}));
vi.mock("ai", () => ({ generateText, createGateway: () => (model: string) => model }));
vi.mock("@/lib/zernio-client", () => ({ createZernioClient: () => zernio }));
vi.mock("@/lib/webhook-dispatcher", () => ({ dispatchWebhookEvent: vi.fn(async () => {}) }));

const say = (id: string, text: string) => ({ id, type: "sendMessage", data: { messages: [{ text }] }, position: { x: 0, y: 0 } });
const start = { id: "t", type: "trigger", data: { triggerType: "keyword", keywords: [{ value: "oi" }] }, position: { x: 0, y: 0 } };
const edge = (source: string, target: string, sourceHandle?: string) => ({ id: `${source}-${target}`, source, target, sourceHandle });

const sentTexts = () => zernio.messages.sendInboxMessage.mock.calls.map(([call]) => call.body.message);

function world(flows: Row[], contact: Row = {}) {
  const tables: Record<string, Row[]> = {
    flows: flows.map((f) => ({ status: "published", workspace_id: "w", name: "Flow", ...f })),
    flow_sessions: [],
    flow_versions: [],
    workspaces: [{ id: "w", late_api_key_encrypted: "k", ai_api_key: "g" }],
    workspace_members: [{ workspace_id: "w", user_id: "owner", created_at: "2026-01-01" }],
    channels: [{ id: "ch", platform: "instagram", late_account_id: "acc" }],
    conversations: [{ id: "cv", late_conversation_id: "lcv", platform: "instagram", last_inbound_at: null }],
    conversation_notes: [],
    contacts: [{ id: "c", is_subscribed: true, contact_tags: [], contact_custom_fields: [], ...contact }],
    bot_fields: [],
    custom_field_definitions: [{ id: "cf", workspace_id: "w", slug: "fone", type: "phone" }],
    contact_custom_fields: [],
    tags: [],
    contact_tags: [],
    analytics_events: [],
    scheduled_jobs: [],
    messages: [],
  };
  const db = fakeDb(tables);
  const context = (over: Row = {}) => ({
    triggerId: "t", flowId: "f1", channelId: "ch", contactId: "c", conversationId: "cv", workspaceId: "w",
    incomingMessage: { text: "oi" }, ...over,
  });
  return {
    tables,
    db: db as never,
    tap: (nodeId: string, handle: string, text: string) =>
      executeFlow(db as never, context({ incomingMessage: { text } }) as never, { nodeId, handle }),
    run: (over: Row = {}) => executeFlow(db as never, context(over) as never),
    reply: (session: Row, text: string) =>
      resumeSession(db as never, session as never, context({ flowId: session.flow_id, incomingMessage: { text } }) as never),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  zernio.messages.sendInboxMessage.mockResolvedValue({ data: { data: { messageId: "m" } } });
  zernio.messages.getInboxConversationMessages.mockResolvedValue({ data: { messages: [] } });
  zernio.comments.sendPrivateReplyToComment.mockResolvedValue({});
  generateText.mockResolvedValue({ text: "resposta da IA" });
});

describe("condition built in the editor", () => {
  const nodes = (rule: Row) => [
    start,
    { id: "c", type: "condition", data: { conditions: [rule], logic: "and" }, position: { x: 0, y: 0 } },
    say("y", "SIM"),
    say("n", "NAO"),
  ];
  // The editor names the outputs "yes" and "no".
  const edges = [edge("t", "c"), edge("c", "y", "yes"), edge("c", "n", "no")];
  const contact = {
    contact_tags: [{ tags: { name: "VIP" } }],
    contact_custom_fields: [{ value: "Recife", custom_field_definitions: { slug: "cidade" } }],
    last_interaction_at: new Date(Date.now() - 5 * 3600_000).toISOString(),
  };

  it.each<[string, Row, string]>([
    ["platform, any case", { field: "platform", operator: "equals", value: "Instagram" }, "SIM"],
    ["platform that differs", { field: "platform", operator: "equals", value: "whatsapp" }, "NAO"],
    ["subscription", { field: "is_subscribed", operator: "equals", value: "true" }, "SIM"],
    ["a tag the contact has", { field: "tag", operator: "equals", value: "vip" }, "SIM"],
    ["a tag the contact lacks", { field: "tag", operator: "equals", value: "outra" }, "NAO"],
    ["not having a tag", { field: "tag", operator: "not_equals", value: "outra" }, "SIM"],
    ["any tag at all", { field: "tag", operator: "exists", value: "" }, "SIM"],
    ["a custom field", { field: "custom_field", key: "cidade", operator: "equals", value: "Recife" }, "SIM"],
    ["a custom field with no value", { field: "custom_field", key: "bairro", operator: "exists", value: "" }, "NAO"],
    ["a variable", { field: "variable", key: "message", operator: "contains", value: "oi" }, "SIM"],
    ["hours since the last interaction, over", { field: "last_interaction", operator: "gt", value: "4" }, "SIM"],
    ["hours since the last interaction, under", { field: "last_interaction", operator: "gt", value: "6" }, "NAO"],
    ["the older tag: form", { field: "tag:VIP", operator: "equals", value: "true" }, "SIM"],
    ["the older variable: form", { field: "variable:message", operator: "equals", value: "oi" }, "SIM"],
    ["the older plain slug form", { field: "cidade", operator: "equals", value: "Recife" }, "SIM"],
  ])("%s", async (_name, rule, expected) => {
    await world([{ id: "f1", nodes: nodes(rule), edges }], contact).run();
    expect(sentTexts()).toEqual([expected]);
  });

  it("still follows true and false, the names flows made outside the editor use", async () => {
    const rule = { field: "platform", operator: "equals", value: "instagram" };
    await world([{ id: "f1", nodes: nodes(rule), edges: [edge("t", "c"), edge("c", "y", "true"), edge("c", "n", "false")] }]).run();
    expect(sentTexts()).toEqual(["SIM"]);
  });

  it("the test panel takes the same path as the engine", () => {
    const sim = simulateFlow(nodes({ field: "tag", operator: "equals", value: "outra" }) as never, edges as never, {
      incomingMessage: "oi",
      mockContact: { tags: ["VIP"] },
    });
    expect(sim.steps.filter((s) => s.result.type === "message").map((s) => s.nodeId)).toEqual(["n"]);
  });

  it("validates with the editor's outputs, and asks for the field or variable name", () => {
    const check = (rule: Row) => validateFlow(nodes(rule), edges).errors.map((e) => e.code);
    expect(check({ field: "tag", operator: "equals", value: "vip" })).toEqual([]);
    expect(check({ field: "custom_field", operator: "exists", value: "" })).toEqual(["condition_no_key"]);
    expect(check({ field: "variable", operator: "exists", value: "" })).toEqual(["condition_no_key"]);
  });
});

describe("A/B split built in the editor", () => {
  it("follows the output of the chosen path", async () => {
    const split = {
      id: "s", type: "action", position: { x: 0, y: 0 },
      data: { actionType: "abSplit", paths: [{ name: "A", weight: 0 }, { name: "B", weight: 100 }] },
    };
    const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
    await world([{
      id: "f1", nodes: [start, split, say("a", "A"), say("b", "B")],
      edges: [edge("t", "s"), edge("s", "a", "split-0"), edge("s", "b", "split-1")],
    }]).run();
    random.mockRestore();
    expect(sentTexts()).toEqual(["B"]);
  });
});

describe("AI response", () => {
  const flow = (data: Row = {}) => ({
    id: "f1",
    nodes: [start, { id: "ai", type: "aiResponse", data: { model: "m", systemPrompt: "s", ...data } }],
    edges: [edge("t", "ai")],
  });
  const asked = () => generateText.mock.calls[0][0].messages;

  it("reads the conversation from Zernio, oldest first, with who said what", async () => {
    zernio.messages.getInboxConversationMessages.mockResolvedValue({
      data: {
        messages: [
          { message: "Quanto custa?", direction: "incoming", createdAt: "2026-12-27T10:02:00Z" },
          { message: "Oi! Como posso ajudar?", direction: "outgoing", createdAt: "2026-12-27T10:01:00Z" },
          { message: "oi", direction: "incoming", createdAt: "2026-12-27T10:00:00Z" },
        ],
      },
    });
    await world([flow({ contextMessages: 3 })]).run({ incomingMessage: { text: "Quanto custa?" } });
    expect(asked()).toEqual([
      { role: "user", content: "oi" },
      { role: "assistant", content: "Oi! Como posso ajudar?" },
      { role: "user", content: "Quanto custa?" },
    ]);
    expect(zernio.messages.getInboxConversationMessages).toHaveBeenCalledWith({
      path: { conversationId: "lcv" },
      query: { accountId: "acc", limit: 3, sortOrder: "desc" },
    });
  });

  it("adds the message that started the run when Zernio does not list it yet", async () => {
    zernio.messages.getInboxConversationMessages.mockResolvedValue({
      data: { messages: [{ message: "Oi!", direction: "outgoing", createdAt: "2026-12-27T10:00:00Z" }] },
    });
    await world([flow()]).run({ incomingMessage: { text: "Quanto custa?" } });
    expect(asked()).toEqual([
      { role: "assistant", content: "Oi!" },
      { role: "user", content: "Quanto custa?" },
    ]);
  });

  it("does not repeat the message when the contact has already sent another one", async () => {
    zernio.messages.getInboxConversationMessages.mockResolvedValue({
      data: {
        messages: [
          { message: "E onde fica?", direction: "incoming", createdAt: "2026-12-27T10:01:00Z" },
          { message: "Quanto custa?", direction: "incoming", createdAt: "2026-12-27T10:00:00Z" },
        ],
      },
    });
    await world([flow()]).run({ incomingMessage: { text: "Quanto custa?" } });
    expect(asked().map((m: Row) => m.content)).toEqual(["Quanto custa?", "E onde fica?"]);
  });

  it("still answers the last message when Zernio cannot be read", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    zernio.messages.getInboxConversationMessages.mockRejectedValue(new Error("down"));
    await world([flow()]).run({ incomingMessage: { text: "Quanto custa?" } });
    log.mockRestore();
    expect(asked()).toEqual([{ role: "user", content: "Quanto custa?" }]);
    expect(sentTexts()).toEqual(["resposta da IA"]);
  });
});

describe("go to flow", () => {
  const goTo = (flowId: string, returnAfter: boolean) => ({ id: "g", type: "goToFlow", data: { flowId, returnAfter } });
  const caller = (returnAfter: boolean, target = "f2") => ({
    id: "f1", nodes: [start, goTo(target, returnAfter), say("after", "voltei: {{message}}")], edges: [edge("t", "g"), edge("g", "after")],
  });

  it("comes back when the other flow ends", async () => {
    const w = world([caller(true), { id: "f2", nodes: [start, say("m", "dentro")], edges: [edge("t", "m")] }]);
    await w.run();
    expect(sentTexts()).toEqual(["dentro", "voltei: oi"]);
    expect(w.tables.flow_sessions.map((s) => s.status)).toEqual(["completed", "completed"]);
  });

  it("does not come back when the option is off", async () => {
    await world([caller(false), { id: "f2", nodes: [start, say("m", "dentro")], edges: [edge("t", "m")] }]).run();
    expect(sentTexts()).toEqual(["dentro"]);
  });

  it("waits for a reply inside the other flow before coming back", async () => {
    const w = world([caller(true), {
      id: "f2", nodes: [start, { id: "w", type: "smartDelay", data: {} }, say("m", "ok")], edges: [edge("t", "w"), edge("w", "m")],
    }]);
    await w.run();
    expect(sentTexts()).toEqual([]);
    await w.reply(w.tables.flow_sessions.find((s) => s.flow_id === "f2")!, "Ana");
    expect(sentTexts()).toEqual(["ok", "voltei: Ana"]);
  });

  it("carries on when the other flow cannot start", async () => {
    await world([caller(true, "gone")]).run();
    expect(sentTexts()).toEqual(["voltei: oi"]);
  });

  it("two flows that call each other stop instead of running forever", async () => {
    const back = { id: "f2", nodes: [start, goTo("f1", true)], edges: [edge("t", "g")] };
    const w = world([{ id: "f1", nodes: [start, goTo("f2", true)], edges: [edge("t", "g")] }, back]);
    await w.run();
    expect(w.tables.flow_sessions.length).toBeLessThanOrEqual(11);
  });
});

describe("human takeover", () => {
  const flow = (message: string) => ({
    id: "f1", name: "Vendas", nodes: [start, { id: "h", type: "humanTakeover", data: { message } }], edges: [edge("t", "h")],
  });

  it("leaves the note for the team and sends nothing to the contact", async () => {
    const w = world([flow("Quer falar de {{message}}")]);
    w.tables.flow_versions.push({ flow_id: "f1", version: 1, published_by: "ana" }, { flow_id: "f1", version: 2, published_by: "bia" });
    await w.run();
    expect(w.tables.conversation_notes).toEqual([
      expect.objectContaining({ conversation_id: "cv", workspace_id: "w", user_id: "bia", content: "[Vendas] Quer falar de oi" }),
    ]);
    expect(sentTexts()).toEqual([]);
    expect(w.tables.conversations[0].is_automation_paused).toBe(true);
  });

  it("signs with a workspace member when nobody is on record as the publisher", async () => {
    const w = world([flow("nota")]);
    await w.run();
    expect(w.tables.conversation_notes[0]).toMatchObject({ user_id: "owner" });
  });

  it("writes no empty note", async () => {
    const w = world([flow("  ")]);
    await w.run();
    expect(w.tables.conversation_notes).toEqual([]);
  });
});

describe("private reply", () => {
  const node = { id: "p", type: "privateReply", data: { text: "oi", imageUrl: "https://x/i.png" }, position: { x: 0, y: 0 } };

  it("does not record an image that Zernio's private reply cannot carry", async () => {
    const w = world([{ id: "f1", nodes: [start, node], edges: [edge("t", "p")] }]);
    await w.run({ variables: { comment_id: "k", post_id: "p" } });
    expect(w.tables.messages).toEqual([expect.objectContaining({ text: "oi", status: "sent", attachments: null })]);
  });

  it("warns whoever builds the flow", () => {
    const trigger = { ...start, data: { triggerType: "comment_keyword", keywords: [{ value: "oi" }] } };
    expect(validateFlow([trigger, node], [edge("t", "p")]).warnings.map((x) => x.code)).toContain("private_reply_image");
  });
});

describe("message block with several contents", () => {
  const block = (messages: Row[], id = "b") => ({ id, type: "sendMessage", data: { messages }, position: { x: 0, y: 0 } });
  const waits: number[] = [];
  let timer: { mockRestore: () => void };
  beforeEach(() => {
    waits.length = 0;
    timer = vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms: number) => {
      waits.push(ms);
      fn();
      return 0;
    }) as never);
    return () => timer.mockRestore();
  });
  const waiting = (w: ReturnType<typeof world>) => w.tables.flow_sessions.filter((s) => s.waiting_for_input);

  it("sends each content in order, typing during the wait between them", async () => {
    await world([{
      id: "f1", nodes: [start, block([{ text: "um" }, { kind: "delay", seconds: 4 }, { text: "" }, { text: "dois" }]), say("n", "depois")],
      edges: [edge("t", "b"), edge("b", "n")],
    }]).run();
    expect(sentTexts()).toEqual(["um", "dois", "depois"]);
    expect(waits).toContain(4000);
    expect(zernio.messages.sendTypingIndicator).toHaveBeenCalledWith({ path: { conversationId: "lcv" }, body: { accountId: "acc" } });
  });

  it("never waits longer than the longest pause allowed inside a block", async () => {
    await world([{ id: "f1", nodes: [start, block([{ text: "um" }, { kind: "delay", seconds: 9999 }, { text: "dois" }])], edges: [edge("t", "b")] }]).run();
    expect(Math.max(...waits)).toBeLessThanOrEqual(15000);
  });

  it("greets by first name, but not by a user name", async () => {
    const flow = { id: "f1", nodes: [start, block([{ text: "Olá {{first_name}}!" }])], edges: [edge("t", "b")] };
    await world([flow], { display_name: "Ana Paula Souza" }).run();
    await world([flow], { display_name: "rosana.amaral1" }).run();
    expect(sentTexts()).toEqual(["Olá Ana!", "Olá !"]);
  });

  describe("question", () => {
    const question = { kind: "question", text: "Seu WhatsApp?", fieldSlug: "fone", tagName: "lead", retryText: "Manda com DDD", maxRetries: 1, timeout: 2, timeoutUnit: "hours" };
    const flow = {
      id: "f1", nodes: [start, block([{ text: "Oi" }, question]), say("ok", "Salvo {{fone}}"), say("late", "Ainda aí?")],
      edges: [edge("t", "b"), edge("b", "ok"), edge("b", "late", "timeout")],
    };

    it("asks and waits: the next step does not run yet", async () => {
      const w = world([flow]);
      await w.run();
      expect(sentTexts()).toEqual(["Oi", "Seu WhatsApp?"]);
      expect(waiting(w)).toHaveLength(1);
      expect(w.tables.scheduled_jobs).toEqual([expect.objectContaining({ type: "smart_delay_timeout" })]);
    });

    it("saves the answer, tags the contact and goes on", async () => {
      const w = world([flow]);
      await w.run();
      await w.reply(waiting(w)[0], "85 99999-9999");
      expect(w.tables.contact_custom_fields).toEqual([expect.objectContaining({ value: "85999999999" })]);
      expect(w.tables.tags).toEqual([expect.objectContaining({ name: "lead" })]);
      expect(sentTexts().at(-1)).toBe("Salvo 85999999999");
    });

    it("asks again when the answer is not valid, then gives up through its own output", async () => {
      const w = world([flow]);
      await w.run();
      await w.reply(waiting(w)[0], "depois eu mando");
      expect(sentTexts().at(-1)).toBe("Manda com DDD");
      expect(waiting(w)).toHaveLength(1);
      await w.reply(waiting(w)[0], "não quero");
      expect(sentTexts().at(-1)).toBe("Ainda aí?");
      expect(w.tables.contact_custom_fields).toEqual([]);
    });

    it("follows its own output when nobody answers", async () => {
      const w = world([flow]);
      await w.run();
      await resumeSession(w.db, waiting(w)[0] as never, { flowId: "f1", channelId: "ch", contactId: "c", conversationId: "cv", workspaceId: "w", incomingMessage: {} } as never, { handle: "timeout" });
      expect(sentTexts().at(-1)).toBe("Ainda aí?");
    });
  });

  describe("buttons", () => {
    const menu = block([{ text: "Quer?", buttons: [{ id: "s", title: "Quero", type: "postback" }, { id: "n", title: "Agora não", type: "postback" }] }]);
    const nodes = [start, menu, say("yes", "Oba {{message}}"), say("no", "Tudo bem"), say("next", "segue")];
    const flow = { id: "f1", nodes, edges: [edge("t", "b"), edge("b", "yes", "opt-s"), edge("b", "no", "opt-n")] };

    it("each one carries where it leads", async () => {
      await world([flow]).run();
      expect(zernio.messages.sendInboxMessage.mock.calls[0][0].body.buttons.map((b: Row) => b.payload)).toEqual([
        optionPayload("f1", "b", "opt-s"), optionPayload("f1", "b", "opt-n"),
      ]);
    });

    it("a tap follows its own output", async () => {
      const w = world([flow]);
      await w.run();
      expect(await w.tap("b", "opt-s", "Quero")).toBe(true);
      expect(sentTexts()).toEqual(["Quer?", "Oba Quero"]);
      expect(waiting(w)).toHaveLength(0);
    });

    it("typing the title counts as a tap, and other messages are left for other flows", async () => {
      const w = world([flow]);
      await w.run();
      const session = waiting(w)[0] as never;
      expect(await expectsMessage(w.db, session, { text: "bom dia" })).toBe(false);
      expect(await expectsMessage(w.db, session, { text: "agora não" })).toBe(true);
      await w.reply(waiting(w)[0], "agora não");
      expect(sentTexts().at(-1)).toBe("Tudo bem");
    });

    it("with a next step too, goes on at once and still answers a later tap", async () => {
      const w = world([{ ...flow, edges: [...flow.edges, edge("b", "next")] }]);
      await w.run();
      expect(sentTexts()).toEqual(["Quer?", "segue"]);
      await w.tap("b", "opt-n", "Agora não");
      expect(sentTexts().at(-1)).toBe("Tudo bem");
    });

    it("a tap from another workspace, or on a flow turned off, does nothing", async () => {
      expect(await world([{ ...flow, workspace_id: "other" }]).tap("b", "opt-s", "Quero")).toBe(false);
      expect(await world([{ ...flow, status: "draft" }]).tap("b", "opt-s", "Quero")).toBe(false);
      expect(sentTexts()).toEqual([]);
    });
  });

  it("sends a PDF as a file, and as a link where Instagram does not take files", async () => {
    const flow = { id: "f1", nodes: [start, block([{ text: "Guia", mediaUrl: "https://x/g.pdf", mediaType: "file" }])], edges: [edge("t", "b")] };
    await world([flow]).run();
    const w = world([flow]);
    w.tables.channels[0].platform = "whatsapp";
    await w.run();
    const [ig, wa] = zernio.messages.sendInboxMessage.mock.calls.map(([c]) => c.body);
    expect(ig).toMatchObject({ message: "Guia\nhttps://x/g.pdf" });
    expect(ig).not.toHaveProperty("attachmentUrl");
    expect(wa).toMatchObject({ message: "Guia", attachmentUrl: "https://x/g.pdf", attachmentType: "file" });
  });

  describe("first message after a comment", () => {
    const flow = {
      id: "f1", edges: [edge("t", "b"), edge("b", "ok", "opt-s")],
      nodes: [start, block([{ text: "Oi!" }, { kind: "delay", seconds: 3 }, { text: "Quer?", buttons: [{ id: "s", title: "Quero", type: "postback" }] }]), say("ok", "Oba")],
    };
    const comment = () => ({ variables: { comment_id: "k", post_id: "p" } });
    const reply = { message: "Oi!\n\nQuer?", buttons: [{ type: "postback", title: "Quero", payload: optionPayload("f1", "b", "opt-s") }] };

    it("goes as the single private reply Instagram allows, whole and with its button", async () => {
      const w = world([flow]);
      w.tables.conversations[0].late_conversation_id = null;
      await w.run(comment());
      expect(zernio.comments.sendPrivateReplyToComment).toHaveBeenCalledTimes(1);
      expect(zernio.comments.sendPrivateReplyToComment.mock.calls[0][0].body).toMatchObject(reply);
    });

    it("also reaches who talked to us more than 24 hours ago", async () => {
      const w = world([flow]);
      w.tables.conversations[0].last_inbound_at = "2026-01-01T00:00:00Z";
      await w.run(comment());
      expect(zernio.messages.sendInboxMessage).not.toHaveBeenCalled();
      expect(zernio.comments.sendPrivateReplyToComment.mock.calls[0][0].body).toMatchObject(reply);
    });

    it("does not try a second private reply for the same comment", async () => {
      const w = world([{ id: "f1", nodes: [start, say("a", "um"), say("b2", "dois")], edges: [edge("t", "a"), edge("a", "b2")] }]);
      w.tables.conversations[0].last_inbound_at = "2026-01-01T00:00:00Z";
      await w.run(comment());
      expect(zernio.comments.sendPrivateReplyToComment).toHaveBeenCalledTimes(1);
      expect(w.tables.analytics_events.map((e) => e.event_type)).toContain("message_blocked_window");
    });
  });

  it("the test panel stops at the question and shows the buttons", () => {
    const sim = simulateFlow(
      [start, block([{ text: "Oi", buttons: [{ title: "Quero", type: "postback" }] }, { kind: "question", text: "Nome?" }]), say("n", "x")] as never,
      [edge("t", "b"), edge("b", "n")] as never,
      { incomingMessage: "oi" }
    );
    expect(sim.steps.at(-1)).toMatchObject({ nodeId: "b", result: { texts: ["Oi", "Nome?"], buttons: [{ title: "Quero" }] } });
  });

  it("validation knows the outputs and points out what would go wrong", () => {
    const check = (messages: Row[], handle?: string) =>
      validateFlow([start, block(messages), say("n", "x")], [edge("t", "b"), edge("b", "n", handle)]);
    const codes = (r: ReturnType<typeof validateFlow>) => [...r.errors, ...r.warnings].map((i) => i.code);
    const q = { kind: "question", text: "Nome?" };
    expect(codes(check([{ text: "a", buttons: [{ id: "s", title: "Q", type: "postback" }] }], "opt-s"))).toEqual([]);
    expect(codes(check([q], "timeout"))).toEqual([]);
    expect(codes(check([{ text: "a" }], "timeout"))).toContain("invalid_handle");
    expect(codes(check([q, { text: "depois" }]))).toContain("question_not_last");
    expect(codes(check([{ text: "a" }, { kind: "delay", seconds: 60 }]))).toContain("content_delay_invalid");
    expect(codes(check([{ mediaUrl: "https://x/i.png" }]))).toEqual([]);
  });
});
