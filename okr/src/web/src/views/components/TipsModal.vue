<template >
    <n-modal v-model:show="showModal" :on-after-leave="()=>{ emit('reset') }">
        <n-card class="w-[420px] max-w-[90%]" :bordered="false" size="huge" role="dialog" aria-modal="true">
            <template #header-extra>

            </template>
            <template #header>
                <h3 class="flex items-center text-16 font-medium text-foreground"> <n-icon
                        class="mr-12 " :class="props.color" size="28" :component="icon==1 ? CloseCircleSharp : AlertCircleSharp" />{{ $t('温馨提示') }}</h3>
            </template>
            <p class=" text-text-2 text-14 pl-[40px]">{{ props.content }}</p>
            <template #footer>
                <div class="flex justify-end">
                    <n-button type="primary" @click="handleClose">
                        {{ $t('确定') }}
                    </n-button>
                </div>
            </template>
        </n-card>
    </n-modal>
</template>
<script setup lang="ts">
import { CloseCircleSharp ,AlertCircleSharp } from '@vicons/ionicons5'
import { hostDialog } from '@/utils/dootask'

const showModal = ref(false)

const emit = defineEmits(['close','reset'])

const props = defineProps({
    show: {
        type: Boolean,
        default: false,
    },
    content: {
        type: String,
        default: '',
    },
    color:{
        type: String,
        default: 'text-danger-text',
    },
    icon :{
        type: Number,
        default: 1,
    },
    tipsClose :{
        type: Number,
        default: 0,
    },
})
const handleClose = ()=>{
    showModal.value = false
    if(props.tipsClose == 1){
        emit('close',1)
    }else{
        emit('close',0)
    }
}

watch(() => props.show, async (val) => {
    if (!val) {
        showModal.value = false
        return
    }
    const handled = await hostDialog(props.icon == 1 ? 'error' : 'warning', {
        title: $t('温馨提示'),
        content: props.content,
        okText: $t('确定'),
    })
    if (handled) {
        handleClose()
        emit('reset')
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