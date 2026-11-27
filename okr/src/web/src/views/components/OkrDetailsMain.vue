<template>
    <div
        class="md:min-h-[640px] flex flex-col h-full md:flex-row max-md:fixed max-md:inset-0 max-md:bg-canvas max-md:pb-16 max-md:overflow-auto"
        :class="single ? [] : ['md:max-h-[640px]', 'md:h-auto']">


        <img v-if="detailData.completed == '1'" class="absolute right-[64px] top-[100px] block md:hidden z-[10] pointer-events-none" src="@/assets/images/icon/complete.png" />

        <!-- 手机顶栏：返回｜目标详情｜编辑、更多，与胶囊同一条中线，右边让出胶囊 -->
        <div class="okr-detail-bar md:hidden">
            <button v-if="!single" class="okr-detail-bar-btn" type="button" @click="closeModal">
                <n-icon size="22" :component="ChevronBack" />
            </button>
            <span class="okr-detail-bar-title" :class="{ 'pl-8': single }">{{ $t('目标详情') }}</span>
            <button v-if="canEdit" class="okr-detail-bar-btn" type="button" @click="handleEdit">
                <i class="okrfont text-18">&#xe779;</i>
            </button>
            <n-popover placement="bottom-end" :show="showPopover" trigger="manual" @clickoutside="handleClosePopover(1)">
                <template #trigger>
                    <button class="okr-detail-bar-btn" type="button" @click="showPopover = !showPopover">
                        <n-icon size="20" :component="EllipsisHorizontal" />
                    </button>
                </template>
                <div class="flex flex-col">
                    <p class="py-8" @click="handleFollowOkr"> {{ detailData.is_follow ? $t('取消关注') : $t('关注目标') }}</p>
                    <p class="py-8" @click="handleCancel" v-if="detailData.completed == '0'"> {{ detailData.canceled == '0' ? $t('取消目标') : $t('重启目标') }}</p>
                    <p class="py-8" @click="handleWarningShow(2)"> {{ detailData.status == '1' ? $t('还原归档') : $t('归档') }}</p>
                    <p class="py-8" @click="handleWarningShow(1)"> {{ $t('删除') }}</p>
                </div>
            </n-popover>
        </div>

        <div class="md:flex-1 flex flex-col relative md:overflow-hidden px-16 pt-8 md:pt-0 md:px-0">
            <div class="flex max-md:hidden min-h-[44px] items-center justify-between pb-[15px] border-solid border-0 border-b-[1px] border-separator relative md:mr-24">
                <div class="flex items-center gap-4">
                    <n-popover class="okr-more-button-popover hidden md:flex" placement="bottom" :show="showPopover" trigger="manual" @clickoutside="handleClosePopover(1)" raw :show-arrow="true">
                        <template #trigger>
                            <div @click="showPopover = !showPopover">
                                <div v-if="detailData.completed == '0' && detailData.canceled == '0'" class="flex items-center justify-center w-[16px] h-[16px] overflow-hidden rounded-full border-[1px] border-solid cursor-pointer" :class="detailData.completed == '0' ? 'border-text-3' : 'border-brand bg-brand'"></div>
                                <div v-if="detailData.completed == '1' || detailData.canceled == '1'" class="flex items-center justify-center w-[16px] h-[16px] overflow-hidden rounded-full border-[1px] border-solid cursor-pointer" :class="detailData.completed == '0' && detailData.canceled == '0' ? 'border-text-3' : 'border-brand bg-brand'">
                                    <n-icon v-if="detailData.completed == '1' || detailData.canceled == '1'" :class="detailData.completed == '0' && detailData.canceled == '0' ? 'text-text-3' : ' text-white'" size="14" :component="CheckmarkSharp" />
                                </div>
                            </div>
                        </template>
                        <div class="flex flex-col">
                            <p v-if="detailData.completed == '0'" @click="handleCancel">{{ detailData.canceled == '0' ? $t('取消目标') : $t('重启目标') }}</p>
                            <p @click="handleFollowOkr"> {{ $t('关注目标') }}</p>
                            <p @click="handleWarningShow(2)"> {{ detailData.status == '1' ? $t('还原归档') : $t('归档') }}</p>
                            <p @click="handleWarningShow(1)"> {{ $t('删除') }}</p>
                        </div>
                    </n-popover>

                    <n-tag v-if="detailData.canceled == '1'" type="success">{{ $t('已取消') }} </n-tag>
                    <n-tag v-if="detailData.completed == '1'" type="success">{{ $t('已完成') }}</n-tag>
                    <n-tag v-if="detailData.status == '1'">{{ $t('已归档') }}</n-tag>
                    <p class="flex items-center text-text-2 opacity-50 text-14">{{ detailData.type == "1" ? $t('承诺型') : $t('挑战性') }} / {{ detailData.ascription == "2" ? $t('个人') : $t('部门') }}</p>
                </div>
                <div class="flex items-center gap-6">
                    <i v-if="canEdit" class="okrfont icon-title text-text-3" @click="handleEdit">&#xe779;</i>

                    <div v-if="detailData.score > -1" class="flex items-center cursor-pointer">
                        <img class="mr-8" :src="utils.apiUrl(fenSvg)" />
                        <p class=" text-foreground text-12">{{ detailData.score }}{{ $t('分') }}</p>
                    </div>
                    <n-popover class="okr-more-button-popover" placement="bottom" :show="showMorePopover" trigger="manual" @clickoutside="handleClosePopover(2)" raw :show-arrow="true">
                        <template #trigger>
                            <i @click="showMorePopover = !showMorePopover" class="ivu-icon ivu-icon-ios-more cursor-pointer text-text-3 text-[25px]"></i>
                        </template>
                        <div class="flex flex-col">
                            <p v-if="detailData.completed == '0'" @click="handleCancel">{{ detailData.canceled == '0' ? $t('取消目标') : $t('重启目标') }}</p>
                            <p @click="handleFollowOkr"> {{ detailData.is_follow ? $t('取消关注') : $t('关注目标') }}</p>
                            <p @click="handleWarningShow(2)"> {{ detailData.status == '1' ? $t('还原归档') : $t('归档') }}</p>
                            <p @click="handleWarningShow(1)"> {{ $t('删除') }}</p>
                        </div>
                    </n-popover>

                </div>
                <img v-if="detailData.completed == '1'" class="absolute right-24 -bottom-[50px] z-[10]" src="@/assets/images/icon/complete.png" />
            </div>

            <n-scrollbar ref="scrollbarRef" class="left-scrollbar">
                <div class="md:mr-24">
                    <h3 id="detailTop" class="relative text-foreground mt-[24px] max-md:mt-[8px] max-md:mr-[104px] break-all text-18 md:text-24 leading-[1.4] font-medium md:min-h-[40px]">
                        <span v-if="detailData.priority" class="okr-detail-priority" :class="pStatus(detailData.priority)">{{ detailData.priority }}</span>{{ detailData.title }}
                    </h3>
                    <div class="mt-16 md:mt-24 flex flex-col gap-4">
                        <div class="flex items-center">
                            <p class="flex items-center w-[115px]">
                                <i v-if="detailData.ascription == '2'" class="okrfont icon-item text-text-4">&#xe6e4;</i>
                                <i v-else class="okrfont icon-item text-text-4">&#xe682;</i>
                                <span class="text-text-4 text-[14px]"> {{ detailData.ascription == "2" ? $t('负责人') : $t('部门') }}</span>
                            </p>
                            <p class="flex-1 text-text-2 text-14">{{ detailData.alias && detailData.alias.join(',') }}</p>
                        </div>


                        <div class="flex md:items-center">
                            <p class="flex md:items-center w-[115px]">
                                <i class="okrfont icon-item text-text-4 -mt-2">&#xe6e8;</i>
                                <span class="text-text-4 text-[14px]">{{ $t('起止时间') }}</span>
                            </p>
                            <div class="flex-1 text-text-2 text-14 flex  md:items-center flex-col md:flex-row">
                                <div v-if="detailData.start_at">{{ utils.GoDate(detailData.start_at || 0) }} ~ {{utils.GoDate(detailData.end_at || 0) }}</div>
                                <div v-if="detailData.completed == '0' && detailData.canceled == '0' && detailData.end_at">
                                    <n-tag class="md:ml-6 mt-4 md:mt-0" v-if="within24Hours(detailData.end_at)" type="info"><i class="okrfont text-14 mr-4">&#xe71d;</i>{{ expiresFormat(detailData.end_at) }}</n-tag>
                                    <n-tag class="ml-6" v-if="isOverdue(detailData)" type="error">{{ $t('超期未完成') }}</n-tag>
                                </div>
                            </div>
                        </div>

                        <div class="flex items-center max-md:hidden">
                            <p class="flex items-center w-[115px]">
                                <i class="okrfont icon-item text-text-4">&#xe6ec;</i>
                                <span class="text-text-4 text-[14px]">{{ $t('优先级') }}</span>
                            </p>
                            <span class="span h-[16px]" :class="pStatus(detailData.priority)">{{ detailData.priority}}</span>
                        </div>

                        <div class="flex md:hidden items-center" v-if="detailData.score > -1">
                            <p class="flex items-center w-[115px]">
                                <img class="mr-6" :src="utils.apiUrl(fenSvg)" />
                                <span class="text-text-4 text-[14px] opacity-50">{{ $t('评分') }}</span>
                            </p>
                            <p class="flex-1 text-text-2 text-14">
                                {{ detailData.score }}{{ $t('分') }}
                            </p>
                        </div>
                    </div>

                    <h4 class="hidden md:block text-text-2 text-16 font-medium mt-36">KR</h4>

                    <div class="hidden md:flex flex-col mt-20 gap-4 min-h-[60px]">
                        <div class="flex flex-col" v-for="(item, index) in detailData.key_results">
                            <div class="flex items-start">
                                <span class=" text-primary-text text-12 leading-[20px] mr-8 shrink-0">KR{{ index + 1}}</span>
                                <h4 class=" text-text-2 text-14 font-normal leading-[20px]">{{ item.title }}</h4>
                            </div>
                            <div class="flex items-center justify-between mt-4">
                                <div class="flex items-center mr-24">
                                    <div class="flex items-start gap-2 max-w-[104px] h-[26px] overflow-hidden">
                                        <div v-if="inDooTask && detailData.completed == '0' && detailData.canceled == '0' || item.participant != ''" class="relative">
                                            <UserSelectField
                                                class="relative z-[1]"
                                                :value="participantIds(item)"
                                                :title="$t('选择参与人')"
                                                :avatar-size="20"
                                                :disabled="participantDisabled(item)"
                                                @change="(ids) => onParticipantChange(item, index, ids)" />
                                        </div>
                                    </div>
                                    <div v-if="item.participant.split(',').length > 4" class="w-[20px] h-[20px] rounded-full bg-brand flex items-center justify-center text-white text-12 ">
                                        <span class="scale-[0.8333] origin-center whitespace-nowrap">+{{item.participant.split(',').length - 4 }}</span>
                                    </div>

                                    <template v-if="!isOverdue(item) || detailData.completed == '1' || detailData.canceled == '1' || detailData.completed == '0' || detailData.canceled == '0'">
                                        <i class="okrfont mr-4 text-12 ml-24 text-text-3">&#xe6e8;</i>
                                        <p class="flex-1 text-text-2 text-12 min-w-[140px] opacity-50 shrink-0 leading-[18px]">
                                            {{utils.GoDate(item.start_at || 0) }} ~{{ utils.GoDate(item.end_at || 0) }}
                                        </p>
                                    </template>

                                    <template v-if="expiresFormat(item.end_at) && detailData.completed == '0' && detailData.canceled == '0'">
                                        <i class="okrfont mr-4 text-12 ml-24" :class="isOverdue(item) ? 'text-danger-text' : ''">&#xe6e8;</i>
                                        <p class="whitespace-nowrap" :class="isOverdue(item) ? 'text-danger-text text-12' : ''">{{expiresFormat(item.end_at) }}</p>
                                    </template>
                                </div>
                                <div class="flex items-center  shrink-0 min-w-[200px]">
                                    <div class="flex items-center cursor-pointer min-w-[55px] justify-start flex-1" @click="handleSchedule(item.id, item.progress, item.progress_status, item.score)">
                                        <n-progress class="-mt-10 mr-[6px]" style="width: 15px; " type="circle" :show-indicator="false" :offset-degree="180" :stroke-width="15" :color="colorStatus(item.progress_status)" status="success" :percentage="item.progress" />
                                        <p class="text-text-2 opacity-50 text-12">{{ item.progress }}%</p>
                                    </div>
                                    <div v-if="item.confidence == '0'" class="flex items-center cursor-pointer min-w-[55px] justify-start flex-1" @click="handleConfidence(item.id, item.confidence, item.score)">
                                        <i class="okrfont mr-6 text-16 text-text-3">&#xe67c;</i>
                                        <p class="text-text-2 opacity-50 text-12">{{ $t('信心') }}</p>
                                    </div>
                                    <div v-else class="flex items-center cursor-pointer min-w-[55px] justify-start flex-1" @click="handleConfidence(item.id, item.confidence, item.score)">
                                        <i class="okrfont mr-6 text-16 text-[#FFA25A]">&#xe674;</i>
                                        <p class="text-text-2 opacity-50 text-12">{{ item.confidence }}</p>
                                    </div>

                                    <n-tooltip trigger="hover" v-if="item.kr_score == '0'" :disabled="item.score == -1">
                                        <template #trigger>
                                            <div class="flex items-center cursor-pointer min-w-[55px] justify-start flex-1" @click="handleMark(item.id, item.score, item.superior_score, item.progress, item.can_owner_update_score, item.can_superior_update_score)">
                                                <i class="okrfont mr-6 text-16 text-text-3">&#xe67d;</i>
                                                <p class="text-text-2 opacity-50 text-12">{{ $t('评分') }}</p>
                                            </div>
                                        </template>
                                        <div>
                                            <div class="flex items-center ">
                                                <p class=" text-12 text-white">{{ $t('负责人自评分数：') }}<span class=" text-primary-text">{{ item.score }}</span></p>
                                            </div>
                                        </div>
                                    </n-tooltip>
                                    <n-tooltip trigger="hover" v-else>
                                        <template #trigger>
                                            <div class="flex items-center cursor-pointer min-w-[55px] justify-start flex-1" @click="handleMark(item.id, item.score, item.superior_score, item.progress, item.can_owner_update_score, item.can_superior_update_score)">
                                                <img class="mr-6 -mt-2" :src="utils.apiUrl(fenSvg)" />
                                                <p class="text-text-2 opacity-50 text-12">{{ item.kr_score }}{{ $t('分') }}
                                                </p>
                                            </div>
                                        </template>
                                        <div>
                                            <div class="flex items-center gap-[36px]">
                                                <p class=" text-12 text-white">{{ $t('负责人自评分数：') }}<span class=" text-primary-text">{{ item.score }}</span></p>
                                                <p class=" text-12 text-white">{{ $t('上级评分分数：') }}<span class=" text-primary-text">{{ item.superior_score }}</span></p>
                                            </div>
                                        </div>
                                    </n-tooltip>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="hidden md:block border-solid border-0 border-b-[1px] border-separator my-36"></div>

                    <h4 class="hidden md:block text-text-2 text-16 font-medium mb-12">
                        {{ $t('对齐目标') }}
                        <i v-if="detailData.canceled == '0' && detailData.completed == '0' && userInfo.userid == detailData.userid" class="okrfont text-16 cursor-pointer text-text-3" @click="() => { selectAlignmentShow = true }">&#xe779;</i>
                    </h4>

                    <div class="pb-[28px] w-full overflow-hidden hidden md:block">
                        <AlignTarget
                            ref="AlignTargetRef"
                            :value="props.show"
                            :id="props.id"
                            :progressShow="true"
                            :userid="detailData.userid"
                            :cancelShow="detailData.canceled == '0' && detailData.completed == '0' && userInfo.userid == detailData.userid"
                            @unalign="handleUnalign"
                            @openDetail="openDetail"/>
                    </div>

                </div>
            </n-scrollbar>
        </div>

        <div class="md:min-w-[35.8%] relative flex flex-col flex-1 md:flex-initial border-solid border-0 md:border-l-[1px] border-separator ">
            <div class="flex items-center justify-between gap-12 pt-20 pb-4 px-16 md:pt-0 md:pb-0 md:px-0 md:ml-24 min-h-[44px]">
                <OkrSegment :block="narrow" :value="navActive" :options="navOptions" @update:value="handleNav" />
                <i v-if="!single" class="okrfont text-16 cursor-pointer text-text-3 hidden md:block n-close" @click="closeModal">&#xe6e5;</i>
            </div>
            <div class="flex-auto relative">
                <div class="md:absolute md:top-[24px] md:bottom-0 md:left-0 md:right-0">
                    <div class="text-center  mt-16 md:mt-0 px-16 md:px-0" v-if="navActive == 3">
                        <div class="flex md:hidden flex-col gap-3 min-h-[60px]">
                            <div class="flex flex-col bg-block px-16 pt-24 rounded-2xl" v-for="(item, index) in detailData.key_results">
                                <div class="flex items-center">
                                    <h4 class=" text-text-2 text-14 font-normal text-left break-all">{{ item.title }}</h4>
                                </div>
                                <div class="flex flex-col justify-between mt-12">
                                    <div class="flex items-center justify-between">
                                        <div class="flex items-center">
                                            <div class="flex items-start gap-2 max-w-[104px] h-[26px] overflow-hidden">
                                                <div v-if="inDooTask && detailData.completed == '0' && detailData.canceled == '0'" class="relative">
                                                    <UserSelectField
                                                        class="relative z-[1]"
                                                        :value="participantIds(item)"
                                                        :title="$t('选择参与人')"
                                                        :avatar-size="20"
                                                        :disabled="participantDisabled(item)"
                                                        @change="(ids) => onParticipantChange(item, index, ids)" />
                                                </div>
                                            </div>
                                            <div v-if="item.participant.split(',').length > 4" class="w-[20px] h-[20px] rounded-full bg-brand flex items-center justify-center text-white text-12 " :class="item.participant.split(',').length == 4 ? 'ml-6' : ''">
                                                <span class="scale-[0.8333] origin-center whitespace-nowrap">+{{item.participant.split(',').length - 4 }}</span>
                                            </div>
                                        </div>
                                        <div class="flex items-center" v-if="!expiresFormat(item.end_at) || detailData.completed == '1' || detailData.canceled == '1'">
                                            <i class="okrfont text-12 mr-4 text-text-3">&#xe6e8;</i>
                                            <p class="flex-1 text-text-2 text-12  shrink-0">{{ utils.GoDate(item.end_at|| 0) }}
                                            </p>
                                        </div>
                                        <div class="flex items-center" v-if="expiresFormat(item.end_at) && detailData.completed == '0' && detailData.canceled == '0'">
                                            <i class="okrfont text-12 mr-4 text-danger-text">&#xe6e8;</i>
                                            <p class="flex-1 text-danger-text text-12  shrink-0">{{ expiresFormat(item.end_at) }}
                                            </p>
                                        </div>
                                    </div>
                                    <div class="flex mt-16 py-8 shrink-0 border-solid border-0 border-t-[1px] border-separator">
                                        <div class="flex items-center justify-center cursor-pointer flex-1 border-solid border-0 border-r-[1px] border-separator" @click="handleSchedule(item.id, item.progress, item.progress_status, item.score)">
                                            <n-progress class="-mt-7 mr-[6px]" style="width: 16px; " type="circle" :show-indicator="false" :offset-degree="180" :stroke-width="15" :color="colorStatus(item.progress_status)" status="success" :percentage="item.progress" />
                                            <p class="text-text-2 opacity-50 text-12">{{ item.progress }}%</p>
                                        </div>
                                        <div v-if="item.confidence == '0'" class="flex flex-1 items-center justify-center cursor-pointer border-solid border-0 border-r-[1px] border-separator" @click="handleConfidence(item.id, item.confidence, item.score)">
                                            <i class="okrfont mr-6 text-16 text-text-3">&#xe67c;</i>
                                            <p class="text-text-2 opacity-50 text-12">{{ $t('信心') }}</p>
                                        </div>
                                        <div v-else class="flex flex-1 items-center justify-center cursor-pointer border-solid border-0 border-r-[1px] border-separator" @click="handleConfidence(item.id, item.confidence, item.score)">
                                            <i class="okrfont mr-6 text-16 text-[#FFA25A]">&#xe674;</i>
                                            <p class="text-text-2 opacity-50 text-12">{{ item.confidence }}</p>
                                        </div>
                                        <div v-if="item.kr_score == '0'" class="flex flex-1 items-center justify-center cursor-pointer" @click="handleMark(item.id, item.score, item.superior_score, item.progress, item.can_owner_update_score, item.can_superior_update_score)">
                                            <i class="okrfont mr-6 text-16 text-text-3">&#xe67d;</i>
                                            <p class="text-text-2 opacity-50 text-12">{{ $t('评分') }}</p>
                                        </div>
                                        <div v-else class="flex flex-1 items-center justify-center cursor-pointer" @click="handleMark(item.id, item.score, item.superior_score, item.progress, item.can_owner_update_score, item.can_superior_update_score)">
                                            <img class="mr-6 -mt-2" :src="utils.apiUrl(fenSvg)" />
                                            <p class="text-text-2 opacity-50 text-12">{{ item.kr_score }}{{ $t('分') }}</p>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div class="overflow-hidden mt-24 md:mt-0 px-16 md:px-0 " v-if="navActive == 4">
                        <AlignTarget ref="AlignTargetRef" :value="props.show" :id="props.id" :progressShow="true" :cancelShow="detailData.canceled == '0' && detailData.completed == '0' && userInfo.userid == detailData.userid" @unalign="handleUnalign" @openDetail="openDetail">
                        </AlignTarget>
                    </div>
                    <div class="text-center flex-1 flex flex-col items-center justify-center gap-6 mt-16 md:mt-0" v-show="navActive == 0">
                        <span v-if="!inDooTask" class="text-text-2 text-14">{{ $t('子应用无法加载') }}</span>
                        <template v-else>
                            <span class="text-text-2 text-14">{{ $t('讨论在主程序会话中进行') }}</span>
                            <n-button type="primary" ghost :disabled="!detailData.dialog_id" @click="openComment">
                                {{ $t('打开讨论') }}
                            </n-button>
                        </template>
                    </div>
                    <n-scrollbar class="mt-16 md:mt-0 px-16 md:px-0" v-if="navActive == 1" :on-scroll="onScrollLogList">
                        <div class="flex text-start mb-[24px] md:pl-24 pr-[10px] " v-for="item in logList" v-if="logList.length">
                            <userAvatar :userUrl="(item.user_avatar || '').replace(':///', globalStore.baseUrl + '/')" :disable="item.user_disable_at"></userAvatar>
                            <div class="flex flex-col gap-3">
                                <p class="text-14 leading-[16px]"><span :class="item.user_disable_at != '' ? ' opacity-80 line-through text-text-2' : 'text-primary-text'">{{item.user_nickname }}</span>
                                <span class="text-12 text-text-2 opacity-60 ml-8">{{utils.GoDateHMS(item.created_at)}}</span></p>
                                <h4 class="text-14 leading-[18px] text-foreground font-normal"> <span class=" font-normal">{{ item.content }}</span></h4>
                            </div>
                        </div>
                        <p v-else-if="!loadIngR" class="text-12 mt-20 text-center text-text-3">{{ $t('暂无动态') }}</p>
                        <p @click="nextLogList" v-if="logListLastPage > logListPage" class="text-12 mt-20 mb-20 text-center block md:hidden text-text-3">{{ $t('点击加载更多') }}</p>
                    </n-scrollbar>
                    <n-scrollbar class="mt-16 md:mt-0 px-16 md:px-0" v-if="navActive == 2">
                        <div class="md:pl-24 pr-[10px]">
                            <p class="cursor-pointer mb-20" v-if="userInfo.userid == detailData.userid && detailData.status == '0'" :class="detailData.score < 0 ? 'text-text-2 opacity-50' : 'text-primary-text'" @click="handleAddMultiple"> <i class="okrfont mr-4 text-16 ">&#xe6f2;</i><span class="text-14">{{ $t('添加复盘') }}</span></p>
                            <div class="flex flex-col gap-3" v-if="replayList.length">
                                <div class="flex items-center justify-between cursor-pointer" v-for="item in replayList" @click="handleCheckMultiple(item.id)">
                                    <h4 class="text-14 text-text-2 font-normal">{{ $t('复盘') }} ( {{utils.GoDate(item.created_at) }})</h4>
                                    <p class="text-12 text-text-2 opacity-60">{{ utils.GoDateHMS(item.created_at) }}</p>
                                </div>
                            </div>
                            <p v-if="replayList.length == 0 && !loadIngR && !(userInfo.userid == detailData.userid && detailData.status == '0')" class="text-14 mt-20 mb-20 text-center text-text-3">{{ $t('暂无数据') }}</p>
                            <p @click="nextReplayList" v-if="replayListLastPage > replayListPage && !loadIngR" class="text-12 mt-20 mb-20 text-center text-text-3">{{ $t('点击加载更多') }}</p>
                        </div>
                    </n-scrollbar>
                </div>
            </div>
            <div v-if="loadIngR" class="absolute top-[71px] bottom-[24px] left-0 right-0 z-10 bg-[color-mix(in_srgb,var(--overlay)_80%,transparent)] max-md:bg-[color-mix(in_srgb,var(--canvas)_80%,transparent)] flex-1 flex justify-center items-center">
                <n-spin size="small" />
            </div>
        </div>

        <div style="height:var(--navigation-bar-height,0)"></div>

    </div>

    <!-- 对齐目标 -->
    <SelectAlignment
        :value="selectAlignmentShow"
        :editData="detailData.align_objective"
        @close="() => { selectAlignmentShow = false }"
        @submit="submitSelectAlignment"/>

    <!-- 更新进度   -->
    <DegreeOfCompletion
        v-model:show="degreeOfCompletionShow"
        :id="degreeOfCompletionId"
        :progress="degreeOfCompletionProgress"
        :progress_status="degreeOfCompletionProgressStatus"
        @close="handleCloseDedree"/>

    <!-- 更新信心 -->
    <Confidences
        :id="confidencesId"
        :confidence="confidence"
        v-model:show="confidenceShow"
        @close="handleCloseConfidenes"/>

    <!-- 更新评分 -->
    <MarkVue
        v-model:show="markShow"
        :id="markId"
        :score="score"
        :superior_score="superiorScore"
        :inputShow="inputShow"
        :canOwnerUpdateScore="canOwnerUpdateScore"
        :canSuperiorUpdateScore="canSuperiorUpdateScore"
        :userid="detailData.userid"
        :superiorUser="superiorUser"
        @close="handleCloseMarks"/>

    <!-- 强提示 -->
    <TipsModal
        :show="showModal"
        :color="tipsColor"
        :icon="tipsIcon"
        :tipsClose="tipsClose"
        :content="tipsContent"
        @close="handleTipsClose"
        @reset="handleTipsreset"/>

    <!-- 提示窗 -->
    <WarningPopup
        v-model:show="WarningShow"
        :title="OTitle"
        :content="OContent"
        @submit="handleSubmit"
        @close="WarningShow = false"/>
