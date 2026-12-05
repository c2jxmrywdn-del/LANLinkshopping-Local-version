<template>
  <div class="wo-msg">
    <p>{{ summary }}</p>
    <div v-if="primary || secondary" class="wo-msg-links">
      <button v-if="primary" type="button" @click.stop="go(primary)">{{ primary.label }}</button>
      <button v-if="secondary" type="button" class="subtle" @click.stop="go(secondary)">{{ secondary.label }}</button>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { cleanContent, primaryLink, secondaryLink } from '../../utils/messageLink'

const props = defineProps({
  item: { type: Object, required: true }
})

const router = useRouter()
const summary = computed(() => cleanContent(props.item) || String(props.item?.content || ''))
const primary = computed(() => primaryLink(props.item))
const secondary = computed(() => secondaryLink(props.item))

function go(link) {
  router.push(link.path)
}
</script>

<style scoped>
.wo-msg { display: flex; flex-direction: column; gap: 8px; }
.wo-msg p { margin: 0; font-size: 13px; line-height: 1.6; color: var(--ll-muted, #6e6e73); word-break: break-word; }
.wo-msg-links { display: flex; gap: 8px; flex-wrap: wrap; }
.wo-msg button {
  padding: 4px 11px; border-radius: 980px; border: 1px solid color-mix(in srgb, var(--ll-primary, #1E6EB8) 32%, transparent);
  background: color-mix(in srgb, var(--ll-primary, #1E6EB8) 7%, transparent); color: var(--ll-primary, #1E6EB8);
  font-size: 12.5px; font-weight: 600; cursor: pointer;
}
.wo-msg button.subtle { background: transparent; border-color: var(--ll-border, #e0ded8); color: var(--ll-ink, #1d1d1f); }
</style>
