<script setup lang="ts">
defineProps<{
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
}>();

const emit = defineEmits<{
  confirm: [];
  cancel: [];
}>();
</script>

<template>
  <div class="modal-backdrop" @click.self="emit('cancel')">
    <div class="modal">
      <div class="modal-header">
        <h3>{{ title }}</h3>
      </div>
      <div class="modal-body">
        <p class="secondary confirm-text">{{ message }}</p>
      </div>
      <div class="modal-footer">
        <button class="btn" @click="emit('cancel')">取消</button>
        <button
          class="btn"
          :class="danger ? 'btn-danger' : 'btn-primary'"
          @click="emit('confirm')"
        >
          {{ confirmLabel || "确认" }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.confirm-text {
  white-space: pre-wrap;
  margin: 0;
  font-size: 13px;
  line-height: 1.65;
}
</style>