</template>

<script setup lang="ts">
import { CheckmarkSharp, ChevronBack, EllipsisHorizontal } from '@vicons/ionicons5'
import OkrSegment from '@/components/OkrSegment.vue'
import { useNarrow } from '@/utils/narrow'
import { getOkrDetail, okrFollow, getLogList, getReplayList, okrCancel, alignUpdate, participantUpdate, okrArchive, okrDelete, okrArchiveRestore } from '@/api/modules/okrList'
import AlignTarget from "@/views/components/AlignTarget.vue";
import utils from '@/utils/utils';
import { useMessage } from "@/utils/messageAll"
import SelectAlignment from '@/views/components/SelectAlignment.vue'
import DegreeOfCompletion from '@/views/components/DegreeOfCompletion.vue'
import Confidences from '@/views/components/Confidences.vue';
import MarkVue from '@/views/components/Marks.vue';
import TipsModal from '@/views/components/TipsModal.vue';
import WarningPopup from '@/views/components/WarningPopup.vue';
import userAvatar from './userAvatar.vue';

import { GlobalStore } from '@/store';
import { UserStore } from '@/store/user'
import webTs from '@/utils/web';
import fenSvg from '@/assets/images/icon/fen.svg';
import { openDialog } from "@dootask/tools"
import { useHostedFlag } from "@/utils/dootask"
import UserSelectField from "./UserSelectField.vue"

