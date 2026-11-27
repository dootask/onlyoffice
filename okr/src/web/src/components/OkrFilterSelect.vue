<template>
    <!-- 筛选条用的下拉：宽度跟着选中的文字（没选时跟着占位）走，最宽 max-width，超出省略；菜单按选项自己的宽度，不跟框对齐 -->
    <!-- Naive 的文字是浮层（绝对定位），自己撑不开宽度，这里垫一个看不见的同样文字撑开，下拉框铺满它 -->
    <div class="okr-filter-select">
        <span class="okr-filter-select-sizer" aria-hidden="true">{{ text }}</span>
        <n-select v-bind="$attrs" :consistent-menu-width="false" :value="props.value" :options="props.options" :placeholder="props.placeholder"
            @update:value="(value) => emit('update:value', value)">
            <template v-for="(_, name) in $slots" #[name]="slotProps">
                <slot :name="name" v-bind="slotProps || {}" />
            </template>
        </n-select>
    </div>
</template>

<script setup lang="ts">
defineOptions({ inheritAttrs: false })

const props = defineProps({
    value: {
        type: [String, Number, null] as any,
        default: null,
    },
    options: {
        type: Array as () => { label: string, value: any }[],
        default: () => [],
    },
    placeholder: {
        type: String,
        default: '',
    },
})

const emit = defineEmits(['update:value'])

const text = computed(() => {
    const selected = props.value == null ? null : props.options.find((item) => item.value == props.value)
    return selected?.label || props.placeholder
})
</script>

<style lang="less" scoped>
.okr-filter-select {
    display: inline-grid;
    grid-template-columns: minmax(0, auto);
    min-width: 120px;
    max-width: 200px;

    > * {
        grid-area: 1 / 1;
        min-width: 0;
    }

    // 可搜索的下拉里有原生输入框，会按自己的默认宽度撑开；宽度只让垫的文字决定
    > .n-select {
        width: 0;
        min-width: 100%;
    }
}

// 左边距同 Naive 输入框，右边让出清除 / 箭头
.okr-filter-select-sizer {
    visibility: hidden;
    height: 0;
    overflow: hidden;
    white-space: nowrap;
    padding: 0 36px 0 12px;
    font-size: 14px;

    @media (pointer: coarse) {
        font-size: 16px;
    }
}
</style>
