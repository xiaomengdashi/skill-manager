export type PluginApp =
  | "claude"
  | "codex"
  | "cursor"
  | "grokbuild"
  | "mcode"
  | "openclaw"
  | "pi"
  | "agy"
  | "zcode"
  | "trae"
  | "qoder";

export const PLUGIN_APPS: PluginApp[] = [
  "claude",
  "codex",
  "cursor",
  "grokbuild",
  "mcode",
  "openclaw",
  "pi",
  "agy",
  "zcode",
  "trae",
  "qoder",
];

export interface PluginAppFeatures {
  marketplaces: boolean;
  refresh: boolean;
  update: boolean;
  confirmInstall: boolean;
  restartNote: "session" | "gateway";
}

export const PLUGIN_APP_FEATURES: Record<PluginApp, PluginAppFeatures> = {
  claude: { marketplaces: true, refresh: true, update: true, confirmInstall: false, restartNote: "session" },
  codex: { marketplaces: true, refresh: true, update: true, confirmInstall: false, restartNote: "session" },
  cursor: { marketplaces: true, refresh: false, update: false, confirmInstall: false, restartNote: "session" },
  grokbuild: { marketplaces: true, refresh: true, update: true, confirmInstall: true, restartNote: "session" },
  mcode: { marketplaces: false, refresh: false, update: false, confirmInstall: false, restartNote: "session" },
  openclaw: { marketplaces: false, refresh: true, update: true, confirmInstall: true, restartNote: "gateway" },
  pi: { marketplaces: false, refresh: true, update: true, confirmInstall: true, restartNote: "session" },
  agy: { marketplaces: false, refresh: true, update: true, confirmInstall: false, restartNote: "session" },
  zcode: { marketplaces: true, refresh: false, update: false, confirmInstall: false, restartNote: "session" },
  trae: { marketplaces: false, refresh: false, update: false, confirmInstall: false, restartNote: "session" },
  qoder: { marketplaces: true, refresh: false, update: false, confirmInstall: false, restartNote: "session" },
};

export const PLUGIN_CLI_NOT_INSTALLED = "PLUGIN_CLI_NOT_INSTALLED";
export const PLUGIN_NEEDS_TERMINAL_CONFIRM = "PLUGIN_NEEDS_TERMINAL_CONFIRM";
export const PLUGIN_UPDATE_NEEDS_REINSTALL = "PLUGIN_UPDATE_NEEDS_REINSTALL";
export const PLUGIN_AUTH_REQUIRED = "PLUGIN_AUTH_REQUIRED";
export const PLUGIN_IN_USE = "PLUGIN_IN_USE";

export const PLUGIN_CLI_NAME: Record<PluginApp, string> = {
  claude: "claude",
  codex: "codex",
  cursor: "cursor",
  grokbuild: "grok",
  mcode: "mcode",
  openclaw: "openclaw",
  pi: "pi",
  agy: "agy",
  zcode: "zcode",
  trae: "trae",
  qoder: "qoder",
};

export const PLUGIN_LOGIN_COMMAND: Partial<Record<PluginApp, string>> = {
  mcode: "mcode login",
};

export interface PluginEntry {
  id: string;
  name: string;
  marketplace: string;
  displayName?: string | null;
  version?: string | null;
  latestVersion?: string | null;
  updateAvailable?: boolean;
  description?: string | null;
  category?: string | null;
  installed: boolean;
  enabled: boolean;
  builtin?: boolean;
  scope?: string | null;
  projectPath?: string | null;
  manageable: boolean;
  removable: boolean;
  installable: boolean;
  installedId?: string | null;
  catalogId?: string | null;
  installPath?: string | null;
  icon?: string | null;
  updatedAt?: string | null;
}

export interface PluginMarketplace {
  name: string;
  source?: string | null;
  location?: string | null;
  removable: boolean;
}

export interface PluginActionOutcome {
  changed: boolean;
  message?: string | null;
  needsConfiguration?: boolean;
}
