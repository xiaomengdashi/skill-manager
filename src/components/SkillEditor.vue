<script setup lang="ts">
import { ref, watch } from "vue";

const props = defineProps<{
  name: string;
  description: string;
  body: string;
  title?: string;
  submitLabel?: string;
}>();

const emit = defineEmits<{
  save: [payload: { name: string; description: string; body: string }];
  cancel: [];
}>();

const localName = ref(props.name);
const localDesc = ref(props.description);
const localBody = ref(props.body);
const saving = ref(false);
const err = ref<string | null>(null);

watch(
  () => [props.name, props.description, props.body],
  () => {
    localName.value = props.name;
    localDesc.value = props.description;
    localBody.value = props.body;
  },
);

async function onSave() {
  err.value = null;
  if (!localName.value.trim()) {
    err.value = "名称不能为空";
    return;
  }
  saving.value = true;
  try {
    await emit("save", {
      name: localName.value.trim(),
      description: localDesc.value,
      body: localBody.value,
    });
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="modal-backdrop" @click.self="emit('cancel')">
    <div class="modal wide">
      <div class="modal-header">
        <h3>{{ title || "编辑 Skill" }}</h3>
        <button class="btn btn-ghost btn-sm" @click="emit('cancel')">关闭</button>
      </div>
      <div class="modal-body">
        <div v-if="err" class="error-banner" style="border-radius: 10px">
          {{ err }}
        </div>
        <div class="field">
          <label>名称</label>
          <input v-model="localName" class="input" />
        </div>
        <div class="field">
          <label>描述</label>
          <textarea v-model="localDesc" class="textarea" style="min-height: 88px" />
        </div>
        <div class="field">
          <label>正文（Markdown，不含 frontmatter）</label>
          <textarea v-model="localBody" class="textarea" style="min-height: 300px" />
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn" @click="emit('cancel')">取消</button>
        <button class="btn btn-primary" :disabled="saving" @click="onSave">
          {{ submitLabel || "保存" }}
        </button>
      </div>
    </div>
  </div>
</template>
