import { ConfigProviderProps, createDiscreteApi, darkTheme } from "naive-ui"
import { GlobalStore } from "@/store"
import { themeOverrides } from "./naive.config"

const MessageType = ref('')

// 懒创建 discrete message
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

export function useMessage() {
    function destroyAll() {
      getMessage()?.destroyAll();
    }

    function create(content, option?) {
      MessageType.value = 'create'
      const message = getMessage()
      message?.destroyAll();
      message?.create(content, option);
    }

    function error(content, option?) {
        MessageType.value = 'error'
        const message = getMessage()
        message?.destroyAll();
        message?.error(content, option);

    }

    function info(content, option?) {
      MessageType.value = 'info'
      const message = getMessage()
      message?.destroyAll();
      message?.info(content, option);
    }

    function loading(content, option?) {
      MessageType.value = 'loading'
      const message = getMessage()
      message?.destroyAll();
      message?.loading(content, option);
    }

    function success(content, option?) {
      MessageType.value = 'success'
      const message = getMessage()
      message?.destroyAll();
      message?.success(content, option);
    }

    function warning(content, option?) {
      MessageType.value = 'warning'
      const message = getMessage()
      message?.destroyAll();
      message?.warning(content, option);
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
