<!-- 通用面板容器 -->
<template>
  <div class="panel-wrap">
    <div class="panel-header">
      <span class="panel-accent-bar"></span>
      <span class="panel-title">{{ title }}</span>
      <slot name="header-right"></slot>
    </div>
    <div class="panel-body">
      <slot></slot>
    </div>
  </div>
</template>

<script setup>
defineProps({ title: String })
</script>

<style scoped>
.panel-wrap {
  display: flex; flex-direction: column;
  border: 1px solid var(--border2);
  border-radius: 3px;
  overflow: hidden;
  flex: 1; min-height: 0;
}
.panel-header {
  flex-shrink: 0;
  display: flex; align-items: center;
  height: 28px; background: #0b2040;
  border-bottom: 1px solid var(--border);
}
.panel-accent-bar { width: 3px; height: 100%; background: var(--accent); flex-shrink: 0; }
.panel-title { font-size: 12px; font-weight: 700; color: var(--accent); padding: 0 10px; flex: 1; }
.panel-body { flex: 1; min-height: 0; background: var(--panel); overflow: hidden; }
</style>
