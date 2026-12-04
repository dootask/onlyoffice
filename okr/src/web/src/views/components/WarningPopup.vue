<template >
    <n-modal v-model:show="showModal" @update:show="(v) => { if (!v) { emit('update:show', false); emit('close') } }">
        <n-card class="w-[480px] max-w-[90%]" :bordered="false" size="huge" role="dialog" aria-modal="true">
            <template #header-extra>

            </template>
            <template #header>
                <h3 class="flex items-center text-16 font-medium text-foreground">
                        <n-icon class="mr-12 text-warning" size="28" :component="HelpCircle" />
                        {{ props.title }}
                    </h3>
            </template>
            <p class=" text-text-2 text-14 pl-[40px]">{{ props.content }}</p>
            <template #footer>
                <div class="flex justify-end gap-3">
                    <n-button strong secondary @click="() => { emit('close') }">
                        {{ $t('取消') }}
                    </n-button>
                    <n-button type="primary" :loading="loading" @click="() => { emit('submit') }">
                        {{ $t('确定') }}
                    </n-button>
                </div>
            </template>
        </n-card>
    </n-modal>
</template>
<script setup lang="ts">
import { HelpCircle } from '@vicons/ionicons5'
import { hostConfirm } from '@/utils/dootask'

const showModal = ref(false)

const emit = defineEmits(['close','submit','update:show'])

const props = defineProps({
    show: {
        type: Boolean,
        default: false,
    },
    title: {
        type: String,
        default: '',
    },
    content: {
        type: String,
        default: '',
    },
    loading: {
        type: Boolean,
        default: false,
    }
})

watch(() => props.show, async (val) => {
    if (!val) {
        showModal.value = false
        return
    }
    const res = await hostConfirm({
        title: props.title || $t('温馨提示'),
        content: props.content,
        okText: $t('确定'),
        cancelText: $t('取消'),
    })
    if (res !== null) {
        emit('update:show', false)
        if (res) {
            emit('submit')
        } else {
            emit('close')
        }
        return
    }
    showModal.value = true
})


</script>
<style lang="less" scoped>
:deep(.n-card-header){
    @apply pb-12;
}
:deep(.n-card__content){
    @apply pb-20;
}
</style>
