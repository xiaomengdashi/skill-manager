<script setup lang="ts">
import { computed, ref } from "vue";
import MarkdownIt from "markdown-it";
import { useSkillsStore } from "../stores/skills";
import { KIND_LABELS, SOURCE_LABELS } from "../types/skill";
import FileTree from "./FileTree.vue";
import SkillEditor from "./SkillEditor.vue";
import ConfirmDialog from "./ConfirmDialog.vue";
import CreateSymlinkDialog from "./CreateSymlinkDialog.vue";

const store = useSkillsStore();
const md = new MarkdownIt({ html: false, linkify: true, breaks: false });

const viewMode = ref<"preview" | "raw">("preview");
const showEdit = ref(false);
const showDelete = ref(false);
const showLink = ref(false);
const actionError = ref<string | null>(null);
const busy = ref(false);

const skill = computed(() => store.selectedSkill);
const rendered = computed(() => {
  const text = store.activeFileText || "";
  if (viewMode.value === "raw") return "";
  if (store.content && store.activeFilePath === store.content.skillMdPath) {
    return md.render(store.content.body || store.content.raw);
  }
  if (store.activeFilePath?.endsWith(".md")) {
    return md.render(text);
  }
  return "";
});

const isMarkdown = computed(
  () =>
    !!store.activeFilePath?.endsWith(".md") ||
    !!store.activeFilePath?.endsWith(".markdown"),
);

const updateText = computed(() => {
  if (store.updateStatusLoading) return "检查更新中...";
  const status = store.updateStatus;
  if (!status) return "未检查更新";
  if (status.canUpdate) {
    return status.branch ? `Git: ${status.branch}` : "Git: 可更新";
  }
  return status.reason || "不可更新";
});

const deleteMessage = computed(() => {
  const s = skill.value;
  if (!s) return "";
  if (s.isSymlink) {
    return `将仅解除符号链接，不会删除目标文件。\n\n链接: ${s.path}\n目标: ${s.symlinkTarget || s.realPath || "（未知）"}`;
  }
  return `将永久删除此 skill（目录或文件）。\n\n路径: ${s.path}\n\n此操作不可撤销。`;
});

async function onSave(payload: {
  name: string;
  description: string;
  body: string;
}) {
  if (!skill.value) return;
  busy.value = true;
  actionError.value = null;
  try {
    await store.updateSkill({
      path: skill.value.path,
      name: payload.name,
      description: payload.description,
      body: payload.body,
      frontmatterExtra: store.content?.frontmatter,
    });
    showEdit.value = false;
  } catch (e) {
    actionError.value = String(e);
  } finally {
    busy.value = false;
  }
}

async function onDelete() {
  if (!skill.value) return;
  busy.value = true;
  actionError.value = null;
  try {
    await store.deleteSkill(skill.value.path);
    showDelete.value = false;
  } catch (e) {
    actionError.value = String(e);
  } finally {
    busy.value = false;
  }
}

async function onRefreshUpdateStatus() {
  if (!skill.value) return;
  actionError.value = null;
  try {
    await store.refreshUpdateStatus(skill.value.path);
  } catch (e) {
    actionError.value = String(e);
  }
}

