import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
  type McpUiHostContext,
} from "@modelcontextprotocol/ext-apps";
import type { ContextSnapshot, ThemeMode } from "../shared/types.js";

const app = new App({ name: "agy-context-pane", version: "0.1.0" }, {});

let hostTheme: "light" | "dark" = "light";
let hostVarCount = 0;
let themeMode: ThemeMode = "auto";

const bridgeStatusEl = document.getElementById("bridge-status");
const hostThemeEl = document.getElementById("host-theme");
const activeThemeEl = document.getElementById("active-theme");
const hostVarsCountEl = document.getElementById("host-vars-count");
const shellMessageEl = document.getElementById("shell-message");
const themeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>(".theme-btn"));

function applyEffectiveTheme(): void {
  const root = document.documentElement;
  if (themeMode === "auto") {
    root.removeAttribute("data-theme-override");
    applyDocumentTheme(hostTheme);
  } else {
    root.setAttribute("data-theme-override", themeMode);
    applyDocumentTheme(themeMode);
  }

  for (const btn of themeButtons) {
    btn.classList.toggle("active", btn.dataset.theme === themeMode);
  }

  if (hostThemeEl) hostThemeEl.textContent = hostTheme;
  if (activeThemeEl) {
    activeThemeEl.textContent = themeMode === "auto" ? `auto (${hostTheme})` : themeMode;
  }
  if (hostVarsCountEl) hostVarsCountEl.textContent = String(hostVarCount);
}

function handleHostContext(ctx: McpUiHostContext | undefined): void {
  if (!ctx) return;
  if (ctx.theme === "light" || ctx.theme === "dark") {
    hostTheme = ctx.theme;
  }
  if (ctx.styles?.variables) {
    applyHostStyleVariables(ctx.styles.variables);
    hostVarCount = Object.keys(ctx.styles.variables).length;
  }
  applyEffectiveTheme();
}

function renderSnapshot(snapshot: ContextSnapshot | undefined): void {
  if (!snapshot) return;
  if (snapshot.themeMode) {
    themeMode = snapshot.themeMode;
    applyEffectiveTheme();
  }
  if (shellMessageEl) {
    shellMessageEl.textContent =
      snapshot.warnings[0] ?? `Connected v${snapshot.version} (${snapshot.generatedAt})`;
  }
}

for (const btn of themeButtons) {
  btn.addEventListener("click", async () => {
    const mode = btn.dataset.theme as ThemeMode | undefined;
    if (!mode) return;
    themeMode = mode;
    applyEffectiveTheme();
    try {
      await app.callServerTool({
        name: "set_pane_preferences",
        arguments: { themeMode: mode },
      });
    } catch {
      // Ignore if running standalone without a live host bridge.
    }
  });
}

// Register handlers BEFORE connect() so no notification is missed.
app.ontoolresult = (result) => {
  renderSnapshot(result.structuredContent as ContextSnapshot | undefined);
};

app.onhostcontextchanged = (ctx) => {
  handleHostContext(ctx);
};

async function bootstrap(): Promise<void> {
  applyEffectiveTheme();
  try {
    await app.connect();
    if (bridgeStatusEl) bridgeStatusEl.textContent = "Connected";
    handleHostContext(app.getHostContext());
  } catch (err) {
    if (bridgeStatusEl) {
      bridgeStatusEl.textContent = `Standalone (${err instanceof Error ? err.message : "no host"})`;
    }
  }
}

void bootstrap();
