import { ConfigProviderProps, createDiscreteApi, darkTheme } from "naive-ui"
import { GlobalStore } from "@/store"
import { hostToast } from "@/utils/dootask"
import { themeOverrides } from "./naive.config"

const MessageType = ref('')

// 懒创建 discrete message（仅脱离 DooTask 独立打开时使用）
let messageApi: ReturnType<typeof createDiscreteApi>["message"] | null = null

function getMessage() {
    if (!messageApi) {
        const globalStore = GlobalStore()
        const { message } = createDiscreteApi(["message"], {
            configProviderProps: computed<ConfigProviderProps>(() => ({
                theme: globalStore.themeName === "dark" ? darkTheme : null,
                themeOverrides: themeOverrides(globalStore.themeName === "dark"),
            })),
        })
        messageApi = message
    }
    return messageApi
}

function showHostOrFallback(kind: "success" | "error" | "warning" | "info", content: unknown, fallback: () => void) {
    const text = String(content ?? "")
    void hostToast(kind, text).then((handled) => {
        if (!handled) {
            fallback()
        }
    })
}

export function useMessage() {
    function destroyAll() {
      messageApi?.destroyAll();
    }

    function create(content, option?) {
      MessageType.value = 'create'
      showHostOrFallback('info', content, () => {
        const message = getMessage()
        message?.destroyAll();
        message?.create(content, option);
      })
    }

    function error(content, option?) {
      MessageType.value = 'error'
      showHostOrFallback('error', content, () => {
        const message = getMessage()
        message?.destroyAll();
        message?.error(content, option);
      })
    }

    function info(content, option?) {
      MessageType.value = 'info'
      showHostOrFallback('info', content, () => {
        const message = getMessage()
        message?.destroyAll();
        message?.info(content, option);
      })
    }

    function loading(content, option?) {
      MessageType.value = 'loading'
      const message = getMessage()
      message?.destroyAll();
      message?.loading(content, option);
    }

    function success(content, option?) {
      MessageType.value = 'success'
      showHostOrFallback('success', content, () => {
        const message = getMessage()
        message?.destroyAll();
        message?.success(content, option);
      })
    }

    function warning(content, option?) {
      MessageType.value = 'warning'
      showHostOrFallback('warning', content, () => {
        const message = getMessage()
        message?.destroyAll();
        message?.warning(content, option);
      })
    }

    return {
      destroyAll,
      create,
      error,
      info,
      loading,
      success,
      warning,
    };
  }
