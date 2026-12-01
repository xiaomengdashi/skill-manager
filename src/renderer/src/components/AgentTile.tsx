import type { CSSProperties } from "react";

/** 各 Agent 的 logo（打包进应用）。文件名即 logo 的 id。 */
const logoFiles = import.meta.glob("../assets/agents/*.{svg,png}", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const LOGO_URL: Record<string, string> = Object.fromEntries(
  Object.entries(logoFiles).map(([path, url]) => [path.split("/").pop()!.replace(/\.\w+$/, ""), url]),
);

/** 来源 key → logo id。同一个 Agent 的多个目录（国内版、旧目录、镜像）共用一个 logo。 */
const LOGO_OF: Record<string, string> = {
  agents: "agents",
  ccswitch: "ccswitch",
  codex: "codex",
  claude: "claude",
  gemini: "gemini",
  antigravity: "antigravity",
  opencode: "opencode",
  cursor: "cursor",
  copilot: "copilot",
  windsurf: "windsurf",
  "windsurf-user": "windsurf",
  trae: "trae",
  "trae-cn": "trae",
  openclaw: "openclaw",
  clawdbot: "openclaw",
  roo: "roo",
  codebuddy: "codebuddy",
  workbuddy: "workbuddy",
  qoder: "qoder",
  "qoder-cn": "qoder",
  lingma: "qoder",
  pi: "pi",
  "grok-build": "grok",
  grok: "grok",
  "minimax-builtin": "minimax",
  minimax: "minimax",
  zcode: "zcode",
};

/** 没有 logo 的来源（自定义来源等）退回到两字母徽标。 */
const MARKS: Record<string, string> = {
  agents: "Ag",
  ccswitch: "Cs",
  codex: "Cx",
  claude: "Cl",
  gemini: "Ge",
  opencode: "Oc",
  cursor: "Cu",
  copilot: "Cp",
  windsurf: "Ws",
  "windsurf-user": "Ws",
  trae: "Tr",
  "trae-cn": "Tr",
  openclaw: "Oc",
  clawdbot: "Cb",
  roo: "Ro",
  codebuddy: "Cb",
  workbuddy: "Wb",
  qoder: "Qo",
  "qoder-cn": "Qo",
  lingma: "Li",
  antigravity: "An",
  pi: "Pi",
  "grok-build": "Gk",
  grok: "Gk",
  "minimax-builtin": "Mm",
  zcode: "Zc",
  minimax: "Mm",
};

/** 稳定的色相：已知来源按黄金角错开，保证相邻来源颜色差异明显；其余按名称散列。 */
const ORDER = Object.keys(MARKS);

function agentKey(key: string) {
  // 镜像来源 mirror:codex-builtin 归属到 codex 的 logo、色相与标识
  if (key.startsWith("mirror:")) return key.slice(7).split("-")[0];
  return key.replace(/^project-/, "").replace(/:.*$/, "");
}

function hueOf(key: string) {
  const base = agentKey(key);
  const index = ORDER.indexOf(base);
  if (index >= 0) return Math.round((index * 137.508 + 20) % 360);
  let hash = 0;
  for (const ch of base) hash = (hash * 31 + ch.charCodeAt(0)) % 360;
  return hash;
}

function markOf(key: string, label: string) {
  const known = MARKS[agentKey(key)];
  if (known) return known;
  const letters = label.replace(/[^\p{L}\p{N}]/gu, "");
  return (letters.slice(0, 2) || "?").replace(/^./, (ch) => ch.toUpperCase());
}

export function AgentTile({ rootKey, label, small }: { rootKey: string; label: string; small?: boolean }) {
  const logo = LOGO_URL[LOGO_OF[agentKey(rootKey)] ?? ""];
  const size = small ? "tile tile-sm" : "tile";
  if (logo) {
    return (
      <span className={`${size} tile-logo`} title={label} aria-hidden="true">
        <img src={logo} alt="" draggable={false} />
      </span>
    );
  }
  return (
    <span className={size} style={{ "--h": hueOf(rootKey) } as CSSProperties} aria-hidden="true">
      {markOf(rootKey, label)}
    </span>
  );
}
