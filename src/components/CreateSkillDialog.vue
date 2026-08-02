<script setup lang="ts">
import { ref } from "vue";
import { useSkillsStore } from "../stores/skills";
import { SOURCE_LABELS } from "../types/skill";

const store = useSkillsStore();
const emit = defineEmits<{ close: []; created: [] }>();

const root = ref(store.writableRoots[0]?.path ?? "");
const name = ref("");
const description = ref("");
const body = ref("");
const saving = ref(false);
const err = ref<string | null>(null);

async function submit() {
  err.value = null;
  if (!root.value) {
    err.value = "请选择安装目录";
    return;
  }
  if (!name.value.trim()) {
    err.value = "请填写名称";
    return;
  }
  saving.value = true;
  try {
    await store.createSkill({
      root: root.value,
      name: name.value.trim(),
      description: description.value,
      body: body.value || undefined,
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
        <h3>新建 Skill</h3>
        <button class="btn btn-ghost btn-sm" @click="emit('close')">关闭</button>
      </div>
      <div class="modal-body">
        <div v-if="err" class="error-banner" style="border-radius: 10px">
          {{ err }}
        </div>
        <div class="field">
          <label>安装到（仅用户可写目录）</label>
          <select v-model="root" class="select input">
            <option
              v-for="r in store.writableRoots"
              :key="r.path"
              :value="r.path"
            >
              {{ SOURCE_LABELS[r.source] }} — {{ r.label }}
              {{ r.exists ? "" : "（将创建）" }}
            </option>
          </select>
        </div>
        <div class="field">
          <label>名称</label>
          <input v-model="name" class="input" placeholder="my-skill" />
        </div>
        <div class="field">
          <label>描述</label>
          <textarea
            v-model="description"
            class="textarea"
            style="min-height: 88px"
            placeholder="When to use this skill…"
          />
        </div>
        <div class="field">
          <label>正文（可选）</label>
          <textarea
            v-model="body"
            class="textarea"
            style="min-height: 190px"
            placeholder="# My Skill&#10;&#10;Instructions…"
          />
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn" @click="emit('close')">取消</button>
        <button class="btn btn-primary" :disabled="saving" @click="submit">
          {{ saving ? "创建中…" : "创建" }}
        </button>
      </div>
    </div>
  </div>
</template>
