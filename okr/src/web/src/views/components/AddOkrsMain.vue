<template >
    <n-scrollbar>
        <div class="pb-8">
            <n-form
                ref="formRef"
                :model="formValue"
                :rules="rules"
                size="medium"
                label-align="left"
                :label-placement="narrow ? 'top' : 'left'"
                label-width="auto"
                require-mark-placement="left">

                <n-form-item class="w-full" :label="$t('目标（O）')" path="title">
                    <n-input v-model:value="formValue.title" :maxlength="255" :placeholder="$t('请输入目标')" />
                </n-form-item>

                <n-form-item :label="$t('类型')" path="type">
                    <OkrSegment v-model:value="formValue.type" :options="[{ label: $t('承诺型'), value: 1 }, { label: $t('挑战性'), value: 2 }]" />
                </n-form-item>

                <n-form-item :label="$t('优先级')" path="priority">
                    <OkrSegment v-model:value="formValue.priority" :options="formValue.type == 1 ? [{ label: 'P0', value: 'P0' }, { label: 'P1', value: 'P1' }] : [{ label: 'P2', value: 'P2' }]" />
                </n-form-item>

                <n-form-item v-if="departmentOwner" :label="$t('归属')" path="ascription">
                    <OkrSegment v-model:value="formValue.ascription" :disabled="edit" :options="[{ label: $t('部门'), value: 1 }, { label: $t('个人'), value: 2 }]" />
                </n-form-item>

                <n-form-item :label="$t('周期')" path="time">
                    <n-date-picker class="w-full" v-model:formatted-value="formValue.time" value-format="yyyy-MM-dd HH:mm:ss" type="daterange" clearable size="medium" :shortcuts="shortcuts" />
                </n-form-item>

                <n-form-item :label="$t('可见范围')">
                    <n-select v-model:value="formValue.visible_range" :placeholder="$t('请选择可见范围')" :options="generalOptions" />
                </n-form-item>

                <n-form-item :label="$t('对齐目标')">
                    <div @click="handleGoal"
                        class="okr-fake-input w-full h-[32px] cursor-pointer pl-12 pr-8 flex items-center">
                        <p :class="formValue.align_objective?.length > 0 ? 'text-text-2' : 'text-text-4'" class=" text-14">{{ formValue.align_objective?.length > 0 ? `${$t('已选')}${formValue.align_objective.length}${$t('项')}` : $t('请选择对齐目标') }}</p>
                        <i class="okrfont text-text-4 ml-auto">&#xe72b;</i>
                    </div>
                </n-form-item>

                <n-form-item :label="$t('关联项目')">
                    <ItemList :edit="props.edit" v-model:value="formValue.project_id" />
                </n-form-item>
            </n-form>
            <div class="mt-8">
                <div class="flex items-center justify-between">
                    <h3 class="text-14 text-foreground font-medium flex items-center">
                        {{ $t('关键KR') }}
                        <n-popover class="popover-tips" trigger="hover" placement="right-start" :width="220">
                            <template #trigger>
                                <n-icon class=" cursor-pointer text-text-2 ml-4" size="18" :component="AlertCircleOutline" />
                            </template>
                            <div class="">
                                <p class="text-14 text-warning-text font-medium">{{ $t('KR1：动词+你要追踪的内容+从到Y/或者具体值') }}</p>
                                <p class="text-14 text-warning-text mt-8 font-medium">{{ $t('KR2：动词+什么时间节点+达成什么关键成果') }}</p>
                                <p class="text-12 text-foreground mt-12">{{ $t('示例') }}</p>
                                <p class="text-12 text-text-2">{{ $t('将客户续约率从70%提高到90%') }}</p>
                                <p class="text-12 text-text-2 mt-8 flex items-center"><img class="mr-4" src="@/assets/images/icon/addIcon1.png" />{{ $t('至少包含1个关键KR') }}</p>
                                <p class="text-12 text-text-2 mt-4 flex items-center"><img class="mr-4" src="@/assets/images/icon/addIcon1.png" />{{ $t('不建议超过5个关键KR') }}</p>
                                <p class="text-12 text-text-2 mt-4 flex items-center"><img class="mr-4" src="@/assets/images/icon/addIcon2.png" />{{ $t('关键成功定量可衡量') }}</p>
                            </div>
                        </n-popover>
                    </h3>
                    <div class="flex items-center cursor-pointer" @click="handleAddKr">
                        <i class="okrfont text-14 text-primary-text">&#xe731;</i>
                        <p class="text-14 text-primary-text ml-4">{{ $t('添加KR') }}</p>
                    </div>
                </div>

                <div v-for="(item, index) in formKRValue" class="bg-block rounded-[12px] mt-12 px-16 pt-12 pb-[2px]">
                    <div class="flex items-center justify-between mb-12">
                        <h3 class="text-14 text-text-2 font-medium">KR{{ index + 1 }}</h3>
                        <span v-if="item.score == -1" class="text-14 text-text-3 cursor-pointer hover:text-danger-text" @click="handleRemoveKr(index)">{{ $t('删除') }}</span>
                    </div>

                    <div>
                        <n-form ref="formRefs" :model="formKRValue[index]" size="medium" :rules="timeRule"
                            label-align="left" :label-placement="narrow ? 'top' : 'left'" label-width="auto"
                            require-mark-placement="left">
                            <n-grid :cols="4" :x-gap="16">
                                <n-form-item-gi :span="4" class="w-full" label="KR" path="title">
                                    <n-input v-model:value="item.title" :maxlength="255" :placeholder="$t('请输入')" />
                                </n-form-item-gi>

                                <n-form-item-gi :span="4" :label="$t('时间')" path="time">
                                    <n-date-picker class="w-full" v-model:formatted-value="item.time" value-format="yyyy-MM-dd HH:mm:ss" type="daterange" clearable size="medium" :shortcuts="shortcuts" />
                                </n-form-item-gi>

                                <!-- pc -->
                                <n-form-item-gi class="hidden md:block" :span="2" :label="$t('参与人')">
                                    <div class="okr-fake-input w-full min-h-[32px] flex items-center pl-8 pr-4 py-[3px]">
                                        <UserSelectField class="flex-1" v-model:value="item.participant" :title="$t('选择参与人')" :placeholder="$t('请选择参与人')" :avatar-size="22" clearable />
                                    </div>
                                </n-form-item-gi>

                                <!-- app -->
                                <n-form-item-gi class="block md:hidden" :span="4" :label="$t('参与人')">
                                    <div class="okr-fake-input w-full min-h-[32px] flex items-center pl-8 pr-4 py-[3px]">
                                        <UserSelectField class="flex-1" v-model:value="item.participant" :title="$t('选择参与人')" :placeholder="$t('请选择参与人')" :avatar-size="22" clearable />
                                    </div>
                                </n-form-item-gi>

                                <n-form-item-gi class="hidden md:block" :span="2" :label="$t('信心')">
                                    <n-input-number class="w-full" :max="100" :min="0" :precision="0" v-model:value="item.confidence" placeholder="0-100" :show-button="false" />
                                </n-form-item-gi>
                                <n-form-item-gi class="block md:hidden" :span="4" :label="$t('信心')">
                                    <n-input-number class="w-full" :max="100" :min="0" :precision="0" v-model:value="item.confidence" placeholder="0-100" :show-button="false" />
                                </n-form-item-gi>
                            </n-grid>
                        </n-form>
                    </div>
                </div>
            </div>

        </div>
    </n-scrollbar>
    <SelectAlignment
        :value="selectAlignmentShow"
        :editData="formValue.align_objective"
        @close="() => { selectAlignmentShow = false }"
        @submit="submitSelectAlignment"/>
