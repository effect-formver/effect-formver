<script setup>
import { computed, nextTick, ref } from "vue"

const steps = [
  {
    question: "Which step limits charges in every workflow that uses it?",
    choices: [
      {
        snippet: "label", text: "Name the operation",
        feedback: "This compiles, but a name only tracks calls. Another workflow could still retry the charge.",
      },
      {
        snippet: "budget", text: "Declare a one-call budget", correct: true,
        feedback: "The limit travels with charge. Every tracked use of this step counts toward one charge per run.",
      },
    ],
  },
  {
    question: "The save failed. What should we retry?",
    choices: [
      {
        snippet: "retrySave", text: "Just the save", correct: true,
        feedback: "One retry allows two save attempts. The charge stays outside the retry, so it runs only once.",
      },
      {
        snippet: "retryAll", text: "The whole checkout",
        diagnostic: "charge may run 2 times (budget: 1)",
        feedback: "A failed save could send us back through charge, exceeding its one-call budget.",
      },
    ],
  },
  {
    question: "When must the checkout attempt to save a receipt?",
    choices: [
      {
        snippet: "all", text: "On every outcome",
        diagnostic: "save may run 0 times (atLeast: 1)",
        feedback: "A declined payment stops the workflow before save, so the minimum across all outcomes is zero.",
      },
      {
        snippet: "success", text: "On success", correct: true,
        feedback: "This check allows a decline to skip save. A successful checkout must attempt at least one save, even when the first attempt fails.",
      },
    ],
  },
]

const index = ref(0)
const step = computed(() => steps[index.value])
const choice = ref(null)
const heading = ref(null)

async function goTo(position) {
  index.value = position
  choice.value = null
  await nextTick()
  heading.value.focus()
}
</script>

<template>
  <section class="lesson" aria-labelledby="question">
    <div class="progress">
      <span>{{ step ? `Step ${index + 1} of ${steps.length}` : "Lesson complete" }}</span>
      <button v-if="index || choice" @click="goTo(0)">Start over</button>
    </div>
    <h2 id="question" ref="heading" class="ignore-header" tabindex="-1">
      {{ step?.question ?? "Your checkout passes both checks" }}
    </h2>
    <template v-if="step">
      <div class="choices" role="group" aria-labelledby="question">
        <button v-for="option in step.choices" :key="option.snippet"
          :aria-pressed="choice?.snippet === option.snippet" @click="choice = option">
          {{ option.text }}
        </button>
      </div>
      <slot v-if="choice" :name="choice.snippet" />
      <div role="status" aria-atomic="true">
        <p v-if="choice?.diagnostic" class="diagnostic">TypeScript · <code>{{ choice.diagnostic }}</code></p>
        <p v-if="choice">
          <strong :class="{ retry: !choice.correct }">{{ choice.correct ? "Correct." : "Try again." }}</strong>
          {{ choice.feedback }}
        </p>
      </div>
      <button v-if="choice?.correct" class="next" @click="goTo(index + 1)">
        {{ index === steps.length - 1 ? "See the full solution" : "Next step" }} →
      </button>
    </template>
    <template v-else>
      <p><code>V.operation</code> caps charges. <code>V.verify</code> requires a save on success. Run the checked workflow through <code>checked.effect</code>.</p>
      <slot name="solution" />
    </template>
  </section>
</template>

<style scoped>
.lesson {
  margin: 1.5rem 0;
  padding: 1.25rem;
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
}
.progress, .choices {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
}
.progress {
  justify-content: space-between;
  color: var(--vp-c-brand-1);
  font-weight: 600;
  font-size: 0.875rem;
}
.progress button { color: var(--vp-c-text-2); }
.lesson h2 {
  margin: 0.65rem 0 1rem;
  padding: 0;
  border: 0;
  font-size: 1.25rem;
  scroll-margin-top: 9rem;
}
.choices button, .next {
  padding: 0.6rem 1rem;
  border-radius: 8px;
  font-size: 0.9375rem;
  font-weight: 600;
}
.choices button {
  flex: 1 1 13rem;
  border: 1px solid var(--vp-c-border);
}
.choices button:hover, .choices button[aria-pressed="true"] {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
}
.next { background: var(--vp-c-brand-1); color: var(--vp-c-bg); }
strong { color: var(--vp-c-brand-1); }
strong.retry, .diagnostic, .diagnostic code { color: var(--vp-c-red-1); }
.lesson :deep(div.language-ts) { margin: 1rem 0 0; border-radius: 8px; }

@media (max-width: 36rem) {
  .lesson { margin-inline: -0.75rem; padding: 1rem; }
  .lesson :deep(pre code) { white-space: pre-wrap; overflow-wrap: anywhere; width: 100%; }
}
</style>
