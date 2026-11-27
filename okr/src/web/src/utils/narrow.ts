import { onScopeDispose, ref } from "vue"

/**
 * 是否窄屏（宽度 < 768，同 Tailwind 的 md 断点），随窗口变化
 */
export const useNarrow = () => {
    const query = window.matchMedia("(max-width: 767px)")
    const narrow = ref(query.matches)
    const onChange = (e: MediaQueryListEvent) => (narrow.value = e.matches)
    query.addEventListener("change", onChange)
    onScopeDispose(() => query.removeEventListener("change", onChange))
    return narrow
}
