<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { useSkillsStore } from "./stores/skills";
import SourceTree from "./components/SourceTree.vue";
import SkillList from "./components/SkillList.vue";
import SkillDetail from "./components/SkillDetail.vue";
import CreateSkillDialog from "./components/CreateSkillDialog.vue";
import SettingsView from "./views/SettingsView.vue";

const store = useSkillsStore();
const showCreate = ref(false);
const showSettings = ref(false);
let activeResizer: HTMLElement | null = null;

function onResizeStart(e: MouseEvent) {
  const target = e.target;
  if (!(target instanceof Element)) return;

  const resizer = target.closest(".resizer");
  if (!(resizer instanceof HTMLElement)) return;

  activeResizer = resizer;
  activeResizer.classList.add("active");
  document.body.style.userSelect = "none";
  e.preventDefault();
}

function onResizeMove(e: MouseEvent) {
  const resizer = activeResizer;
  if (!resizer) return;
  const rect = resizer.parentElement?.getBoundingClientRect();
  if (!rect) return;
  const workspace = resizer.parentElement as HTMLElement;
  const style = getComputedStyle(workspace);
  const gridCols = style.gridTemplateColumns
    .split(/\s+/)
    .map((s) => parseFloat(s))
    .filter((n) => Number.isFinite(n));
  const leftWidth = gridCols[0] || 220;
  const centerWidth = gridCols[2] || 320;
  const rightWidth = gridCols[4] || 640;
  const minCenter = 260;
  const minRight = 420;
  const cursorX = e.clientX - rect.left;

  let newLeft = leftWidth;
  let newCenter = centerWidth;
  let newRight = rightWidth;

  if (resizer.dataset.resize === "left") {
    const maxLeft = Math.min(
      360,
      rect.width - 10 - minCenter - rightWidth,
    );
    newLeft = Math.min(Math.max(cursorX - 2.5, 180), maxLeft);
    newCenter = leftWidth + centerWidth - newLeft;
  } else {
    const maxRight = Math.min(
      960,
      rect.width - 10 - leftWidth - minCenter,
    );
    newRight = Math.min(
      Math.max(rect.width - cursorX - 2.5, minRight),
      maxRight,
    );
    newCenter = centerWidth + rightWidth - newRight;
  }

  workspace.style.gridTemplateColumns = `${Math.round(newLeft)}px 5px ${Math.round(newCenter)}px 5px ${Math.round(newRight)}px`;
  resizer.classList.add("active");
}

function onResizeUp() {
  activeResizer?.classList.remove("active");
  activeResizer = null;
  document.body.style.userSelect = "";
}

function setupResizers() {
  document.addEventListener("mousedown", onResizeStart);
  document.addEventListener("mousemove", onResizeMove);
  document.addEventListener("mouseup", onResizeUp);
}

function teardownResizers() {
  document.removeEventListener("mousedown", onResizeStart);
  document.removeEventListener("mousemove", onResizeMove);
  document.removeEventListener("mouseup", onResizeUp);
  onResizeUp();
}

onMounted(async () => {
  setupResizers();
  await store.loadConfig();
  await store.loadWritableRoots();
  await store.scan();
});

onUnmounted(() => {
  teardownResizers();
});
</script>

<template>
  <div class="app-shell">
    <header class="topbar">
      <div class="brand">Skill Manager</div>
      <div class="topbar-status">
        {{ store.skills.length || "—" }} skills
        <template v-if="store.scannedAt"> · 本机索引</template>
      </div>
      <div class="spacer" />
      <div class="toolbar-group">
        <button class="btn btn-sm" :disabled="store.loading" @click="store.scan()">
          <span v-if="store.loading" class="spinner" />
          {{ store.loading ? "扫描中" : "重新扫描" }}
        </button>
        <button class="btn btn-sm theme-toggle" @click="store.cycleTheme()">
          <span class="theme-mark">{{ store.themeIcon }}</span>
          <span>{{ store.themeLabel }}</span>
        </button>
        <button class="btn btn-sm btn-primary" @click="showCreate = true">
          新建
        </button>
        <button class="btn btn-sm" @click="showSettings = true">设置</button>
      </div>
    </header>

    <div v-if="store.error" class="error-banner">{{ store.error }}</div>

    <main class="workspace">
      <aside class="sidebar panel">
        <div class="panel-header sidebar-header">
          <h2>来源</h2>
        </div>
        <div class="panel-body">
          <SourceTree />
        </div>
      </aside>

      <div class="resizer" data-resize="left" />

      <section class="browser panel">
        <div class="panel-header">
          <h2>Skills</h2>
          <span class="panel-count">{{ store.filteredSkills.length }}</span>
        </div>
        <SkillList />
      </section>

      <div class="resizer" data-resize="right" />

      <section class="inspector panel">
        <SkillDetail />
      </section>
    </main>

    <CreateSkillDialog v-if="showCreate" @close="showCreate = false" />
    <SettingsView v-if="showSettings" @close="showSettings = false" />
  </div>
</template>
