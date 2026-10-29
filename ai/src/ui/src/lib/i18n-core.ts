export type Language = "zh" | "en"

export interface LocalizedText {
  zh: string
  en: string
}

interface TranslationTree {
  [key: string]: string | TranslationTree
}

const TRANSLATIONS: Record<Language, TranslationTree> = {
  zh: {
    app: {
      title: "AI 助手",
      description: "浏览可用的 AI 助手，快速开始对话，并为管理员提供统一的配置入口。",
      empty: "暂无助手配置，请稍后再试。",
    },
    errors: {
      botNotFound: "未找到助手信息",
      botUnavailable: "助手暂未开启",
      loadFailed: "加载失败",
      adminOnly: "仅管理员可配置助手。",
      botUnsupported: "该助手暂不支持配置。",
      submitFailed: "提交失败",
      baseUrlRequired: "请先填写 Base URL",
      dootaskLoginRequired: "请先登录 DooTask 账号",
      keyRequired: "请先填写 API Key",
      fetchFailed: "获取失败",
      modelsNotFound: "未找到模型",
    },
    success: {
      save: "修改成功",
      fetchSuccess: "获取成功",
    },
    sheet: {
      title: "AI 设置",
      loading: "配置加载中...",
      empty: "暂无可配置项。",
      reload: "重新加载",
      reset: "重置",
      back: "返回",
      submit: "提交",
      submitting: "提交中...",
      fetching: "获取中...",
      tipPrefix: "获取方式",
      models: {
        column: {
          model: "模型",
          label: "显示名称",
          thinking: "思考",
          mcp: "MCP",
          actions: "操作",
        },
        thinking: {
          off: "关闭",
          low: "低",
          medium: "中",
          high: "高",
        },
        mcpPickerTitle: "选择该模型可用的 MCP",
        mcpEmpty: "暂无已启用的 MCP 服务",
        mcpNeedId: "请先填写模型 ID。",
        mcpApplyAll: "应用到所有模型",
        mcpApplyAllConfirm: "将当前模型的 MCP 选择应用到列表中所有模型？",
        add: "新增模型",
        empty: "暂无模型，点击下方按钮添加。",
        remove: "删除模型",
        removeSelected: "删除所选",
        hideSelected: "隐藏所选",
        showSelected: "显示所选",
        hide: "隐藏（对用户不可见）",
        show: "显示",
        dragHandle: "按住拖动排序",
        hiddenBadge: "已隐藏",
        tooLong: "模型数量已达上限，请删除部分模型后再保存。",
        fetchDialogTitle: "选择模型",
        fetchDialogDescription: "勾选需要加入列表的模型，已存在的模型不可重复添加。",
        fetchFetched: "新获取的模型",
        fetchSearchPlaceholder: "搜索模型",
        fetchSelectedCount: "已选择",
        fetchNoResult: "无匹配模型",
        fetchVendorQwen: "通义千问",
        fetchVendorZhipu: "智谱",
        fetchVendorDoubao: "豆包",
        fetchVendorOther: "其他",
        fetchSelectAll: "全选",
        fetchExisting: "已存在",
        fetchConfirm: "添加所选",
        modelPlaceholder: "模型 ID",
        labelPlaceholder: "显示标签（可选）",
        edit: "编辑模型列表",
        drawerTitle: "编辑模型列表",
        drawerDescription: "当前助手：",
        cancel: "取消",
        save: "保存",
      },
      account: {
        title: "DooTask App Store 账号",
        notSignedIn: "未登录",
        intro: "登录 DooTask App Store 账号即可使用 Doo AI 模型，无需自备 API Key。",
        provision: "开通试用",
        login: "登录",
        logout: "退出",
        claim: "认领账号",
        claimTip: "认领后获得更高额度",
        username: "用户名",
        password: "密码",
        email: "邮箱",
        code: "验证码",
        sendCode: "发送验证码",
        balance: "剩余额度",
        resetPrefix: "重置时间：",
        remaining: "剩余",
        boundAccount: "所属账号",
        selectTitle: "该账号下有多个 AI 账号，请选择一个使用：",
        selectFallback: "AI 账号",
        bucketRolling5h: "5 小时额度",
        bucketWeekly: "每周额度",
        creditBalance: "积分余额",
        creditUnit: "积分",
        walletPriorityLabel: "当前扣费",
        walletPrioritySubscription: "订阅优先",
        walletPriorityWallet: "积分优先",
        refresh: "刷新",
        tier: "档位",
        anonymous: "匿名（试用）",
        claimed: "已认领",
        submit: "提交",
        claimSubmit: "确认认领",
        cancel: "取消",
        privacyNote: "使用 Doo AI 模型时，聊天内容会经由 DooTask 云端网关转发处理。",
        loginFailed: "登录失败",
        provisionFailed: "开通失败",
        claimFailed: "认领失败",
        sendCodeFailed: "验证码发送失败",
        sendCodeSuccess: "验证码已发送",
        loginSuccess: "登录成功",
        claimSuccess: "认领成功",
        logoutFailed: "退出失败",
        loadFailed: "账号信息加载失败",
        codeSent: "验证码已发送",
      },
    },
    botCard: {
      connecting: "连接中...",
      startChat: "开始聊天",
      settings: "设置",
    },
    mcp: {
      title: "MCP 配置",
      description: "配置模型上下文协议 (Model Context Protocol) 以扩展AI能力",
      name: "MCP 名称",
      namePlaceholder: "请输入MCP名称，例如：filesystem",
      config: "MCP 配置",
      configPlaceholder: '{\n  "transport": "streamable_http",\n  "url": "https://mcp.example.com/mcp"\n}',
      configTip: "必填字段：transport（streamable_http / sse / stdio）+ 对应的 url 或 command",
      configInvalid: "配置格式无效，请输入有效的JSON",
      exampleLabel: "插入示例：",
      exampleHttp: "HTTP",
      exampleSse: "SSE",
      exampleStdio: "命令行",
      supportedModels: "支持的模型",
      supportedModelsTip: "选择可以使用此MCP的AI模型",
      enabled: "启用",
      statusEnabled: "已启用",
      statusDisabled: "已禁用",
      addTitle: "添加 MCP",
      editTitle: "编辑 MCP",
      addButton: "添加 MCP",
      edit: "编辑",
      delete: "删除",
      cancel: "取消",
      save: "保存",
      empty: "暂无MCP配置，点击上方按钮添加",
      deleteConfirm: "确认删除",
      deleteMessage: "确定要删除此MCP配置吗？",
    },
    preferences: {
      title: "个人偏好",
      description: "仅对当前账号、当前设备生效",
      floatButton: "显示悬浮按钮",
      floatButtonTip: "关闭后仅隐藏页面侧边的 AI 助手悬浮球，不影响 Cmd/Ctrl + I 快捷键和顶部「+」菜单入口。",
      saveFailed: "保存失败",
    },
  },
  en: {
    app: {
      title: "AI Assistants",
      description: "Browse the available AI assistants, start chatting quickly, and manage settings in one place.",
      empty: "No assistant configuration yet. Please try again later.",
    },
    errors: {
      botNotFound: "Assistant information not found",
      botUnavailable: "The assistant is not available yet",
      loadFailed: "Failed to load",
      adminOnly: "Only administrators can configure assistants.",
      botUnsupported: "This assistant does not support configuration yet.",
      submitFailed: "Submission failed",
      baseUrlRequired: "Please fill in the Base URL first",
      dootaskLoginRequired: "Please log in to your DooTask account first",
      keyRequired: "Please fill in the API Key first",
      fetchFailed: "Failed to fetch",
      modelsNotFound: "No models found",
    },
    success: {
      save: "Saved successfully",
      fetchSuccess: "Fetched successfully",
    },
    sheet: {
      title: "AI Settings",
      loading: "Loading configuration...",
      empty: "No configurable items.",
      reload: "Reload",
      reset: "Reset",
      back: "Back",
      submit: "Submit",
      submitting: "Submitting...",
      fetching: "Fetching...",
      tipPrefix: "How to get",
      models: {
        column: {
          model: "Model",
          label: "Display Label",
          thinking: "Thinking",
          mcp: "MCP",
          actions: "Actions",
        },
        thinking: {
          off: "Off",
          low: "Low",
          medium: "Medium",
          high: "High",
        },
        mcpPickerTitle: "Select MCPs available to this model",
        mcpEmpty: "No enabled MCP servers",
        mcpNeedId: "Enter a model ID first.",
        mcpApplyAll: "Apply to all models",
        mcpApplyAllConfirm: "Apply this model's MCP selection to all models in the list?",
        add: "Add model",
        empty: "No models yet. Use the button below to add one.",
        remove: "Remove model",
        removeSelected: "Delete selected",
        hideSelected: "Hide selected",
        showSelected: "Show selected",
        hide: "Hide (invisible to users)",
        show: "Show",
        dragHandle: "Drag to reorder",
        hiddenBadge: "Hidden",
        tooLong: "You've reached the model limit. Please remove some models before saving.",
        fetchDialogTitle: "Select models",
        fetchDialogDescription: "Check the models to add to the list. Models already in the list can't be added again.",
        fetchFetched: "Fetched",
        fetchSearchPlaceholder: "Search models",
        fetchSelectedCount: "Selected",
        fetchNoResult: "No matching models",
        fetchVendorQwen: "Qwen",
        fetchVendorZhipu: "Zhipu",
        fetchVendorDoubao: "Doubao",
        fetchVendorOther: "Other",
        fetchSelectAll: "Select all",
        fetchExisting: "Already added",
        fetchConfirm: "Add selected",
        modelPlaceholder: "Model ID",
        labelPlaceholder: "Display label (optional)",
        edit: "Edit Model List",
        drawerTitle: "Edit Model List",
        drawerDescription: "Current assistant:",
        cancel: "Cancel",
        save: "Save",
      },
      account: {
        title: "DooTask App Store Account",
        notSignedIn: "Not signed in",
        intro: "Sign in to your DooTask App Store account to use Doo AI models—no API key of your own required.",
        provision: "Start trial",
        login: "Sign in",
        logout: "Sign out",
        claim: "Claim account",
        claimTip: "Claim to unlock higher quota",
        username: "Username",
        password: "Password",
        email: "Email",
        code: "Code",
        sendCode: "Send code",
        balance: "Remaining quota",
        resetPrefix: "Resets: ",
        remaining: "Left",
        boundAccount: "Account",
        selectTitle: "This account has multiple AI accounts. Pick one to use:",
        selectFallback: "AI account",
        bucketRolling5h: "5-hour quota",
        bucketWeekly: "Weekly quota",
        creditBalance: "Credit balance",
        creditUnit: "credits",
        walletPriorityLabel: "Charging",
        walletPrioritySubscription: "Subscription first",
        walletPriorityWallet: "Credits first",
        refresh: "Refresh",
        tier: "Tier",
        anonymous: "Anonymous (trial)",
        claimed: "Claimed",
        submit: "Submit",
        claimSubmit: "Confirm claim",
        cancel: "Cancel",
        privacyNote: "When using Doo AI models, your chat content is relayed through the DooTask cloud gateway.",
        loginFailed: "Sign-in failed",
        provisionFailed: "Failed to start trial",
        claimFailed: "Failed to claim account",
        sendCodeFailed: "Failed to send verification code",
        sendCodeSuccess: "Verification code sent",
        loginSuccess: "Signed in",
        claimSuccess: "Account claimed",
        logoutFailed: "Sign-out failed",
        loadFailed: "Failed to load account info",
        codeSent: "Verification code sent",
      },
    },
    botCard: {
      connecting: "Connecting...",
      startChat: "Start Chat",
      settings: "Settings",
    },
    mcp: {
      title: "MCP Configuration",
      description: "Configure Model Context Protocol to extend AI capabilities",
      name: "MCP Name",
      namePlaceholder: "Enter MCP name, e.g.: filesystem",
      config: "MCP Config",
      configPlaceholder: '{\n  "transport": "streamable_http",\n  "url": "https://mcp.example.com/mcp"\n}',
      configTip: "Required: transport (streamable_http / sse / stdio) plus the matching url or command",
      configInvalid: "Invalid configuration format, please enter valid JSON",
      exampleLabel: "Insert example:",
      exampleHttp: "HTTP",
      exampleSse: "SSE",
      exampleStdio: "Stdio",
      supportedModels: "Supported Models",
      supportedModelsTip: "Select AI models that can use this MCP",
      enabled: "Enabled",
      statusEnabled: "Enabled",
      statusDisabled: "Disabled",
      addTitle: "Add MCP",
      editTitle: "Edit MCP",
      addButton: "Add MCP",
      edit: "Edit",
      delete: "Delete",
      cancel: "Cancel",
      save: "Save",
      empty: "No MCP configurations yet, click the button above to add one",
      deleteConfirm: "Confirm Delete",
      deleteMessage: "Are you sure you want to delete this MCP configuration?",
    },
    preferences: {
      title: "Preferences",
      description: "Applies to the current account on this device only",
      floatButton: "Show floating button",
      floatButtonTip: "Hiding it only removes the floating AI assistant ball from the page edge. The Cmd/Ctrl + I shortcut and the top \"+\" menu entry keep working.",
      saveFailed: "Failed to save",
    },
  },
}