</template>
<script setup lang="ts">
import { watch, ref } from 'vue';

import SelectAlignment from '@/views/components/SelectAlignment.vue'
import ItemList from "./ItemList.vue";
import UserSelectField from "./UserSelectField.vue";
import { addOkr, upDateOkr } from '@/api/modules/created'
import { useMessage } from "@/utils/messageAll"
import utils from "@/utils/utils";
import { UserStore } from '@/store/user'
import { GlobalStore } from '@/store'
import { AlertCircleOutline } from '@vicons/ionicons5'
import { dateRangeShortcuts } from "@/utils/datePresets"
import { useNarrow } from "@/utils/narrow"
import OkrSegment from '@/components/OkrSegment.vue'

const emit = defineEmits(['close', 'loadIng', 'submit'])

const departmentOwner = UserStore().auth().isDepartmentOwner


const message = useMessage()
const loadIng = ref(false)
const formRef = ref()
const formRefs = ref()
const selectAlignmentShow = ref(false)
const shortcuts = dateRangeShortcuts()
const narrow = useNarrow()

const props = defineProps({
    edit: {
        type: Boolean,
        default: false,
    },
    editData: {
        type: Object,
        default: {},
    },
})



const formValue = ref<any>({
    title: "",
    type: 1,
    priority: "P0",
    ascription: 1,
    visible_range: 1,
    time: null,
    align_objective: null,
    project_id: null,
})


