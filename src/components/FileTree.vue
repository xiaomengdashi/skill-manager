<script setup lang="ts">
import { ref } from "vue";
import type { FileNode } from "../types/skill";

const props = defineProps<{
  node: FileNode;
  activePath?: string | null;
  depth?: number;
}>();

const emit = defineEmits<{
  select: [path: string];
}>();

const open = ref(true);
const depth = props.depth ?? 0;

function onClick() {
  if (props.node.isDir) {
    open.value = !open.value;
  } else {
    emit("select", props.node.path);
  }
}
</script>

<template>
  <div class="file-node">
    <button
      class="file-row"
      :class="{
        active: !node.isDir && activePath === node.path,
        dir: node.isDir,
      }"
      :style="{ paddingLeft: `${10 + depth * 12}px` }"
      @click="onClick"
    >
      <span class="tree-caret" aria-hidden="true">
        <svg v-if="node.isDir" viewBox="0 0 12 12" focusable="false">
          <path :d="open ? 'M3 4.5 6 7.5 9 4.5' : 'M4.5 3 7.5 6 4.5 9'" />
        </svg>
      </span>
      <span
        class="node-icon"
        :class="node.isDir ? 'folder' : 'file'"
        aria-hidden="true"
      >
        <svg v-if="node.isDir" viewBox="0 0 20 20" focusable="false">
          <path d="M2.5 5.5c0-1 .8-1.8 1.8-1.8h4l1.7 1.9h6.2c1 0 1.8.8 1.8 1.8v7.1c0 1-.8 1.8-1.8 1.8H4.3c-1 0-1.8-.8-1.8-1.8V5.5Z" />
          <path class="folder-tab" d="M2.7 7.2h15" />
        </svg>
        <svg v-else viewBox="0 0 20 20" focusable="false">
          <path d="M5 2.8h6.2l3.8 3.8v10.6H5V2.8Z" />
          <path d="M11.2 2.8v3.8H15" />
          <path class="file-line" d="M7.5 10h5M7.5 12.8h5" />
        </svg>
      </span>
      <span class="fname">{{ node.name || "（根）" }}</span>
    </button>
    <template v-if="node.isDir && open">
      <FileTree
        v-for="child in node.children"
        :key="child.path"
        :node="child"
        :active-path="activePath"
        :depth="depth + 1"
        @select="(p) => emit('select', p)"
      />
    </template>
  </div>
</template>

<style scoped>
.file-row {
  width: 100%;
  border: none;
  background: transparent;
  text-align: left;
  padding: 4px 10px;
  display: flex;
  gap: 6px;
  align-items: center;
  font-size: 12px;
  color: var(--text-secondary);
  border-radius: 6px;
}

.file-row:hover {
  background: var(--bg-hover);
  color: var(--text);
}

.file-row.active {
  background: var(--accent-soft);
  color: var(--accent-text);
}

.tree-caret {
  width: 12px;
  height: 16px;
  flex: 0 0 12px;
  display: grid;
  place-items: center;
  color: var(--text-secondary);
}

.tree-caret svg {
  width: 11px;
  height: 11px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.node-icon {
  width: 17px;
  height: 17px;
  flex: 0 0 17px;
  display: grid;
  place-items: center;
}

.node-icon svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.35;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.node-icon.folder {
  color: #c78b24;
}

.node-icon.file {
  color: var(--text-muted);
}

.file-row.active .node-icon.file {
  color: var(--accent);
}

.folder-tab,
.file-line {
  stroke-width: 1.1;
}

.fname {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--mono);
}
</style>
