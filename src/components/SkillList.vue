<script setup lang="ts">
import { useSkillsStore } from "../stores/skills";
import { KIND_LABELS, type InstallKind } from "../types/skill";

const store = useSkillsStore();

const kinds: InstallKind[] = [
  "user_dir",
  "symlink",
  "plugin_cache",
  "builtin",
  "system",
];
</script>

<template>
  <div class="skill-list-wrap">
    <div class="filters">
      <div class="search-wrap">
        <span class="search-icon">⌕</span>
        <input
          v-model="store.search"
          class="input search"
          type="search"
          placeholder="搜索 Skills"
        />
      </div>
      <div class="chip-row segmented">
        <button
          v-for="k in kinds"
          :key="k"
          class="chip"
          :class="{ active: store.selectedKinds.has(k) }"
          @click="store.toggleKind(k)"
        >
          {{ KIND_LABELS[k] }}
        </button>
      </div>
    </div>

    <div class="list panel-body">
      <div v-if="store.loading" class="empty">
        <span class="spinner" /> 正在扫描本机 skills…
      </div>
      <div v-else-if="!store.filteredSkills.length" class="empty">
        没有匹配的 skills
      </div>
      <button
        v-for="skill in store.filteredSkills"
        :key="skill.id"
        class="skill-row"
        :class="{ active: store.selectedId === skill.id }"
        @click="store.selectSkill(skill.id)"
      >
        <div class="row-top">
          <span class="name">{{ skill.name }}</span>
          <span class="badge" :class="skill.installKind">
            {{ KIND_LABELS[skill.installKind] }}
          </span>
        </div>
        <div class="desc">
          {{ skill.description || "（无描述）" }}
        </div>
        <div class="meta">
          <span v-if="skill.isSymlink" class="link-hint">链接</span>
          <span class="path">{{ skill.rootLabel }}</span>
        </div>
      </button>
    </div>
  </div>
</template>

<style scoped>
.skill-list-wrap {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
}

.filters {
  padding: 13px 14px 12px;
  border-bottom: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.search-wrap {
  position: relative;
}

.search-icon {
  position: absolute;
  left: 10px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--text-muted);
  font-size: 14px;
  pointer-events: none;
}

.search {
  padding-left: 30px;
  font-size: 13px;
  height: 31px;
}

.segmented {
  gap: 4px;
}

.segmented .chip {
  padding: 3px 8px;
  font-size: 11px;
}

.list {
  flex: 1;
  padding: 8px 10px 18px;
}

.skill-row {
  width: 100%;
  border: 1px solid transparent;
  background: transparent;
  text-align: left;
  padding: 12px 11px 11px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  border-radius: 8px;
  margin-bottom: 4px;
}

.skill-row:hover {
  background: var(--bg-hover);
}

.skill-row.active {
  background: var(--bg-active);
  border-color: color-mix(in srgb, var(--accent) 18%, var(--border));
  box-shadow: none;
}

.row-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.name {
  font-size: 13px;
  font-weight: 650;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  letter-spacing: 0;
}

.desc {
  font-size: 11.5px;
  color: var(--text-secondary);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  line-height: 1.45;
}

.meta {
  display: flex;
  gap: 8px;
  align-items: center;
  font-size: 10.5px;
  color: var(--text-muted);
  min-width: 0;
}

.path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.link-hint {
  color: var(--symlink);
  font-weight: 650;
}
</style>
