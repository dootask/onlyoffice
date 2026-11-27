<template>
    <OkrDrawer
        :show="show"
        :title="$t('设置')"
        width="500px"
        @update:show="(value) => emit('update:show', value)"
        @afterEnter="settingMainRef.showDrawer()"
        @afterLeave="settingMainRef.closeDrawer()">
        <SettingMain ref="settingMainRef" @loadIng="(e) => (loadIng = e)" @close="emit('close')" />
        <template #footer>
            <n-button :loading="loadIng" @click="settingMainRef.handleSubmit('get')">
                {{ $t('重置') }}
            </n-button>
            <n-button :loading="loadIng" type="primary" @click="settingMainRef.handleSubmit()">
                {{ $t('提交') }}
            </n-button>
        </template>
    </OkrDrawer>
</template>
<script setup lang="ts">
import OkrDrawer from '@/components/OkrDrawer.vue'
import SettingMain from './SettingMain.vue'

defineProps({
    show: { type: Boolean, default: false },
})

const emit = defineEmits(['update:show', 'close'])

const loadIng = ref(false)
const settingMainRef = ref(null)
</script>