const formKRValue = ref<any>([
    {
        title: null,
        time: null,
        confidence: null,
        participant: null,
        score: -1,
    },
])


//编辑
watch(() => props.edit, (newValue) => {
    if (newValue) {
        formValue.value = utils.cloneJSON(props.editData)
        formKRValue.value = utils.cloneJSON(props.editData.key_results)
        if (formValue.value.project_id == 0) formValue.value.project_id = null
        props.editData.key_results.map((item, index) => {
            formKRValue.value[index].time = [
                utils.TimeHandle(item.start_at),
                utils.TimeHandle(item.end_at, 1),
            ]
            formKRValue.value[index].participant = item.participant.split(",").map(Number)
        })
        formValue.value.time = [
            utils.TimeHandle(props.editData.start_at),
            utils.TimeHandle(props.editData.end_at, 1),
        ]
    }
}, { immediate: true })

watch(() => formValue.value.type, (newValue) => {
    if (newValue) {
        formValue.value.type == 1 ? formValue.value.priority = 'P0' : formValue.value.priority = 'P2'
    }
})


const generalOptions = ref([
    { label: $t('全公司'), value: 1 },
    { label: $t('仅相关成员'), value: 2 },
    { label: $t('仅部门成员'), value: 3 },
])

const rules = <any>{
    title: {
        required: true,
        message: $t('请输入目标'),
        trigger: ['input']
    },
    type: {
        type: 'number',
        required: true,
        trigger: 'change',
        message: $t('请选择类型')
    },
    priority: {
        required: true,
        trigger: 'change',
        message: $t('请选择优先级')
    },
    ascription: {
        type: 'number',
        required: true,
        trigger: 'change',
        message: $t('请选择归属')
    },
    time: {
        type: 'array',
        required: true,
        trigger: 'change',
        message: $t('请选择周期')
    }
}

const timeRule = <any>{
    title: {
        required: true,
        message: $t('请输入KR内容'),
        trigger: ['input']
    },
    time: {
        type: 'array',
        required: true,
        trigger: 'change',
        message: $t('请选择时间')
    }
}

const submitSelectAlignment = (e) => {
    formValue.value.align_objective = e
}


