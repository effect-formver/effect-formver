<script setup>
import { ref } from "vue"

const method = ref("verify")
const retryAll = ref(false)
</script>

<template>
  <div class="checkout" :class="{ rejected: retryAll }">
    <div class="controls">
      <div role="group" aria-label="Where to put the rule">
        <button v-for="api in ['verify', 'operation']" :key="api"
          type="button" :aria-pressed="method === api" @click="method = api">
          V.{{ api }}
        </button>
      </div>
      <label><input v-model="retryAll" type="checkbox"> Retry entire checkout</label>
    </div>

    <slot :name="method + (retryAll ? '-rejected' : '')" />

    <div class="result" role="status" aria-atomic="true">
      <div class="trace" aria-label="Example call order">
        <span>charge</span> → <span>save (failed)</span> →
        <template v-if="retryAll"><strong>charge</strong> → </template>
        <span>save</span>
      </div>
      <template v-if="retryAll">
        <strong>Type error at {{ method === "verify" ? "V.verify" : "V.retry" }}</strong>
        · charge may run 2 times ({{ method === "verify" ? "atMost" : "budget" }}: 1)
      </template>
      <template v-else>
        <strong>Typecheck passes</strong> · Only the save runs again.
      </template>
    </div>
  </div>
</template>

<style scoped>
.checkout {
  --accent: var(--vp-c-brand-1);
  --tint: var(--vp-c-brand-soft);
  margin: 1.5rem 0;
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  overflow: hidden;
  font-size: 0.875rem;
}
.rejected {
  --accent: var(--vp-c-red-1);
  --tint: var(--vp-c-red-soft);
}
.controls, .controls > div, label, .trace {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.controls {
  justify-content: space-between;
  padding: 0.65rem 1rem;
  border-bottom: 1px solid var(--vp-c-divider);
}
button {
  padding: 0.25rem 0.55rem;
  font: 600 0.875rem/1.6 var(--vp-font-family-mono);
  border-radius: 6px;
}
button:hover { background: var(--vp-c-bg-alt); }
button[aria-pressed="true"] {
  color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
}
label, input { cursor: pointer; }
input {
  appearance: auto;
  width: 1rem;
  height: 1rem;
  accent-color: var(--vp-c-brand-1);
}
.checkout :deep(div.language-ts) {
  --vp-code-line-highlight-color: var(--tint);
  margin: 0;
  border-radius: 0;
}
.result {
  border-top: 1px solid var(--vp-c-divider);
  padding: 1rem 1.5rem;
}
.trace {
  color: var(--vp-c-text-2);
  font-family: var(--vp-font-family-mono);
  margin-bottom: 0.7rem;
}
.trace > * {
  background: var(--vp-c-bg-alt);
  padding: 0.1rem 0.45rem;
  border-radius: 5px;
}
.trace strong { background: var(--tint); }
.result strong { color: var(--accent); }

@media (max-width: 32rem) {
  .checkout { margin-inline: -0.75rem; }
  .checkout :deep(pre code) {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    width: 100%;
    padding-inline: 1rem;
  }
  .checkout :deep(pre code .highlighted) {
    margin-inline: -1rem;
    padding-inline: 1rem;
    width: calc(100% + 2rem);
  }
  .result { padding: 1rem; }
  .trace { font-size: 0.75rem; gap: 0.25rem; }
  .trace > * { padding-inline: 0.25rem; }
}
</style>