async function onUpdateFromRemote() {
  if (!skill.value) return;
  busy.value = true;
  actionError.value = null;
  try {
    await store.updateSkillFromRemote(skill.value.path);
  } catch (e) {
    actionError.value = String(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="detail">
    <div v-if="!skill" class="empty empty-detail">
      <div class="empty-icon">⌘</div>
      <div>选择一个 skill 查看内容</div>
    </div>

    <template v-else>
        <div class="detail-header">
          <div class="titles">
            <div class="title-row">
              <h2 class="skill-name">{{ skill.name }}</h2>
            <span class="badge" :class="skill.installKind">
              {{ KIND_LABELS[skill.installKind] }}
            </span>
            <span v-if="!skill.writable" class="badge">只读</span>
          </div>
          <div class="sub">
            {{ SOURCE_LABELS[skill.source] }} · {{ skill.rootLabel }}
          </div>
          <div class="path mono">{{ skill.path }}</div>
          <div class="update-status" :class="{ ok: store.updateStatus?.canUpdate }">
            {{ updateText }}
          </div>
          <div v-if="store.updateResult" class="update-status ok">
            更新完成{{ store.updateResult.branch ? ` · ${store.updateResult.branch}` : "" }}
          </div>
          <div v-if="skill.isSymlink" class="path mono symlink">
            → {{ skill.symlinkTarget || skill.realPath }}
          </div>
          </div>
          <div class="actions">
          <button class="btn btn-sm" @click="store.openInOs(skill.path)">
            打开
          </button>
          <button
            class="btn btn-sm"
            :disabled="store.updateStatusLoading"
            @click="onRefreshUpdateStatus"
          >
            {{ store.updateStatusLoading ? "检查中" : "检查更新" }}
          </button>
          <button
            class="btn btn-sm"
            :disabled="busy || store.updateLoading || !store.updateStatus?.canUpdate"
            :title="store.updateStatus?.canUpdate ? '' : store.updateStatus?.reason || '不可更新'"
            @click="onUpdateFromRemote"
          >
            {{ store.updateLoading ? "更新中" : "更新" }}
          </button>
          <button
            class="btn btn-sm"
            :disabled="!skill.writable || skill.isSymlink"
            :title="
              !skill.writable
                ? '只读来源不可编辑'
                : skill.isSymlink
                  ? '符号链接请编辑目标实体，或仅解除链接'
                  : ''
            "
            @click="showEdit = true"
          >
            编辑
          </button>
          <button class="btn btn-sm" @click="showLink = true">建链接</button>
          <button
            class="btn btn-sm btn-danger"
            :disabled="!skill.writable"
            :title="skill.writable ? '' : '只读来源不可删除'"
            @click="showDelete = true"
          >
            {{ skill.isSymlink ? "解除" : "删除" }}
          </button>
        </div>
      </div>

      <div v-if="actionError" class="error-banner">{{ actionError }}</div>

      <div v-if="store.sameEntitySkills.length" class="dup-hint">
        <span>同一实体还出现在</span>
        <button
          v-for="s in store.sameEntitySkills.slice(0, 6)"
          :key="s.id"
          class="btn btn-ghost btn-sm"
          @click="store.selectSkill(s.id)"
        >
          {{ SOURCE_LABELS[s.source] }}/{{ s.name }}
        </button>
      </div>

      <div class="detail-body">
        <aside class="files">
          <div class="section-title">文件</div>
          <div v-if="store.contentLoading" class="empty">加载中…</div>
          <FileTree
            v-else-if="store.fileTree"
            :node="store.fileTree"
            :active-path="store.activeFilePath"
            @select="store.openFile"
          />
        </aside>

        <section class="content">
          <div class="content-toolbar">
            <span class="mono file-label">
              {{ store.activeFilePath?.split("/").pop() || "—" }}
            </span>
            <div class="spacer" />
            <div class="mode-switch">
              <button
                v-if="isMarkdown"
                class="chip"
                :class="{ active: viewMode === 'preview' }"
                title="将 Markdown 渲染成标题、列表、代码块等格式"
                @click="viewMode = 'preview'"
              >
                渲染预览
              </button>
              <button
                class="chip"
                :class="{ active: viewMode === 'raw' || !isMarkdown }"
                title="查看文件的原始文本内容"
                @click="viewMode = 'raw'"
              >
                原文
              </button>
            </div>
          </div>
          <div class="content-scroll">
            <div
              v-if="isMarkdown && viewMode === 'preview'"
              class="markdown-body"
              v-html="rendered"
            />
            <pre v-else class="raw-view">{{ store.activeFileText }}</pre>
          </div>
        </section>
      </div>
    </template>

    <SkillEditor
      v-if="showEdit && store.content && skill"
      :name="store.content.name"
      :description="store.content.description"
      :body="store.content.body"
      title="编辑 Skill"
      @cancel="showEdit = false"
      @save="onSave"
    />

    <ConfirmDialog
      v-if="showDelete && skill"
      :title="skill.isSymlink ? '解除符号链接' : '删除 Skill'"
      :message="deleteMessage"
      :confirm-label="skill.isSymlink ? '仅解除链接' : '确认删除'"
      danger
      @cancel="showDelete = false"
      @confirm="onDelete"
    />

    <CreateSymlinkDialog
      v-if="showLink && skill"
      :default-target="skill.realPath || skill.path"
      :default-name="skill.name"
      @close="showLink = false"
    />
  </div>
</template>

<style scoped>
.detail {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  min-width: 0;
}

.empty-detail {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
}

.empty-icon {
  width: 58px;
  height: 58px;
  border-radius: 18px;
  background: var(--bg-muted);
  display: grid;
  place-items: center;
  font-size: 26px;
  color: var(--text-muted);
}

.detail-header {
  padding: 18px 24px 16px;
  border-bottom: 1px solid var(--border);
  display: block;
  background: color-mix(in srgb, var(--bg-solid) 92%, transparent);
}

.skill-name {
  margin: 0;
  font-size: 24px;
  line-height: 1.16;
  font-weight: 720;
  letter-spacing: -0.01em;
}

.title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.sub {
  margin-top: 8px;
  font-size: 12px;
  color: var(--text-secondary);
}

.path {
  margin-top: 7px;
  font-size: 11.5px;
  color: var(--text-muted);
  word-break: break-all;
  line-height: 1.4;
}

.update-status {
  margin-top: 7px;
  font-size: 12px;
  color: var(--text-muted);
  line-height: 1.4;
}

.update-status.ok {
  color: var(--success);
}

.symlink { color: var(--symlink); }
.mono { font-family: var(--mono); }

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  justify-content: flex-start;
  max-width: none;
  margin-top: 15px;
}

.dup-hint {
  padding: 8px 18px;
  font-size: 12px;
  color: var(--text-secondary);
  background: var(--bg-muted);
  border-bottom: 1px solid var(--border);
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}

.detail-body {
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: grid;
  grid-template-columns: 176px minmax(0, 1fr);
}

.files {
  border-right: 1px solid var(--border);
  overflow: auto;
  background: rgba(120, 120, 128, 0.055);
  padding: 8px 6px 16px;
}

.section-title {
  padding: 10px 10px 7px;
  font-size: 10.5px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--text-muted);
  font-weight: 750;
}

.content {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  background: var(--bg-solid);
}

.content-toolbar {
  min-height: 46px;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 20px;
  border-bottom: 1px solid var(--border);
  background: color-mix(in srgb, var(--bg-solid) 94%, transparent);
}

.file-label {
  font-size: 11.5px;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mode-switch {
  display: flex;
  flex: 0 0 auto;
  gap: 4px;
  background: var(--bg-muted);
  border-radius: 999px;
  padding: 2px;
}

.mode-switch .chip {
  background: transparent;
  min-height: 22px;
}

.mode-switch .chip.active {
  background: var(--bg-solid);
  box-shadow: 0 1px 1px rgba(0, 0, 0, 0.05);
}

.content-scroll {
  flex: 1;
  min-width: 0;
  overflow: auto;
  padding: 24px clamp(28px, 5vw, 72px) 48px;
}
</style>
