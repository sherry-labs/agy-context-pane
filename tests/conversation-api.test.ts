import { afterEach, describe, expect, it, vi } from "vitest";
import { ConversationApiClient } from "../src/server/conversation-api.js";

const ADDRESS = "127.0.0.1:12345";
const CSRF = "mock-csrf-token";
const BASE = `http://${ADDRESS}/product.v1.ConversationService`;

function setup() {
  const fetchImpl = vi.fn<typeof fetch>();
  const client = new ConversationApiClient({ lsAddress: ADDRESS, csrfToken: CSRF, fetchImpl });
  return { client, fetchImpl };
}

function conversationList(title: string): Response {
  return Response.json({ conversations: [{ id: "session", annotations: { title } }] });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("ConversationApiClient", () => {
  it("posts ListConversations with Connect headers and parses conversation metadata", async () => {
    const { client, fetchImpl } = setup();
    fetchImpl.mockResolvedValue(
      Response.json({
        conversations: [
          {
            id: "session",
            annotations: { title: "  Real title  ", pinned: true, starred: true, archived: true },
            state: { summary: "  Summary  ", runState: "RUNNING" },
            metadata: { parentConversationId: " parent ", projectId: " project " },
          },
          {
            conversationId: "untitled",
            annotations: { title: " ", pinned: "true", starred: 1, archived: false },
            state: { summary: 1 },
          },
          { annotations: { title: "No ID" } },
        ],
      }),
    );
    expect(client.isConfigured()).toBe(true);
    expect(await client.listConversations()).toEqual(
      new Map([
        [
          "session",
          {
            id: "session",
            title: "Real title",
            summary: "Summary",
            parentConversationId: "parent",
            projectId: "project",
            runState: "RUNNING",
            pinned: true,
            starred: true,
            archived: true,
          },
        ],
        [
          "untitled",
          {
            id: "untitled",
            title: null,
            summary: null,
            parentConversationId: null,
            projectId: null,
            runState: null,
            pinned: false,
            starred: false,
            archived: false,
          },
        ],
      ]),
    );
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(`${BASE}/ListConversations`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Connect-Protocol-Version": "1",
        "x-antigravity-csrf-token": CSRF,
      },
      body: JSON.stringify({ pageSize: 100, includeArchived: true }),
      redirect: "error",
      signal: expect.any(AbortSignal),
    });
  });

  it("uses the environment by default and retrieves one conversation", async () => {
    vi.stubEnv("ANTIGRAVITY_LS_ADDRESS", ADDRESS);
    vi.stubEnv("ANTIGRAVITY_CSRF_TOKEN", CSRF);
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        conversation: {
          id: "session",
          annotations: { pinned: true, starred: true, archived: true },
          state: { summary: " Latest summary " },
        },
      }),
    );
    const client = new ConversationApiClient({ fetchImpl });
    expect(await client.getConversation("session")).toMatchObject({
      id: "session",
      title: null,
      summary: "Latest summary",
      pinned: true,
      starred: true,
      archived: true,
    });
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(
      `${BASE}/GetConversation`,
      expect.objectContaining({ method: "POST", body: '{"conversationId":"session"}' }),
    );
  });

  it("shares an in-flight list, serves cached results until TTL, and bypasses on force refresh", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(conversationList("First"))
      .mockResolvedValueOnce(conversationList("Forced"))
      .mockResolvedValueOnce(conversationList("Expired"));
    const client = new ConversationApiClient({
      lsAddress: ADDRESS,
      csrfToken: CSRF,
      fetchImpl,
      cacheTtlMs: 100,
    });
    const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
    const first = client.listConversations();
    const shared = client.listConversations();
    expect((await first)?.get("session")?.title).toBe("First");
    expect(await shared).toBe(await first);
    clock.mockReturnValue(1099);
    expect(await client.listConversations()).toBe(await first);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect((await client.listConversations(true))?.get("session")?.title).toBe("Forced");
    clock.mockReturnValue(1199);
    expect((await client.listConversations())?.get("session")?.title).toBe("Expired");
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("updates conversation annotations and invalidates the previous list", async () => {
    const { client, fetchImpl } = setup();
    fetchImpl
      .mockResolvedValueOnce(conversationList("Before"))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(conversationList("After"));
    expect((await client.listConversations())?.get("session")?.title).toBe("Before");
    expect(await client.renameConversation("session", "After")).toBe(true);
    expect(fetchImpl).toHaveBeenNthCalledWith(
      2,
      `${BASE}/UpdateConversation`,
      expect.objectContaining({
        method: "POST",
        body: '{"conversationId":"session","annotations":{"title":"After"}}',
      }),
    );
    expect((await client.listConversations())?.get("session")?.title).toBe("After");
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it.each(["pinned", "starred", "archived"] as const)(
    "sends a partial %s patch, including false, and invalidates the cached list",
    async (key) => {
      const { client, fetchImpl } = setup();
      const listWithFlag = (value: boolean) =>
        Response.json({ conversations: [{ id: "session", annotations: { [key]: value } }] });
      fetchImpl
        .mockResolvedValueOnce(listWithFlag(true))
        .mockResolvedValueOnce(new Response(null, { status: 200 }))
        .mockResolvedValueOnce(listWithFlag(false));
      expect((await client.listConversations())?.get("session")?.[key]).toBe(true);
      expect(await client.updateAnnotations("session", { pinned: undefined, [key]: false })).toBe(
        true,
      );
      expect(fetchImpl).toHaveBeenNthCalledWith(
        2,
        `${BASE}/UpdateConversation`,
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ conversationId: "session", annotations: { [key]: false } }),
        }),
      );
      expect((await client.listConversations())?.get("session")?.[key]).toBe(false);
      expect(fetchImpl).toHaveBeenCalledTimes(3);
    },
  );

  it("skips empty patches and preserves the cached list on failed updates", async () => {
    const { client, fetchImpl } = setup();
    fetchImpl
      .mockResolvedValueOnce(conversationList("Cached"))
      .mockResolvedValueOnce(new Response(null, { status: 403 }));
    const cached = await client.listConversations();
    expect(await client.updateAnnotations("session", { archived: undefined })).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(await client.updateAnnotations("session", { archived: true })).toBe(false);
    expect(await client.listConversations()).toBe(cached);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("does not restore the stale list when a request started before an annotation update finishes late", async () => {
    const { client, fetchImpl } = setup();
    let finishList: (response: Response) => void = () => {};
    const staleList = new Promise<Response>((resolve) => {
      finishList = resolve;
    });
    fetchImpl
      .mockReturnValueOnce(staleList)
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(conversationList("After"));
    const pending = client.listConversations();
    expect(await client.updateAnnotations("session", { pinned: true })).toBe(true);
    expect((await client.listConversations())?.get("session")?.title).toBe("After");
    finishList(conversationList("Before"));
    await pending;
    expect((await client.listConversations())?.get("session")?.title).toBe("After");
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it.each(["HTTP 500", "network rejection"])(
    "returns graceful fallbacks on %s",
    async (failure) => {
      const { client, fetchImpl } = setup();
      if (failure === "HTTP 500") fetchImpl.mockResolvedValue(new Response(null, { status: 500 }));
      else fetchImpl.mockRejectedValue(new Error("Socket unavailable"));
      expect(await client.listConversations()).toBeNull();
      expect(await client.getConversation("session")).toBeNull();
      expect(await client.renameConversation("session", "Title")).toBe(false);
      expect(await client.updateAnnotations("session", { pinned: true })).toBe(false);
    },
  );

  it("returns null on malformed JSON and accepts an omitted empty conversations field", async () => {
    const { client, fetchImpl } = setup();
    fetchImpl
      .mockResolvedValueOnce(new Response("broken"))
      .mockResolvedValueOnce(Response.json({}));
    expect(await client.listConversations()).toBeNull();
    expect(await client.listConversations()).toEqual(new Map());
  });

  it("uses the configured timeout and handles a timed-out request", async () => {
    const controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      });
    });
    const client = new ConversationApiClient({
      lsAddress: ADDRESS,
      csrfToken: CSRF,
      fetchImpl,
      timeoutMs: 8,
    });
    const list = client.listConversations();
    controller.abort(new DOMException("Timed out", "TimeoutError"));
    expect(await list).toBeNull();
    expect(timeout).toHaveBeenCalledExactlyOnceWith(8);
  });

  it("does not issue requests without both environment variables", async () => {
    vi.stubEnv("ANTIGRAVITY_LS_ADDRESS", ADDRESS);
    vi.stubEnv("ANTIGRAVITY_CSRF_TOKEN", undefined);
    const fetchImpl = vi.fn<typeof fetch>();
    const client = new ConversationApiClient({ fetchImpl });
    expect(client.isConfigured()).toBe(false);
    expect(await client.listConversations()).toBeNull();
    expect(await client.getConversation("session")).toBeNull();
    expect(await client.renameConversation("session", "Title")).toBe(false);
    expect(await client.updateAnnotations("session", { pinned: true })).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
