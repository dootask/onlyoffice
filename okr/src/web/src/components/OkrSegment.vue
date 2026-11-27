<template>
    <!-- 分段切换：灰色底槽里放选项，选中项浮起。size=large 用于页签（总高 36），medium 用于表单（总高同输入框） -->
    <div class="okr-segment" :class="[`okr-segment--${size}`, { 'okr-segment--block': block, 'okr-segment--disabled': disabled }]">
        <button
            v-for="option in options"
            :key="option.value"
            type="button"
            :class="{ active: option.value === value }"
            :disabled="disabled"
            @click="option.value !== value && emit('update:value', option.value)">
            {{ option.label }}
        </button>
    </div>
</template>

<script setup lang="ts">
import type { PropType } from 'vue'

export interface SegmentOption {
    label: string
    value: string | number
}

defineProps({
    value: { type: [String, Number], default: null },
    options: { type: Array as PropType<SegmentOption[]>, default: () => [] },
    size: { type: String as PropType<'medium' | 'large'>, default: 'medium' },
    /** 撑满一行、选项等分 */
    block: { type: Boolean, default: false },
    disabled: { type: Boolean, default: false },
})

const emit = defineEmits(['update:value'])
</script>

<style lang="less" scoped>
.okr-segment {
    @apply inline-flex shrink-0 p-3 bg-fill;
    gap: 2px;
    border-radius: 10px;
    box-sizing: border-box;

    button {
        @apply px-12 rounded-lg text-14 text-text-2 whitespace-nowrap cursor-pointer border-0 bg-transparent;
        height: 26px;

        &.active {
            @apply bg-segment text-foreground font-medium shadow-segment;
        }
    }

    &--block {
        @apply flex w-full;

        button {
            @apply flex-1 px-4;
        }
    }

    &--large button {
        @apply h-30 px-14;
    }

    &--disabled button {
        @apply cursor-not-allowed;

        &:not(.active) {
            @apply text-text-4;
        }
    }

    // 触屏加大到和输入框一样高（40）
    @media (pointer: coarse) {
        &--medium button {
            @apply px-16;
            height: 34px;
        }
    }
}
</style>