// 在 DooTask 里才能使用它的选人、打开会话能力
const inDooTask = useHostedFlag()

const userInfo = UserStore().info
const canEdit = computed(() => detailData.value.canceled == '0' && detailData.value.completed == '0' && userInfo.userid == detailData.value.userid)
const globalStore = GlobalStore()
const navActive = ref(0)
const narrow = useNarrow()
// 窄屏没有左栏，KR 和对齐也放进页签
const navOptions = computed(() => [
    ...(narrow.value ? [{ label: 'KR', value: 3 }, { label: $t('对齐'), value: 4 }] : []),
    { label: $t('评论'), value: 0 },
    { label: $t('动态'), value: 1 },
    { label: $t('复盘'), value: 2 },
])
const loadIng = ref(false)
const loadIngR = ref(false)
const showPopover = ref(false)
const showMorePopover = ref(false)
const detailData = ref<any>({})
const message = useMessage()
const showModal = ref(false)
const tipsContent = ref('')
const tipsColor = ref('text-danger-text')
const tipsIcon = ref(1)
const tipsClose = ref(0)
const scrollbarRef = ref(null)

const WarningShow = ref(false);
const OTitle = ref('');
const OContent = ref('');
const OType = ref(0);

const logListPage = ref(1)
const logListLastPage = ref(99999)
const logList = ref<any>([])