//提交
const handleSubmit = () => {
    formRef.value?.validate((errors) => {
        formRefs.value?.forEach(element => {
            element.validate((errors) => {
                if (errors) {
                    const errorList = (document as any).querySelectorAll('.n-form-item-feedback--error')
                    errorList[0].scrollIntoView({
                        block: 'center',
                        behavior: 'smooth',
                    })
                    return false;
                }
            }).catch(_ => { })
        });
        if (errors) {
            const errorList = (document as any).querySelectorAll('.n-form-item-feedback--error')
            errorList[0].scrollIntoView({
                block: 'center',
                behavior: 'smooth',
            })
            return false
        };
        const keyResults = []
        for (let index = 0; index < formKRValue.value.length; index++) {
            if (!formKRValue.value[index].title || !formKRValue.value[index].time) return
            keyResults.push({
                id: formKRValue.value[index].id || 0,
                title: formKRValue.value[index].title,
                confidence: formKRValue.value[index].confidence == null ? 0 : formKRValue.value[index].confidence,
                participant: formKRValue.value[index].participant == null ? "" : formKRValue.value[index].participant.join(','),
                start_at: utils.TimeHandle(formKRValue.value[index].time[0]),
                end_at: utils.TimeHandle(formKRValue.value[index].time[1], 1),
            })
        }
        const upData = {
            id: 0,
            title: formValue.value.title,
            type: formValue.value.type,
            priority: formValue.value.priority,
            ascription: formValue.value.ascription,
            visible_range: formValue.value.visible_range,
            start_at: utils.TimeHandle(formValue.value.time[0]),
            end_at: utils.TimeHandle(formValue.value.time[1], 1),
            align_objective: formValue.value.align_objective == null ? "" : formValue.value.align_objective.join(','),
            project_id: formValue.value.project_id == null ? 0 : formValue.value.project_id,
            key_results: keyResults,
        }
        loadIng.value = true
        emit('loadIng', loadIng.value)
        if (props.edit) {
            upData.id = formValue.value.id
            upDateOkr(upData)
                .then(({ msg }) => {
                    message.success($t('修改成功'))
                    GlobalStore().markOkrSaved(formValue.value.id)
                    emit('close', 2, formValue.value.id)
                    emit('submit')
                })
                .catch(({ msg }) => {
                    message.error(msg)
                })
                .finally(() => {
                    loadIng.value = false
                    emit('loadIng', loadIng.value)
                })
        } else {
            addOkr(upData)
                .then(({ msg }) => {
                    message.success($t('添加成功'))
                    emit('close', 1)
                    emit('submit')
                })
                .catch(({ msg }) => {
                    message.error(msg)
                })
                .finally(() => {
                    loadIng.value = false
                    emit('loadIng', loadIng.value)
                })
        }

    }).catch(_ => { })
}

// 清除数据
const handleClear = () => {
    formValue.value = {
        title: "",
        type: 1,
        priority: "P0",
        ascription: 1,
        visible_range: 1,
        time: null,
        align_objective: null,
        project_id: null,
    }

    formKRValue.value = [
        {
            title: null,
            time: null,
            confidence: null,
            participant: null,
            score: -1,
        },
    ]
}

//  添加kr
const handleAddKr = () => {
    formKRValue.value.push(
        {
            title: null,
            time: null,
            confidence: null,
            participant: null,
            score: -1,
        },
    )
}

// 删除kr
const handleRemoveKr = (index) => {
    if (formKRValue.value.length == 1) return message.warning($t('至少需要一个KR！'))
    formKRValue.value.splice(index, 1)
}

// 对齐目标
const handleGoal = () => {
    selectAlignmentShow.value = true
}

// 关闭Drawer
const closeDrawer = () => {
    handleClear()
    emit('close')
}

// 显示
const showDrawer = () => {

}

// 卸载
window.addEventListener('apps-unmount', function () {
    closeDrawer()
})

onBeforeUnmount(() => {
    closeDrawer()
})

onMounted(() => {
    nextTick(() => {
        //判断初始化归属
        if (!departmentOwner.value) {
            formValue.value.ascription = 2
        }
    })
})

defineExpose({
    handleSubmit,
    closeDrawer,
    showDrawer,
})
</script>

<style>
.popover-tips {
    @apply bg-[linear-gradient(180deg,#FFFFFF_0%,#FFFAE9_100%)] !p-24;
}
</style>

<style lang="less" scoped>
:deep(.okr-user-selects) {
    @apply w-full bg-none border-none !important;
}
</style>