export const FALLBACK_LANGUAGE: Language = "en"
const ZH_LANGUAGE_CODES = new Set(["zh", "zh-cht"])

const translateFromTree = (tree: TranslationTree, keyPath: string[]): string | undefined => {
  let current: string | TranslationTree | undefined = tree
  for (const segment of keyPath) {
    if (!current || typeof current === "string") {
      return undefined
    }
    current = current[segment]
  }
  return typeof current === "string" ? current : undefined
}

export const translateInternal = (lang: Language, key: string): string => {
  const segments = key.split(".")
  const primary = translateFromTree(TRANSLATIONS[lang], segments)
  if (primary) {
    return primary
  }
  if (lang !== FALLBACK_LANGUAGE) {
    const fallback = translateFromTree(TRANSLATIONS[FALLBACK_LANGUAGE], segments)
    if (fallback) {
      return fallback
    }
  }
  return key
}

export const detectLanguage = (): Language => {
  try {
    const params = new URLSearchParams(window.location.search)
    const raw = params.get("lang")
    if (raw) {
      const normalized = raw.trim().toLowerCase()
      if (ZH_LANGUAGE_CODES.has(normalized)) {
        return "zh"
      }
    }
  } catch {
    // ignore errors during detection and fall back to default
  }
  return FALLBACK_LANGUAGE
}

export const getLocalizedText = (localized: LocalizedText, lang: Language) =>
  localized[lang] ?? localized[FALLBACK_LANGUAGE]
