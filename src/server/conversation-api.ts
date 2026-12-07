export interface ConversationApiMeta {
  id: string;
  title: string | null;
  summary: string | null;
  parentConversationId: string | null;
  projectId: string | null;
  runState: string | null;
  pinned: boolean;
  starred: boolean;
  archived: boolean;
}

export type ConversationAnnotationPatch = Partial<
  Pick<ConversationApiMeta, "pinned" | "starred" | "archived">
>;

interface ConversationApiOptions {
  lsAddress?: string;
  csrfToken?: string;
  fetchImpl?: typeof fetch;
  cacheTtlMs?: number;
  timeoutMs?: number;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function readText(value: unknown): string | null {
  return typeof value === "string" ? value.trim() || null : null;
}

function parseConversation(value: unknown): ConversationApiMeta | null {
  const conversation = asRecord(value);
  const id = readText(conversation?.id) ?? readText(conversation?.conversationId);
  if (!id) return null;
  const state = asRecord(conversation?.state);
  const metadata = asRecord(conversation?.metadata);
  const annotations = asRecord(conversation?.annotations);
  return {
    id,
    title: readText(annotations?.title),
    summary: readText(state?.summary),
    parentConversationId: readText(metadata?.parentConversationId),
    projectId: readText(metadata?.projectId),
    runState: typeof state?.runState === "string" ? state.runState || null : null,
    pinned: annotations?.pinned === true,
    starred: annotations?.starred === true,
    archived: annotations?.archived === true,
  };
}

export class ConversationApiClient {
  private readonly lsAddress: string | undefined;
  private readonly csrfToken: string | undefined;
  private readonly fetchImpl: typeof fetch;
  private readonly cacheTtlMs: number;
  private readonly timeoutMs: number;
  private cache?: { expiresAt: number; conversations: Map<string, ConversationApiMeta> };
  private pendingList?: Promise<Map<string, ConversationApiMeta> | null>;

  constructor(options: ConversationApiOptions = {}) {
    this.lsAddress = options.lsAddress ?? process.env.ANTIGRAVITY_LS_ADDRESS;
    this.csrfToken = options.csrfToken ?? process.env.ANTIGRAVITY_CSRF_TOKEN;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.cacheTtlMs = options.cacheTtlMs ?? 5000;
    this.timeoutMs = options.timeoutMs ?? 1500;
  }

  isConfigured(): boolean {
    return Boolean(this.lsAddress && this.csrfToken);
  }

  async listConversations(forceRefresh = false): Promise<Map<string, ConversationApiMeta> | null> {
    if (!forceRefresh) {
      if (this.pendingList) return this.pendingList;
      if (this.cache && this.cache.expiresAt > Date.now()) return this.cache.conversations;
    }

    const pending = this.fetchConversationList();
    this.pendingList = pending;
    const conversations = await pending;
    if (this.pendingList === pending) {
      this.pendingList = undefined;
      this.cache = conversations
        ? { conversations, expiresAt: Date.now() + this.cacheTtlMs }
        : undefined;
    }
    return conversations;
  }

  async getConversation(conversationId: string): Promise<ConversationApiMeta | null> {
    const body = await this.readJson("GetConversation", { conversationId });
    return parseConversation(body?.conversation ?? body);
  }

  async renameConversation(conversationId: string, title: string): Promise<boolean> {
    return this.updateConversation(conversationId, { title });
  }

  async updateAnnotations(
    conversationId: string,
    annotations: ConversationAnnotationPatch,
  ): Promise<boolean> {
    const patch: ConversationAnnotationPatch = {};
    for (const key of ["pinned", "starred", "archived"] as const) {
      const value = annotations[key];
      if (typeof value === "boolean") patch[key] = value;
    }
    if (Object.keys(patch).length === 0) return false;
    return this.updateConversation(conversationId, patch);
  }

  private async updateConversation(
    conversationId: string,
    annotations: ConversationAnnotationPatch & { title?: string },
  ): Promise<boolean> {
    const response = await this.post("UpdateConversation", { conversationId, annotations });
    if (!response) return false;
    this.cache = undefined;
    // A list requested before the update must not repopulate the cache.
    this.pendingList = undefined;
    return true;
  }

  private async fetchConversationList(): Promise<Map<string, ConversationApiMeta> | null> {
    const body = await this.readJson("ListConversations", {
      pageSize: 100,
      includeArchived: true,
    });
    if (!body) return null;
    // Protobuf JSON may omit an empty repeated field.
    const { conversations = [] } = body;
    if (!Array.isArray(conversations)) return null;
    const list = new Map<string, ConversationApiMeta>();
    for (const item of conversations) {
      const meta = parseConversation(item);
      if (meta) list.set(meta.id, meta);
    }
    return list;
  }

  private async readJson(
    method: "ListConversations" | "GetConversation",
    body: object,
  ): Promise<Record<string, unknown> | undefined> {
    try {
      const response = await this.post(method, body);
      return response ? asRecord(await response.json()) : undefined;
    } catch {
      return undefined;
    }
  }

  private async post(
    method: "ListConversations" | "GetConversation" | "UpdateConversation",
    body: object,
  ): Promise<Response | null> {
    if (!this.lsAddress || !this.csrfToken) return null;
    try {
      const response = await this.fetchImpl(
        `http://${this.lsAddress}/product.v1.ConversationService/${method}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Connect-Protocol-Version": "1",
            "x-antigravity-csrf-token": this.csrfToken,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(this.timeoutMs),
          redirect: "error",
        },
      );
      return response.ok ? response : null;
    } catch {
      return null;
    }
  }
}