const replayListPage = ref(1)
const replayListLastPage = ref(99999)
const replayList = ref([])


const selectAlignmentShow = ref(false)
const AlignTargetRef = ref(null)

const degreeOfCompletionShow = ref(false)
const degreeOfCompletionId = ref(0)
const degreeOfCompletionProgress = ref(0)
const degreeOfCompletionProgressStatus = ref(0)

const confidenceShow = ref(false)
const confidencesId = ref(0)
const confidence = ref(0)

const markShow = ref(false)
const markId = ref(0)
const openMarkId = ref(0)
const score = ref(0)
const superiorScore = ref(0)
const superiorUser = ref(0)
const inputShow = ref(false)
const canOwnerUpdateScore = ref(false)
const canSuperiorUpdateScore = ref(false)

const nowInterval = ref<any>(null)
const nowTime = ref(0)


const emit = defineEmits(['close', 'edit', 'upData', 'isFollow', 'canceled', 'getList', 'openDetail', 'getDetail'])

const props = defineProps({
    show: {
        type: Boolean,
        default: false,
    },
    single: {
        type: Boolean,
        default: false,
    },
    id: {
        type: Number,
        default: 0,
    },
})

// 明细
const getDetail = (type) => {
    if (type == 'first') loadIng.value = true
    getOkrDetail({
        id: props.id,
    }).then(({ data }) => {
        detailData.value = type == 'first' ? data : {}
        if (type != 'first') {
            nextTick(() => {
                detailData.value = data
                emit('isFollow', detailData.value.is_follow)
                emit('getDetail', detailData.value)
                emit('canceled', detailData.value.canceled)
                if (navActive.value == 2) {
                    replayListPage.value = 1
                    replayList.value = []
                    handleGetReplayList()
                }
                if (type == 'openMark') {
                    detailData.value.key_results.map((item) => {
                        if (item.id == openMarkId.value) {
                            handleMark(item.id, item.score, item.superior_score, item.progress, item.can_owner_update_score, item.can_superior_update_score)
                        }
                    })
                    openMarkId.value = 0
                }
            })
        } else {
            emit('isFollow', detailData.value.is_follow)
            emit('getDetail', detailData.value)
            emit('canceled', detailData.value.canceled)
            if (navActive.value == 2) {
                replayListPage.value = 1
                replayList.value = []
                handleGetReplayList()
            }
        }
    })
        .catch(({ msg }) => {
            tipsContent.value = msg
            tipsColor.value = 'text-warning'
            tipsIcon.value = 2
            tipsClose.value = 1
            showModal.value = true

        })
        .finally(() => {
            if (type == 'first') loadIng.value = false
        })
}

