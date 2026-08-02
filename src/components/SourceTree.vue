<script setup lang="ts">
import { computed } from "vue";
import { useSkillsStore } from "../stores/skills";
import { SOURCE_LABELS, SOURCE_ORDER, type SourceTool } from "../types/skill";

const store = useSkillsStore();

const items = computed(() => {
  const counts = store.sourceCounts;
  const total = store.filteredAll.length;
  const rows: { key: SourceTool | "all"; label: string; count: number }[] = [
    { key: "all", label: "全部 Skills", count: total },
  ];
  for (const src of SOURCE_ORDER) {
    rows.push({ key: src, label: SOURCE_LABELS[src], count: counts.get(src) ?? 0 });
  }
  return rows;
});

function select(key: SourceTool | "all") {
  store.selectedSource = key;
}
</script>

<template>
  <div class="source-tree">
    <button
      v-for="item in items"
      :key="item.key"
      class="source-item"
      :class="{
        active: store.selectedSource === item.key,
        empty: item.key !== 'all' && item.count === 0,
      }"
      @click="select(item.key)"
    >
      <span class="source-dot" :class="String(item.key)" />
      <span class="label">{{ item.label }}</span>
      <span class="count">{{ item.count }}</span>
    </button>
  </div>
</template>

<style scoped>
.source-tree {
  padding: 12px 10px 18px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.source-item {
  display: grid;
  grid-template-columns: 10px 1fr auto;
  align-items: center;
  gap: 9px;
  border: none;
  background: transparent;
  text-align: left;
  padding: 8px 9px;
  border-radius: 9px;
  color: var(--text-secondary);
  font-size: 13px;
  min-height: 34px;
}

.source-item:hover {
  background: var(--bg-hover);
  color: var(--text);
}

.source-item.active {
  background: var(--bg-active);
  color: var(--text);
  font-weight: 650;
  box-shadow: inset 3px 0 0 var(--accent);
}

.source-item.empty {
  opacity: 0.7;
}

.source-item.empty .source-dot {
  opacity: 0.45;
}

.source-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: rgba(120, 120, 128, 0.38);
}
.source-dot.claude { background: #6e6e73; }
.source-dot.codex { background: #007aff; }
.source-dot.zcode { background: #34c759; }
.source-dot.cursor { background: #5856d6; }
.source-dot.trae { background: #ff9f0a; }
.source-dot.agents { background: #00a59b; }
.source-dot.opencode { background: #0a84ff; }
.source-dot.qoder { background: #64d2ff; }
.source-dot.gemini { background: #af52de; }

.label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.count {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
  min-width: 22px;
  text-align: right;
}

.source-item.active .count {
  color: var(--accent-text);
}
</style>
