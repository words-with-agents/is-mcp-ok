<script setup lang="ts">
// doctor-disable-next-line nuxt/imports/no-explicit-auto-import -- the standalone argument form has no Nuxt auto-imports
import { computed, nextTick, ref, useId, useTemplateRef } from "vue";
import { isMcpItem, type McpItem } from "../lib/items";
const props = defineProps<{ schema: McpItem; values: McpItem; showOptional?: boolean }>();
const emit = defineEmits<{ change: [name: string, value: unknown] }>();
const group = useId();
const form = useTemplateRef<HTMLFormElement>("form");
defineExpose({
  validate() {
    if (form.value?.checkValidity()) return true;
    expanded.value = true;
    void nextTick(() => form.value?.reportValidity());
    return false;
  },
});
const fields = computed(() =>
  Object.entries(isMcpItem(props.schema.properties) ? props.schema.properties : {}).map(
    ([name, value]) => {
      const field = isMcpItem(value) ? value : {};
      const options = Array.isArray(field.enum)
        ? field.enum
        : field.type === "boolean"
          ? [true, false]
          : undefined;
      return {
        name,
        options,
        type: field.type,
        description: field.description,
        required: Array.isArray(props.schema.required) && props.schema.required.includes(name),
      };
    },
  ),
);
const expanded = ref(false);
const optional = computed(() => fields.value.filter((field) => !field.required));
function edit(name: string, type: unknown, event: Event) {
  const input = event.currentTarget;
  if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return;
  let value: unknown = input.value || undefined;
  if (value && input instanceof HTMLInputElement && input.type === "number")
    value = input.valueAsNumber;
  input.setCustomValidity("");
  if (value && (type === "object" || type === "array")) {
    try {
      value = JSON.parse(input.value);
    } catch {
      input.setCustomValidity("Enter valid JSON.");
      return;
    }
  }
  emit("change", name, value);
}
</script>
<template>
  <form ref="form" class="mc-arguments" @submit.prevent>
    <div
      v-for="field in fields"
      v-show="showOptional || expanded || field.required"
      :key="field.name"
      class="mc-input"
      :class="{ 'mc-optional': !field.required }"
    >
      <fieldset v-if="field.options">
        <legend>{{ field.name }}</legend>
        <label v-for="option in field.options" :key="String(option)">
          <input
            type="radio"
            :name="group + field.name"
            :checked="values[field.name] === option"
            :required="field.required"
            @change="emit('change', field.name, option)"
          />{{ String(option) }}
        </label>
      </fieldset>
      <label v-else>
        {{ field.name }}
        <textarea
          v-if="field.type === 'object' || field.type === 'array'"
          :required="field.required"
          :default-value="JSON.stringify(values[field.name])"
          placeholder="JSON"
          @input="edit(field.name, field.type, $event)"
        />
        <input
          v-else
          :type="field.type === 'integer' || field.type === 'number' ? 'number' : 'text'"
          :required="field.required"
          :step="field.type === 'integer' ? 1 : 'any'"
          :value="values[field.name]"
          autocomplete="off"
          @input="edit(field.name, field.type, $event)"
        />
      </label>
      <small v-if="field.description">{{ field.description }}</small>
    </div>
    <button
      v-if="!showOptional && optional.length"
      type="button"
      class="mc-fold-fields"
      :aria-expanded="expanded"
      @click="expanded = !expanded"
    >
      Optional arguments ({{ optional.length }})
    </button>
  </form>
</template>
