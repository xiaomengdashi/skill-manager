<script setup lang="ts">
import { ref } from "vue";
import { useSkillsStore } from "../stores/skills";
import { SOURCE_LABELS, SOURCE_ORDER, type SourceTool } from "../types/skill";

const store = useSkillsStore();
const emit = defineEmits<{ close: [] }>();
const consolidating = ref(false);
const consolidationMessage = ref("");
const consolidationDetails = ref<string[]>([]);

async function toggleHide(src: SourceTool) {
  const set = new Set(store.config.hideSources);
  if (set.has(src)) set.delete(src);
  else set.add(src);
  store.config.hideSources = [...set];
  await store.saveConfig();
}

async function updateField<K extends keyof typeof store.config>(
  key: K,
  value: (typeof store.config)[K],
) {
  store.config[key] = value;
  await store.saveConfig();
}

async function consolidateSkills() {
  const confirmed = window.confirm(
    "将选择每个同名 Skill 的最高版本，复制到 ~/.agents/skills，并把可写来源替换为符号链接。原可写实体会被删除且不保留备份；插件缓存不会修改，冲突项目会跳过。继续吗？",
  );
  if (!confirmed) return;

  consolidating.value = true;
  consolidationMessage.value = "整理中…";
  consolidationDetails.value = [];
  try {
    const report = await store.consolidateDuplicateSkills();
    consolidationMessage.value =
      "完成：" +
      report.consolidated +
      " 组，创建 " +
      report.linked +
      " 个链接，跳过 " +
      report.skipped +
      " 项";
    consolidationDetails.value = [
      "统一目录：" + report.targetRoot,
      ...report.messages,
    ];
  } catch (error) {
    consolidationMessage.value = "整理失败：" + String(error);
  } finally {
    consolidating.value = false;
  }
}
</script>

<template>
  <div class="modal-backdrop" @click.self="emit('close')">
    <div class="modal wide">
      <div class="modal-header">
        <h3>设置</h3>
        <button class="btn btn-ghost btn-sm" @click="emit('close')">关闭</button>
      </div>
      <div class="modal-body">
        <div class="field">
          <label>主题</label>
          <select
            class="select input"
            :value="store.config.theme"
            @change="
              updateField(
                'theme',
                ($event.target as HTMLSelectElement).value as any,
              )
            "
          >
            <option value="system">跟随系统</option>
            <option value="light">浅色</option>
            <option value="dark">深色</option>
          </select>
        </div>

        <div class="field">
          <label>
            <input
              type="checkbox"
              :checked="store.config.showReadonly"
              @change="
                updateField(
                  'showReadonly',
                  ($event.target as HTMLInputElement).checked,
                )
              "
            />
            显示只读来源（插件缓存 / 内置 / 系统）
          </label>
        </div>

        <div class="field consolidate-field">
          <label>重复 Skill 整理</label>
          <p class="muted consolidate-help">
            选择最高版本复制到 ~/.agents/skills，可写来源改为链接；插件缓存保持不变。
          </p>
          <button
            class="btn btn-primary"
            :disabled="consolidating"
            @click="consolidateSkills"
          >
            {{ consolidating ? "整理中…" : "整理重复 Skills" }}
          </button>
          <div v-if="consolidationMessage" class="consolidate-result">
            {{ consolidationMessage }}
          </div>
          <div v-if="consolidationDetails.length" class="consolidate-details">
            <div v-for="detail in consolidationDetails" :key="detail">{{ detail }}</div>
          </div>
        </div>

        <div class="field">
          <label>
            <input
              type="checkbox"
              :checked="store.config.dedupeView"
              @change="
                updateField(
                  'dedupeView',
                  ($event.target as HTMLInputElement).checked,
                )
              "
            />
            按真实路径去重显示
          </label>
        </div>

        <div class="field">
          <label>隐藏来源</label>
          <div class="chip-row">
            <button
              v-for="src in SOURCE_ORDER"
              :key="src"
              class="chip"
              :class="{ active: store.config.hideSources.includes(src) }"
              @click="toggleHide(src)"
            >
              {{ SOURCE_LABELS[src] }}
            </button>
          </div>
        </div>

        <div class="field">
          <label>已发现扫描根路径</label>
          <div class="roots">
            <div
              v-for="s in store.sources"
              :key="s.root + s.label"
              class="root-row"
            >
              <span class="badge" :class="s.kind">{{ s.kind }}</span>
              <span class="mono">{{ s.label }}</span>
              <span class="muted">
                {{ s.exists ? `${s.skillCount} skills` : "不存在" }}
                {{ s.writable ? "· 可写" : "· 只读" }}
              </span>
            </div>
          </div>
        </div>

        <p class="muted" style="font-size: 12px; margin: 0">
          上次扫描：{{ store.scannedAt || "—" }} · 合计
          {{ store.skills.length }} 个实例
        </p>
      </div>
      <div class="modal-footer">
        <button class="btn btn-primary" @click="emit('close')">完成</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.roots {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 240px;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 8px;
  background: var(--bg);
}

.consolidate-field {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px;
  background: var(--bg-muted);
}

.consolidate-help {
  margin: 6px 0 10px;
  font-size: 12px;
  line-height: 1.5;
}

.consolidate-result {
  margin-top: 9px;
  font-size: 12px;
  color: var(--accent-text);
}

.consolidate-details {
  margin-top: 7px;
  max-height: 120px;
  overflow: auto;
  color: var(--text-muted);
  font-family: var(--mono);
  font-size: 10.5px;
  line-height: 1.55;
}

.root-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  font-size: 12px;
}

.mono {
  font-family: var(--mono);
}

label {
  display: flex;
  align-items: center;
  gap: 8px;
}
</style>