// 关注
const handleFollowOkr = () => {
    loadIng.value = true
    showPopover.value = false
    showMorePopover.value = false
    okrFollow({
        id: detailData.value.id,
    }).then(({ msg }) => {
        message.success($t('操作成功'))
        emit('upData', detailData.value.id)
        getDetail('')
    })
        .catch(({ msg }) => {
            message.error(msg)
        })
        .finally(() => {
            loadIng.value = false
        })
}



//
const handleNav = (index) => {
    navActive.value = index
    if (navActive.value == 1) {
        logListPage.value = 1
        logList.value = []
        handleGetLogList()
    }
    if (navActive.value == 2) {
        replayListPage.value = 1
        replayList.value = []
        handleGetReplayList()
    }
}

// 日志下一页
const onScrollLogList = (e) => {
    if (e.target.scrollTop + e.target.offsetHeight + 10 >= e.target.scrollHeight) {
        // 重新请求数据
        if (!loadIngR.value) {
            logListPage.value++
            handleGetLogList()
        }
    }
}

// 日志下一页
const nextLogList = (e) => {
    if (!loadIngR.value) {
        logListPage.value++
        handleGetLogList()
    }
}

// 日志列表
const handleGetLogList = () => {
    if (logListLastPage.value >= logListPage.value) {
        loadIngR.value = true
        getLogList({
            id: detailData.value.id,
            page: logListPage.value,
            page_size: 10,
        }).then(({ data }) => {
            data.data.map(item => {
                if (item.content.includes('创建OKR')) {
                    item.content = $t('创建') + ' OKR'
                }
                if (item.content.includes('修改O目标标题')) {
                    item.content = $t('修改O目标标题') + ": " + item.records.title_change[0] + ' => ' + item.records.title_change[1]
                }
                if (item.content.includes('修改O目标周期')) {
                    item.content = $t('修改O目标周期') + ": " + item.records.time_change[0] + ' => ' + item.records.time_change[1]
                }
                if (item.content.includes('修改O目标状态')) {
                    item.content = $t('修改O目标状态') + ": " + $t(item.records.status_change[0]) + ' => ' + $t(item.records.status_change[1])
                }
                if (item.content.includes('修改对齐目标')) {
                    item.content = $t('修改对齐目标')
                }
                if (item.content.includes('OKR归档')) {
                    item.content = 'OKR ' + $t('归档')
                }
                if (item.content.includes('OKR取消归档')) {
                    item.content = 'OKR ' + $t('取消归档')
                }
                if (item.content.includes('重新分配负责人')) {
                    item.content = $t('重新分配负责人') + ": " + (item.records.user_change[0] || '-') + ' => ' + item.records.user_change[1]
                }
                if (item.content.includes('取消对齐目标')) {
                    let parent_title = ''
                    item.records.parent_title ? parent_title = ' => ' + item.records.parent_title : ''
                    item.content = $t('取消对齐目标') + ": " + item.records.title + parent_title
                }
                if (item.content.includes('修改KR标题')) {
                    item.content = $t('修改KR标题') + ": " + item.records.title_change[0] + ' => ' + item.records.title_change[1]
                }
                if (item.content.includes('修改KR周期')) {
                    item.content = $t('修改KR周期') + ": " + item.records.title + ' [ ' + item.records.time_change[0] + ' => ' + item.records.time_change[1] + ' ]'
                }
                if (item.content.includes('修改KR参与人')) {
                    item.content = $t('修改KR参与人') + ": " + item.records?.title
                }
                if (item.content.includes('修改KR进度')) {
                    item.content = $t('修改KR进度') + ": " + item.records.title + ' [ ' + item.records.progress_change[0] + '%' + ' => ' + item.records.progress_change[1] + '%' + ' ]'
                }
                if (item.content.includes('修改KR状态')) {
                    item.content = $t('修改KR状态') + ": " + item.records.title + ' [ ' + $t(item.records.progress_status_change[0]) + ' => ' + $t(item.records.progress_status_change[1]) + ' ]'
                }
                if (item.content.includes('修改KR信心指数')) {
                    item.content = $t('修改KR信心指数') + ": " + item.records.title + ' [ ' + item.records.confidence_change[0] + ' => ' + item.records.confidence_change[1] + ' ]'
                }
                if (item.content.includes('责任人打分')) {
                    item.content = $t('责任人打分') + ": " + item.records.title
                }
                if (item.content.includes('上级打分')) {
                    item.content = $t('上级打分') + ": " + item.records.title
                }
                if (item.content.includes('添加KR')) {
                    item.content = $t('添加') + " KR: " + item.records.title
                }
                if (item.content.includes('删除KR')) {
                    item.content = $t('删除') + " KR: " + item.records.title
                }
                logList.value.push(item)
            })


            logListLastPage.value = data.last_page
        })
            .catch(({ msg }) => {

            })
            .finally(() => {
                loadIngR.value = false
            })
    }
}

