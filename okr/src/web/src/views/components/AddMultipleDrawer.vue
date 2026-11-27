<template>
    <OkrDrawer
        :show="show"
        :title="$t('复盘')"
        width="800px"
        @update:show="(value) => !value && emit('close')"
        @afterLeave="addMultipleMainRef.closeDrawer()">
        <AddMultipleMain
            ref="addMultipleMainRef"
            :data="data"
            :multipleId="multipleId"
            @close="emit('close')"
            @loadIng="(e) => (loadIng = e)" />
        <template v-if="multipleId == 0" #footer>
            <n-button class="max-md:!hidden" @click="emit('close')">
                {{ $t('取消') }}
            </n-button>
            <n-button :loading="loadIng" type="primary" @click="addMultipleMainRef.handleSubmit()">
                {{ $t('提交') }}
            </n-button>
        </template>
    </OkrDrawer>
</template>
<script setup lang="ts">
import OkrDrawer from '@/components/OkrDrawer.vue'
import AddMultipleMain from './AddMultipleMain.vue'

defineProps({
    show: { type: Boolean, default: false },
    data: { type: Object, default: () => ({}) },
    multipleId: { type: Number, default: 0 },
})

const emit = defineEmits(['close'])

const loadIng = ref(false)
const addMultipleMainRef = ref(null)
</script>
