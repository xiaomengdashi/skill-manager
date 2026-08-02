import { defineStore } from "pinia";
import { computed, ref } from "vue";
import { invoke } from "@tauri-apps/api/core";
import type {
  AppConfig,
  ConsolidationReport,
  FileNode,
  InstallKind,
  ScanResult,
  SkillContent,
  SkillEntry,
  SkillUpdateResult,
  SkillUpdateStatus,
  SourceTool,
  WritableRoot,
} from "../types/skill";

export const useSkillsStore = defineStore("skills", () => {
  const themeOptions: AppConfig["theme"][] = ["system", "light", "dark"];
  const themeMedia = window.matchMedia("(prefers-color-scheme: dark)");

  const skills = ref<SkillEntry[]>([]);
  const sources = ref<ScanResult["sources"]>([]);
  const scannedAt = ref<string>("");
  const loading = ref(false);
  const error = ref<string | null>(null);

  const selectedId = ref<string | null>(null);
  const search = ref("");
  const selectedSource = ref<SourceTool | "all">("all");
  const selectedKinds = ref<Set<InstallKind>>(
    new Set(["user_dir", "symlink", "plugin_cache", "builtin", "system"]),
  );

  const content = ref<SkillContent | null>(null);
  const contentLoading = ref(false);
  const fileTree = ref<FileNode | null>(null);
  const activeFilePath = ref<string | null>(null);
  const activeFileText = ref<string>("");
  const updateStatus = ref<SkillUpdateStatus | null>(null);
  const updateStatusLoading = ref(false);
  const updateLoading = ref(false);
  const updateResult = ref<SkillUpdateResult | null>(null);

  const config = ref<AppConfig>({
    theme: "system",
    showReadonly: true,
    dedupeView: false,
    hideSources: [],
  });

  const writableRoots = ref<WritableRoot[]>([]);

  const themeLabel = computed(() => {
    if (config.value.theme === "light") return "浅色";
    if (config.value.theme === "dark") return "深色";
    return "系统";
  });

  const themeIcon = computed(() => {
    if (config.value.theme === "light") return "L";
    if (config.value.theme === "dark") return "D";
    return "A";
  });

  const selectedSkill = computed(
    () => skills.value.find((s) => s.id === selectedId.value) ?? null,
  );

  const sourceCounts = computed(() => {
    const map = new Map<SourceTool, number>();
    for (const s of filteredAll.value) {
      map.set(s.source, (map.get(s.source) ?? 0) + 1);
    }
    return map;
  });

  /** skills after config filters (readonly / hide sources) but before UI source/kind/search */
  const baseSkills = computed(() => {
    let list = skills.value;
    if (!config.value.showReadonly) {
      list = list.filter((s) => s.writable);
    }
    if (config.value.hideSources.length) {
      const hide = new Set(config.value.hideSources);
      list = list.filter((s) => !hide.has(s.source));
    }
    if (config.value.dedupeView) {
      const seen = new Set<string>();
      list = list.filter((s) => {
        const key = s.realPath || s.path;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    return list;
  });

  const filteredAll = computed(() => baseSkills.value);

  const filteredSkills = computed(() => {
    let list = baseSkills.value;
    if (selectedSource.value !== "all") {
      list = list.filter((s) => s.source === selectedSource.value);
    }
    if (selectedKinds.value.size < 5) {
      list = list.filter((s) => selectedKinds.value.has(s.installKind));
    }
    const q = search.value.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q) ||
          s.path.toLowerCase().includes(q),
      );
    }
    return list;
  });

  const sameEntitySkills = computed(() => {
    const cur = selectedSkill.value;
    if (!cur) return [] as SkillEntry[];
    const key = cur.realPath || cur.path;
    return skills.value.filter(
      (s) => s.id !== cur.id && (s.realPath === key || s.path === key || s.realPath === cur.path),
    );
  });

  async function loadConfig() {
    try {
      config.value = await invoke<AppConfig>("get_config");
      applyTheme(config.value.theme);
    } catch {
      // defaults
    }
  }

  async function saveConfig() {
    await invoke("save_config", { config: config.value });
    applyTheme(config.value.theme);
  }

  async function setTheme(theme: AppConfig["theme"]) {
    config.value.theme = theme;
    await saveConfig();
  }

  async function cycleTheme() {
    const index = themeOptions.indexOf(config.value.theme);
    const next = themeOptions[(index + 1) % themeOptions.length];
    await setTheme(next);
  }

  function applyTheme(theme: AppConfig["theme"]) {
    const root = document.documentElement;
    root.classList.remove("theme-light", "theme-dark");
    if (theme === "light") root.classList.add("theme-light");
    if (theme === "dark") root.classList.add("theme-dark");
  }

  themeMedia.addEventListener("change", () => {
    if (config.value.theme === "system") applyTheme("system");
  });

  async function scan() {
    loading.value = true;
    error.value = null;
    try {
      const result = await invoke<ScanResult>("scan_skills");
      skills.value = result.skills;
      sources.value = result.sources;
      scannedAt.value = result.scannedAt;
      if (selectedId.value && !skills.value.some((s) => s.id === selectedId.value)) {
        selectedId.value = null;
        content.value = null;
        fileTree.value = null;
      }
    } catch (e) {
      error.value = String(e);
    } finally {
      loading.value = false;
    }
  }

  async function loadWritableRoots() {
    try {
      writableRoots.value = await invoke<WritableRoot[]>("list_writable_roots");
    } catch {
      writableRoots.value = [];
    }
  }

  async function consolidateDuplicateSkills() {
    const report = await invoke<ConsolidationReport>("consolidate_duplicate_skills");
    await scan();
    return report;
  }

  async function selectSkill(id: string | null) {
    selectedId.value = id;
    content.value = null;
    fileTree.value = null;
    updateStatus.value = null;
    updateResult.value = null;
    activeFilePath.value = null;
    activeFileText.value = "";
    if (!id) return;
    const skill = skills.value.find((s) => s.id === id);
    if (!skill) return;
    contentLoading.value = true;
    try {
      content.value = await invoke<SkillContent>("get_skill_content", {
        path: skill.path,
      });
      fileTree.value = await invoke<FileNode>("list_skill_files", {
        path: skill.path,
      });
      activeFilePath.value = skill.skillMdPath;
      activeFileText.value = content.value.raw;
      await refreshUpdateStatus(skill.path);
    } catch (e) {
      error.value = String(e);
    } finally {
      contentLoading.value = false;
    }
  }

  async function openFile(filePath: string) {
    activeFilePath.value = filePath;
    try {
      if (filePath.endsWith("SKILL.md") || filePath.endsWith("skill.md")) {
        if (content.value && content.value.skillMdPath === filePath) {
          activeFileText.value = content.value.raw;
          return;
        }
      }
      activeFileText.value = await invoke<string>("read_skill_file", {
        path: filePath,
      });
    } catch (e) {
      activeFileText.value = `// 无法读取: ${e}`;
    }
  }

  function toggleKind(kind: InstallKind) {
    const next = new Set(selectedKinds.value);
    if (next.has(kind)) next.delete(kind);
    else next.add(kind);
    selectedKinds.value = next;
  }

  async function createSkill(payload: {
    root: string;
    name: string;
    description: string;
    body?: string;
  }) {
    const entry = await invoke<SkillEntry>("create_skill", { req: payload });
    await scan();
    await selectSkill(entry.id);
    return entry;
  }

  async function updateSkill(payload: {
    path: string;
    name: string;
    description: string;
    body: string;
    frontmatterExtra?: Record<string, unknown>;
  }) {
    await invoke("update_skill", { req: payload });
    await scan();
    const again = skills.value.find((s) => s.path === payload.path);
    if (again) await selectSkill(again.id);
  }

  async function deleteSkill(path: string) {
    await invoke("delete_skill", { path });
    selectedId.value = null;
    content.value = null;
    fileTree.value = null;
    await scan();
  }

  async function createSymlink(payload: {
    linkRoot: string;
    linkName: string;
    targetPath: string;
  }) {
    const entry = await invoke<SkillEntry>("create_symlink_skill", {
      req: payload,
    });
    await scan();
    await selectSkill(entry.id);
    return entry;
  }

  async function refreshUpdateStatus(path: string) {
    updateStatusLoading.value = true;
    updateResult.value = null;
    try {
      updateStatus.value = await invoke<SkillUpdateStatus>("get_skill_update_status", {
        path,
      });
    } catch (e) {
      updateStatus.value = {
        path,
        repoPath: null,
        branch: null,
        hasRemote: false,
        dirty: false,
        canUpdate: false,
        reason: String(e),
      };
    } finally {
      updateStatusLoading.value = false;
    }
  }

  async function updateSkillFromRemote(path: string) {
    updateLoading.value = true;
    updateResult.value = null;
    const currentId = selectedId.value;
    try {
      updateResult.value = await invoke<SkillUpdateResult>("update_skill_from_remote", {
        path,
      });
      await scan();
      if (currentId && skills.value.some((s) => s.id === currentId)) {
        await selectSkill(currentId);
      } else {
        const currentPath = skills.value.find((s) => s.path === path);
        if (currentPath) await selectSkill(currentPath.id);
      }
      return updateResult.value;
    } finally {
      updateLoading.value = false;
    }
  }

  async function openInOs(path: string) {
    await invoke("open_in_os", { path });
  }

  return {
    skills,
    sources,
    scannedAt,
    loading,
    error,
    selectedId,
    search,
    selectedSource,
    selectedKinds,
    content,
    contentLoading,
    fileTree,
    activeFilePath,
    activeFileText,
    updateStatus,
    updateStatusLoading,
    updateLoading,
    updateResult,
    config,
    writableRoots,
    themeLabel,
    themeIcon,
    selectedSkill,
    sourceCounts,
    filteredSkills,
    filteredAll,
    sameEntitySkills,
    loadConfig,
    saveConfig,
    setTheme,
    cycleTheme,
    scan,
    loadWritableRoots,
    consolidateDuplicateSkills,
    selectSkill,
    openFile,
    toggleKind,
    createSkill,
    updateSkill,
    deleteSkill,
    createSymlink,
    refreshUpdateStatus,
    updateSkillFromRemote,
    openInOs,
  };
});
