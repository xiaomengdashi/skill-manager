<script setup lang="ts">
import { computed, ref } from "vue";
import { useSkillsStore } from "../stores/skills";
import { SOURCE_LABELS } from "../types/skill";

const props = defineProps<{
  defaultTarget?: string;
  defaultName?: string;
}>();

const store = useSkillsStore();
const emit = defineEmits<{ close: []; created: [] }>();

const linkRoot = ref(
  store.writableRoots.find((r) => r.label.includes(".zcode/skills"))?.path ||
    store.writableRoots[0]?.path ||
    "",
);
const linkName = ref(props.defaultName || "");
const targetPath = ref(props.defaultTarget || "");
const saving = ref(false);
const err = ref<string | null>(null);

const targets = computed(() =>
  store.skills.filter((s) => !s.isSymlink && s.installKind !== "symlink"),
);

async function submit() {
  err.value = null;
  if (!linkRoot.value || !linkName.value.trim() || !targetPath.value) {
    err.value = "请填写完整信息";
    return;
  }
  saving.value = true;
  try {
    await store.createSymlink({
      linkRoot: linkRoot.value,
      linkName: linkName.value.trim(),
      targetPath: targetPath.value,
    });
    emit("created");
    emit("close");
  } catch (e) {
    err.value = String(e);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="modal-backdrop" @click.self="emit('close')">
    <div class="modal wide">
      <div class="modal-header">
        <h3>创建符号链接</h3>
        <button class="btn btn-ghost btn-sm" @click="emit('close')">关闭</button>
      </div>
      <div class="modal-body">
        <div v-if="err" class="error-banner" style="border-radius: 10px">
          {{ err }}
        </div>
        <p class="muted" style="margin: 0; font-size: 12px">
          仅在可写聚合目录创建链接，不会复制 skill 内容。
        </p>
        <div class="field">
          <label>链接所在目录</label>
          <select v-model="linkRoot" class="select input">
            <option
              v-for="r in store.writableRoots"
              :key="r.path"
              :value="r.path"
            >
              {{ SOURCE_LABELS[r.source] }} — {{ r.label }}
            </option>
          </select>
        </div>
        <div class="field">
          <label>链接名称</label>
          <input v-model="linkName" class="input" placeholder="my-link" />
        </div>
        <div class="field">
          <label>目标 Skill 路径</label>
          <select v-model="targetPath" class="select input">
            <option disabled value="">选择目标…</option>
            <option v-for="s in targets" :key="s.id" :value="s.path">
              [{{ SOURCE_LABELS[s.source] }}] {{ s.name }} — {{ s.path }}
            </option>
          </select>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn" @click="emit('close')">取消</button>
        <button class="btn btn-primary" :disabled="saving" @click="submit">
          {{ saving ? "创建中…" : "创建链接" }}
        </button>
      </div>
    </div>
  </div>
</template>