// 下一页
const nextReplayList = (e) => {
    // 重新请求数据
    if (!loadIng.value) {
        replayListPage.value++
        handleGetReplayList()
    }
}

// 复盘列表
const handleGetReplayList = () => {

    if (replayListLastPage.value >= replayListPage.value) {
        loadIngR.value = true
        getReplayList({
            id: detailData.value.id,
            page: replayListPage.value,
            page_size: 10,
        }).then(({ data }) => {
            (data.data || []).map(item => {
                replayList.value.push(item)
            })
            replayListLastPage.value = data.last_page
        })
            .catch(({ msg }) => {

            })
            .finally(() => {
                loadIngR.value = false
            })
    }
}

//编辑
const handleEdit = () => {
    emit('edit', utils.cloneJSON(detailData.value))
}

const closeModal = () => {
    emit('close')
}

//打开进度
const handleSchedule = (id, progress, progress_status, score) => {
    if (detailData.value.status == '1') {
        tipsContent.value = 'OKR ' + $t('已归档')
        showModal.value = true
        return
    }
    if (userInfo.userid != detailData.value.userid) {
        tipsContent.value = $t('仅限负责人操作')
        showModal.value = true
        return
    }
    if (score > -1) return message.error($t('KR已评分无法操作'))
    if (detailData.value.completed == '1') return message.error($t('O目标已完成无法操作'))
    if (detailData.value.canceled == '1') return message.error($t('O目标已取消无法操作'))
    degreeOfCompletionId.value = id
    degreeOfCompletionProgress.value = progress
    degreeOfCompletionProgressStatus.value = progress_status
    degreeOfCompletionShow.value = true
}

//关闭进度
const handleCloseDedree = (type, progress) => {
    if (type == 1) {
        if (progress == 100) {
            getDetail('openMark')
            openMarkId.value = degreeOfCompletionId.value
        } else {
            getDetail('')
        }
        AlignTargetRef.value.getList()
        emit('upData', detailData.value.id)
    }
    degreeOfCompletionId.value = 0
    degreeOfCompletionProgress.value = 0
    degreeOfCompletionProgressStatus.value = 0
    degreeOfCompletionShow.value = false
}

//打开信心
const handleConfidence = (id, confidences, score) => {
    if (detailData.value.status == '1') {
        tipsContent.value = 'OKR ' + $t('已归档')
        showModal.value = true
        return
    }
    if (userInfo.userid != detailData.value.userid) {
        tipsContent.value = $t('仅限负责人操作')
        showModal.value = true
        return
    }
    if (score > -1) return message.error($t('KR已评分无法操作'))
    if (detailData.value.completed == '1') return message.error($t('O目标已完成无法操作'))
    if (detailData.value.canceled == '1') return message.error($t('O目标已取消无法操作'))
    confidencesId.value = id
    confidence.value = confidences
    confidenceShow.value = true
}

