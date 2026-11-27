<template>
    <!--
        右侧抽屉的统一外壳：
        - 标题行与 DooTask 胶囊同一条中线，右边让出胶囊；关闭在标题左边（窄屏返回箭头，宽屏 ✕）
        - 宽屏宽度为 width（最多占 90%），窄屏全屏
        - 内容区撑满剩余高度，由内容自己滚动；footer 插槽固定在滚动区下面
        - headless：不要标题行和内容边距，由内容自己画标题栏（详情的标题栏带操作按钮）
    -->
    <n-drawer
        :show="show"
        class="okr-drawer"
        :style="{ '--okr-drawer-width': width }"
        :trap-focus="false"
        @update:show="(value) => emit('update:show', value)"
        @after-enter="emit('afterEnter')"
        @after-leave="emit('afterLeave')">
        <n-drawer-content>
            <template v-if="!headless" #header>
                <div class="okr-drawer-header">
                    <button class="okr-drawer-close" type="button" @click="emit('update:show', false)">
                        <n-icon class="md:hidden" size="22" :component="ChevronBack" />
                        <n-icon class="max-md:hidden" size="18" :component="Close" />
                    </button>
                    <span class="okr-drawer-title">{{ title }}</span>
                </div>
            </template>
            <div class="okr-drawer-body" :class="headless ? 'okr-drawer-body--headless' : { 'okr-drawer-body--bare': !$slots.footer }">
                <slot />
            </div>
            <template v-if="$slots.footer" #footer>
                <div class="okr-drawer-footer">
                    <slot name="footer" />
                </div>
            </template>
        </n-drawer-content>
    </n-drawer>
</template>

<script setup lang="ts">
import { ChevronBack, Close } from '@vicons/ionicons5'

defineProps({
    show: { type: Boolean, default: false },
    title: { type: String, default: '' },
    width: { type: String, default: '600px' },
    headless: { type: Boolean, default: false },
})

const emit = defineEmits(['update:show', 'afterEnter', 'afterLeave'])
</script>

<style lang="less">
.okr-drawer.n-drawer {
    width: min(var(--okr-drawer-width), 90%) !important;
    // 内容左右边距：窄屏同页面（胶囊离右边的距离），宽屏 24
    --okr-drawer-gutter: 24px;
    --n-header-padding: 0 !important;
    --n-body-padding: 0 !important;
    --n-footer-padding: 0 !important;

    @media (max-width: 767px) {
        width: 100% !important;
        --okr-drawer-gutter: var(--capsule-right, 16px);
    }

    .n-drawer-header {
        border-bottom: none;
    }

    .n-drawer-header__main {
        flex: 1;
        min-width: 0;
    }

    .n-drawer-footer {
        border-top: none;
    }

    .n-drawer-body-content-wrapper {
        position: relative;
        height: 100%;
    }
}

// 标题行 32 高、与胶囊同中线；右边让出胶囊再留 12（没有胶囊时上边距 12、右边不让）
.okr-drawer-header {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 32px;
    margin-top: calc(var(--capsule-top, 28px) + var(--capsule-height, 0px) / 2 - 16px);
    margin-bottom: 8px;
    padding-left: calc(var(--okr-drawer-gutter) - 6px);
    padding-right: calc(var(--capsule-right, 0px) + var(--capsule-width, -12px) + 12px);

    @media (max-width: 767px) {
        padding-left: calc(var(--okr-drawer-gutter) - 8px);
    }
}

.okr-drawer-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    flex-shrink: 0;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--text);
    cursor: pointer;

    &:hover {
        background: var(--fill-hover);
    }
}

.okr-drawer-title {
    font-size: 16px;
    font-weight: 600;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.okr-drawer-body {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    padding: 8px var(--okr-drawer-gutter) 16px;
    overflow: hidden;

    // 没有底部按钮时内容自己让出手机底部导航条
    &--bare {
        padding-bottom: calc(var(--navigation-bar-height, 0px) + 16px);
    }

    &--headless {
        padding: 0;
    }
}

// 按钮固定在滚动区下面：宽屏靠右，窄屏整行宽
.okr-drawer-footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    width: 100%;
    padding: 12px var(--okr-drawer-gutter) calc(var(--navigation-bar-height, 0px) + 16px);

    @media (max-width: 767px) {
        .n-button {
            flex: 1;
        }
    }
}
</style>
