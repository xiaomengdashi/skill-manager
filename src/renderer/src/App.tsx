import { FileUp } from "lucide-react";
import { useEffect, useState } from "react";
import { Toasts, TooltipProvider } from "./components/ui";
import { Discover } from "./features/discover/Discover";
import { DialogHost } from "./features/library/dialogs";
import { Library } from "./features/library/Library";
import { PluginsPage } from "./features/plugins/PluginsPage";
import { SettingsPage } from "./features/settings/SettingsPage";
import { TrashPage } from "./features/trash/TrashPage";
import { addWorkspaceFlow, Sidebar } from "./Sidebar";
import { useStore, useT } from "./store";

export function App() {
  const t = useT();
  const ready = useStore((state) => state.ready);
  const lang = useStore((state) => state.lang);
  const route = useStore((state) => state.route);
  const init = useStore((state) => state.init);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.platform = window.api.platform;
    void init().catch((error) => useStore.getState().toast("error", String(error)));
  }, [init]);

  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  }, [lang]);

  // 菜单与快捷键推来的命令
  useEffect(
    () =>
      window.api.onCommand((command) => {
        const state = useStore.getState();
        const workspace = state.route.page === "project" ? state.route.workspace : undefined;
        if (command === "new-skill") state.openDialog({ type: "create", workspace });
        else if (command === "import-skill") state.openDialog({ type: "import", workspace });
        else if (command === "add-workspace") void addWorkspaceFlow();
        else if (command === "open-settings") state.go({ page: "settings" });
        else if (command === "refresh") void state.refresh();
        else if (command === "focus-search") {
          if (state.route.page !== "library" && state.route.page !== "project" && state.route.page !== "plugins") state.go({ page: "library" });
          setTimeout(() => window.dispatchEvent(new Event("asm:focus-search")), 30);
        }
      }),
    [],
  );

  // 把文件或文件夹拖进窗口，直接进入导入流程。窗口内部拖技能行（分类）不触发。
  useEffect(() => {
    let depth = 0;
    const hasFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes("Files");
    const enter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth += 1;
      setDragging(true);
    };
    const leave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const over = (event: DragEvent) => hasFiles(event) && event.preventDefault();
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setDragging(false);
      const file = event.dataTransfer?.files[0];
      if (!file) return;
      const source = window.api.pathForFile(file);
      const state = useStore.getState();
      state.openDialog({ type: "import", workspace: state.route.page === "project" ? state.route.workspace : undefined, source });
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, []);

  return (
    <TooltipProvider>
      <div className="app">
        <Sidebar />
        <main className="main">
          {!ready ? null : route.page === "library" ? (
            <Library />
          ) : route.page === "project" ? (
            <Library key={route.workspace} workspace={route.workspace} />
          ) : route.page === "discover" ? (
            <Discover tab={route.tab} />
          ) : route.page === "plugins" ? (
            <PluginsPage initialApp={route.app} />
          ) : route.tab === "trash" ? (
            <TrashPage />
          ) : (
            <SettingsPage tab={route.tab ?? "general"} />
          )}
        </main>
      </div>
      <DialogHost />
      <Toasts />
      {dragging && (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-card">
            <FileUp size={22} />
            <div>{t("import.dropTitle")}</div>
          </div>
        </div>
      )}
    </TooltipProvider>
  );
}