//关闭信心
const handleCloseConfidenes = (type) => {
    confidencesId.value = 0
    confidence.value = 0
    confidenceShow.value = false
    if (type == 1) {
        getDetail('')
    }
}

//打开评分
const handleMark = (id, scores, superior_score, progress, can_owner_update_score, can_superior_update_score) => {
    if (detailData.value.status == '1') {
        tipsContent.value = 'OKR ' + $t('已归档')
        showModal.value = true
        return
    }
    if (userInfo.userid == detailData.value.userid || (detailData.value.superior_user?.indexOf(userInfo.userid) != -1 && detailData.value.superior_user?.indexOf(userInfo.userid) != undefined)) {
        if (detailData.value.canceled == '1') return message.error($t('O目标已取消无法操作'))
        if (progress < 100) return message.error($t('KR进度尚未达到100%'))
        if (scores < 0 && detailData.value.superior_user?.indexOf(userInfo.userid) != -1 && detailData.value.userid != userInfo.userid) return message.error($t('负责人未评分'))
        if (detailData.value.superior_user == null) return message.error($t('暂无上级'))
        markId.value = id
        score.value = scores
        superiorScore.value = superior_score
        canOwnerUpdateScore.value = can_owner_update_score
        canSuperiorUpdateScore.value = can_superior_update_score
        superiorUser.value = (detailData.value.superior_user[0] || 1)

        //自己评分的时候
        if (userInfo.userid == detailData.value.userid && scores < 0) {
            inputShow.value = true
        }
        //自己评完分的时候
        if (userInfo.userid == detailData.value.userid && scores > -1) {
            inputShow.value = false
        }
        //上级评分的时候
        if (detailData.value.superior_user?.indexOf(userInfo.userid) != -1 && superior_score < 0) {
            inputShow.value = true
        }
        //自己是负责人评完分的时候
        if (userInfo.userid == detailData.value.userid && scores > -1 && detailData.value.superior_user?.indexOf(userInfo.userid) != -1) {
            inputShow.value = false
        }
        //上级评完分的时候
        if (detailData.value.superior_user?.indexOf(userInfo.userid) != -1 && superior_score > -1) {
            inputShow.value = false
        }
        //评完分的时候
        if (scores > -1 && superior_score > -1) {
            inputShow.value = false
        }
        markShow.value = true
    } else {
        message.error($t('仅负责人和负责人上级可以操作！'))
    }
}

//关闭评分
const handleCloseMarks = (type) => {
    markId.value = 0
    score.value = 0
    superiorScore.value = 0
    markShow.value = false
    if (type == 1) {
        getDetail('')
    }
}

// 取消O
const handleCancel = () => {
    showPopover.value = false
    showMorePopover.value = false
    if (detailData.value.status == '1') {
        tipsContent.value = 'OKR ' + $t('已归档')
        showModal.value = true
        return
    }
    if (userInfo.userid != detailData.value.userid) {
        tipsContent.value = $t('仅限负责人操作')
        showModal.value = true
        showPopover.value = false
        showMorePopover.value = false
        return
    }
    loadIng.value = true
    okrCancel({
        id: detailData.value.id,
    }).then(({ msg }) => {
        message.success($t('修改成功'))
        emit('upData', detailData.value.id)
        getDetail('')
    })
        .catch(({ msg }) => {
            tipsContent.value = msg
            showModal.value = true
        })
        .finally(() => {
            showPopover.value = false
            showMorePopover.value = false
            loadIng.value = false
        })
}

const handleClosePopover = (e) => {
    if (e == 1) {
        setTimeout(() => {
            showPopover.value = false
        }, 10)
    } else {
        setTimeout(() => {
            showMorePopover.value = false
        }, 10)
    }
}

const handleWarningShow = (e) => {
    showPopover.value = false
    showMorePopover.value = false
    WarningShow.value = true
    if (e == 1) {
        OTitle.value = $t('删除')
        OContent.value = $t('确定要删除') + `【${detailData.value.title}】？`
        OType.value = e;
    }
    if (e == 2) {
        if (detailData.value.status == '1') {
            OTitle.value = $t('还原归档')
            OContent.value = $t('确定要还原') + `【${detailData.value.title}】？`
        } else {
            OTitle.value = $t('归档')
            OContent.value = $t('确定要归档') + `【${detailData.value.title}】？`
        }
        OType.value = e;
    }
}

// 弹窗处理
const handleSubmit = () => {
    if (OType.value == 1) {
        handleDelete()
    }
    if (OType.value == 2) {
        if (detailData.value.status == '1') {
            handleRestore()
        } else {
            handleArchive()
        }
    }
}



//归档
const handleArchive = () => {
    loadIng.value = true
    showPopover.value = false
    showMorePopover.value = false
    okrArchive({
        id: detailData.value.id,
    }).then(({ msg }) => {
        message.success($t('操作成功'))
        emit('getList', 1)
        getDetail('')
    })
        .catch(({ msg }) => {
            message.error(msg)
        })
        .finally(() => {
            WarningShow.value = false
            loadIng.value = false
        })
}

//还原归档目标
const handleRestore = () => {
    loadIng.value = true
    showPopover.value = false
    showMorePopover.value = false
    okrArchiveRestore({
        id: detailData.value.id,
    }).then(({ data }) => {
        message.success($t('操作成功'))
        emit('getList', 1)
        getDetail('')
    })
        .catch(({ msg }) => {
            message.error(msg)
        })
        .finally(() => {
            WarningShow.value = false
            loadIng.value = false
        })
}

// Tips弹窗处理
const handleTipsClose = (e) => {
    showModal.value = false;
    if (e == 1) {
        emit('close')
    }
}
// Tips弹窗处理
const handleTipsreset = () => {
    tipsIcon.value = 1;
    tipsClose.value = 0;
    tipsColor.value = 'text-danger-text'
}

//删除目标
const handleDelete = () => {
    loadIng.value = true
    okrDelete({
        id: detailData.value.id,
    }).then(({ data }) => {
        message.success($t('操作成功'))
        emit('close')
        emit('getList')
    })
        .catch(({ msg }) => {
            message.error(msg)
        })
        .finally(() => {
            WarningShow.value = false
            loadIng.value = false
        })
}

// 取消
const handleUnalign = () => {
    emit('upData', detailData.value.id)
    getDetail('')
}

// 点击对齐目标跳转
const openDetail = (id, userid) => {
    emit('openDetail', id, userid)
    nextTick(() => {
        scrollbarRef.value.scrollTo({ top: 0 })
        getDetail('')
        AlignTargetRef.value.getList()
        if (window.innerWidth < 768) {
            navActive.value = 3
        }
        else {
            navActive.value = 0
        }
    })
}

// 打开讨论会话（在 DooTask 里打开对应会话）
const openComment = () => {
    if (!detailData.value.dialog_id) {
        return
    }
    openDialog(detailData.value.dialog_id).catch(() => {})
}

//添加复盘
const handleAddMultiple = () => {
    if (userInfo.userid != detailData.value.userid) {
        tipsContent.value = $t('仅限负责人操作')
        showModal.value = true
        return
    }
    if (detailData.value.score < 0) {
        return message.error( 'KR ' + $t('评分未完成'))
    }
    globalStore.$patch((state) => {
        state.addMultipleData = detailData.value
        state.addMultipleShow = true
    })
}


//查看复盘
const handleCheckMultiple = (id) => {
    globalStore.$patch((state) => {
        state.multipleId = id
        state.addMultipleShow = true
    })
}


// 选人字段（UserSelectField）选择完成后回填参与人
const onParticipantChange = (item, index, ids) => {
    const value = (ids || []).join(',')
    if (item.participant != value) {
        item.participant = value
        participantChange(item, index)
    }
}

// KR 参与人 id 数组（供 UserSelectField 显示）
const participantIds = (item) => {
    return (item.participant || '').split(',').map((h) => Number(h)).filter((v) => v !== 0)
}

// 当前用户是否可编辑该 KR 的参与人
const participantDisabled = (item) => {
    return userInfo.userid != detailData.value.userid
        || detailData.value.canceled == '1'
        || detailData.value.completed == '1'
        || item.score > -1
        || item.superior_score > -1
}


//更新参与人
const participantChange = (item, index) => {
    if (detailData.value.key_results[index].score > -1 || detailData.value.key_results[index].superior_score > -1) {
        return
    }
    const upData = {
        participant: item.participant,
        id: item.id,
    }
    loadIng.value = true
    participantUpdate(upData)
        .then(({ msg }) => {
            message.success($t('修改成功'))
            getDetail('')
        })
        .catch(({ msg }) => {
            message.error(msg)
        })
        .finally(() => {
            loadIng.value = false
        })
}


//超期判断
const within24Hours = (date) => {
    let time = utils.GoDateHMS(date)
    return Number(utils.Date(time, true)) - nowTime.value < (86400 * 7)
}

const expiresFormat = (date) => {
    const Dates = new Date(utils.TimeHandle(date));
    const timestamp = Dates.getTime();
    return webTs.countDownFormat(timestamp, nowTime.value)
}


const isOverdue = (item) => {
    let time = utils.GoDateHMS(item.end_at)
    return Number(utils.Date(time, true)) < nowTime.value;
}


//添加对齐目标
const submitSelectAlignment = (e) => {
    const upData = {
        align_objective: e.join(','),
        id: detailData.value.id,
    }
    loadIng.value = true
    alignUpdate(upData)
        .then(({ msg }) => {
            message.success($t('修改成功'))
            emit('upData', detailData.value.id)
            getDetail('')
            AlignTargetRef.value.getList()
        })
        .catch(({ msg }) => {
            message.error(msg)
        })
        .finally(() => {
            loadIng.value = false
        })
}

//颜色判断
const colorStatus = (color) => {
    let result = ''
    if (color == 1 || color == 0) {
        result = 'var(--brand)'
    }
    if (color == 2) {
        result = 'var(--warning)'
    }
    if (color == 3) {
        result = 'var(--danger)'
    }
    return result
}

// 卸载
window.addEventListener('apps-unmount', function () {
    closeDrawer()
})

onBeforeUnmount(() => {
    closeDrawer()
})

// 关闭
const closeDrawer = () => {
    nextTick(() => {
        navActive.value = 0
        detailData.value = {};
        loadIng.value = true;
    })

}

const pStatus = (p) => {
    return p == 'P0' ? 'span-1' : p == 'P1' ? 'span-2' : 'span-3'
}

watch(() => props.show, (newValue) => {
    if (newValue) {
        getDetail('first')
    }
}, { immediate: true })

watch(() => props.id, (newValue) => {
    if (newValue) {
        getDetail('')
    }
})




onMounted(async () => {
    nextTick(() => {
        if (window.innerWidth < 768 && !globalStore.doubleSkip) {
            navActive.value = 3
        }
        if (window.innerWidth < 768 && globalStore.doubleSkip) {
            globalStore.$patch((state) => {
                state.doubleSkip = false
                navActive.value = 2
            })
        }
    })
    //
    nowTime.value = utils.Time();
    nowInterval.value = setInterval(() => {
        nowTime.value = utils.Time();
    }, 1000);
})

onUnmounted(() => {
    clearInterval(nowInterval.value);
})

defineExpose({
    getDetail,
    closeDrawer,
    handleEdit,
    handleCancel,
    handleFollowOkr,
    handleWarningShow,
})
</script>

<style lang="less" scoped>
.navActive {
    @apply hidden md:flex;
}

.icon-title {
    @apply text-16 cursor-pointer;
}

.icon-item {
    @apply text-16 mr-8;
}

.span {
    @apply text-12 font-medium text-white px-6 py-4 rounded-full flex items-center leading-3 shrink-0;
}

.span-1 {
    @apply bg-danger;
}

.span-2 {
    @apply bg-warning;
}

.span-3 {
    @apply bg-info;
}


.okr-detail-bar {
    z-index: 5;
    @apply sticky top-0 bg-canvas flex items-center shrink-0 gap-4 pl-8 pb-4;
    padding-top: calc(var(--capsule-top, 28px) + var(--capsule-height, 0px) / 2 - 16px);
    // 右边让出胶囊再留 12；没有胶囊时同左右边距 16
    padding-right: calc(var(--capsule-right, 16px) + var(--capsule-width, -12px) + 12px);

    @media (min-width: 768px) {
        display: none;
    }
}

// 手机上优先级放在标题前（宽屏在下面的属性行里）
.okr-detail-priority {
    @apply inline-flex items-center px-6 mr-8 rounded-full text-12 font-medium text-white;
    height: 20px;
    vertical-align: 3px;

    @media (min-width: 768px) {
        display: none;
    }
}

.okr-detail-bar-btn {
    @apply inline-flex items-center justify-center shrink-0 rounded-lg border-0 bg-transparent text-foreground cursor-pointer;
    width: 32px;
    height: 32px;
}

.okr-detail-bar-title {
    @apply flex-1 w-0 truncate text-16 font-semibold text-foreground;
}

:deep(.n-button--error-type) {
    @apply bg-brand;
}

:deep(.left-scrollbar) {
    .n-scrollbar-rail {
        @apply right-0;
    }
}

:deep(.dialog-wrapper) {
    @media (min-width: 768px) {
        @apply bg-transparent;

        .dialog-scroller {
            @apply px-32 bg-transparent;
        }

        .dialog-footer {
            @apply pl-24 pr-0 mb-16 bg-transparent;

            .chat-input-box {
                .chat-input-wrapper {
                @apply bg-fill;
                }
            }
        }
    }
}
</style>
